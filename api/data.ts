const filenamePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,180}\.json$/;

function jsonResponse(status: number, body: Record<string, unknown>, cache = "no-store"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function GET(request: Request): Promise<Response> {
  const base = process.env.ATLAS_API_URL?.trim().replace(/\/+$/, "");
  const token = process.env.ATLAS_API_TOKEN;
  if (!base || !token) return jsonResponse(503, { error: "Atlas connection is not configured." });

  let origin: URL;
  try {
    origin = new URL(base);
  } catch {
    return jsonResponse(503, { error: "Atlas connection is not configured." });
  }
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".ts.net")) {
    return jsonResponse(503, { error: "Atlas endpoint must use HTTPS on the Tailscale domain." });
  }

  const incoming = new URL(request.url);
  const filename = incoming.searchParams.get("dataset");
  let path = "/api/v1/catalog";
  if (filename !== null) {
    if (!filenamePattern.test(filename)) return jsonResponse(400, { error: "Invalid dataset name." });
    path = "/api/v1/datasets/" + encodeURIComponent(filename);
  }

  try {
    const upstream = await fetch(new URL(path, base + "/"), {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(9000)
    });
    const body = await upstream.arrayBuffer();
    if (body.byteLength > 3_800_000) return jsonResponse(502, { error: "Atlas returned a dataset larger than the website limit." });
    return new Response(body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return jsonResponse(502, { error: "Atlas could not be reached. Check the Pi connection and try again." });
  }
}
