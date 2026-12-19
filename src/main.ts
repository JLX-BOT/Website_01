import "./style.css";

type JsonObject = Record<string, unknown>;
type DatasetMeta = {
  dataset: string;
  filename: string;
  updated_at: string;
  bytes: number;
  record_count: number | null;
};
type Catalog = { updated_at?: string | null; datasets: DatasetMeta[] };
type Row = Record<string, unknown>;

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("App root is missing");

root.innerHTML = [
  '<div class="shell">',
  '  <header class="topbar"><a class="brand" href="/" aria-label="Atlas Market Data Startseite"><span class="brand-mark">A</span><span>JLX SFTWR <b>STOCK DATA DASHBOARD</b></span></a><span class="live-pill"><i></i> Atlas live</span></header>',
  '  <main>',
  '    <section class="intro"><div><p class="eyebrow">MARKTDATEN · DIREKT VOM RASPBERRY PI</p><h1>💫 JLX SFTWR:<br /><em>Stock Data Dashboard</em>💫</h1><p class="intro-copy">Aktuelle Aktienkurse, historische Verläufe und Earnings-Daten werden bei jedem Abruf sicher von Atlas geladen.</p></div><div class="intro-note"><span class="note-icon">↗</span><span>Quelle<br /><strong>Atlas · Heimnetz</strong></span></div></section>',
  '    <section class="toolbar"><div class="dataset-control"><label for="dataset-select">Datensatz</label><select id="dataset-select" disabled><option>Lade verfügbare Daten …</option></select></div><div class="toolbar-right"><span id="last-refresh" class="refresh-time">Verbindung wird hergestellt</span><button id="refresh" class="refresh-button" type="button" aria-label="Daten aktualisieren"><span aria-hidden="true">↻</span> Aktualisieren</button></div></section>',
  '    <section id="message" class="message" role="status" hidden></section>',
  '    <section id="summary" class="summary-grid" aria-live="polite"></section>',
  '    <section class="content-grid"><div class="panel chart-panel"><div class="panel-heading"><div><p class="eyebrow">VERLAUF</p><h2 id="chart-title">Datensatz auswählen</h2></div><div class="chart-controls"><label id="instrument-wrap" class="instrument-control" hidden><span>Aktie</span><select id="instrument-select"></select></label><label id="range-wrap" class="instrument-control" hidden><span>Zeitraum</span><select id="range-select"><option value="max" selected>Maximum</option><option value="5y">5 Jahre</option><option value="3y">3 Jahre</option><option value="1y">1 Jahr</option><option value="6m">6 Monate</option><option value="3m">3 Monate</option><option value="1m">1 Monat</option><option value="1w">1 Woche</option><option value="3d">3 Tage</option></select></label><label id="earnings-range-wrap" class="instrument-control" hidden><span>Earnings-Zeitraum</span><select id="earnings-range-select"><option value="upcoming" selected>Zukünftig</option><option value="past">Vergangen</option><option value="all">Alle Termine</option></select></label><label id="earnings-currency-wrap" class="instrument-control" hidden><span>Währung</span><select id="earnings-currency-select"></select></label></div></div><div id="chart" class="chart-area"><div class="empty-state">Die Daten werden geladen.</div></div><p id="history-coverage" class="history-coverage" hidden></p></div>',
  '      <aside class="panel detail-panel"><p class="eyebrow">DATENQUELLE</p><h2 id="source-name">Atlas Scraper</h2><p id="dataset-description" class="muted">Lesezugriff über einen geschützten HTTPS-Endpunkt.</p><div class="detail-rule"></div><div class="detail-row"><span>Aktualisiert</span><strong id="dataset-updated">–</strong></div><div class="detail-row"><span>Datensätze</span><strong id="record-total">–</strong></div><div class="detail-row"><span>Größe</span><strong id="dataset-size">–</strong></div><div class="detail-row"><span>Transport</span><strong class="secure-label">HTTPS · geschützt</strong></div></aside></section>',
  '    <section class="panel table-panel"><div class="table-heading"><div><p class="eyebrow">DATENANSICHT</p><h2>Einträge</h2></div><label class="search-wrap"><span class="sr-only">Datensätze filtern</span><span aria-hidden="true">⌕</span><input id="row-search" type="search" placeholder="Symbol oder Wert suchen" autocomplete="off" /></label></div><div id="table-meta" class="table-meta">Noch kein Datensatz geladen</div><div class="table-scroll"><table><thead id="table-head"></thead><tbody id="table-body"></tbody></table></div><p id="table-foot" class="table-foot"></p></section>',
  '  </main>',
  '  <footer><span>ATLAS MARKET DATA</span><span>Direkter Datenabruf · keine AWS-Übertragung</span></footer>',
  '</div>'
].join("");

const datasetSelect = document.querySelector<HTMLSelectElement>("#dataset-select")!;
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh")!;
const instrumentSelect = document.querySelector<HTMLSelectElement>("#instrument-select")!;
const instrumentWrap = document.querySelector<HTMLElement>("#instrument-wrap")!;
const rangeWrap = document.querySelector<HTMLElement>("#range-wrap")!;
const rangeSelect = document.querySelector<HTMLSelectElement>("#range-select")!;
const historyCoverage = document.querySelector<HTMLElement>("#history-coverage")!;
const earningsRangeWrap = document.querySelector<HTMLElement>("#earnings-range-wrap")!;
const earningsRangeSelect = document.querySelector<HTMLSelectElement>("#earnings-range-select")!;
const earningsCurrencyWrap = document.querySelector<HTMLElement>("#earnings-currency-wrap")!;
const earningsCurrencySelect = document.querySelector<HTMLSelectElement>("#earnings-currency-select")!;
const searchInput = document.querySelector<HTMLInputElement>("#row-search")!;
let catalog: Catalog = { datasets: [] };
let activeMeta: DatasetMeta | undefined;
let activeDocument: JsonObject | undefined;
let allRows: Row[] = [];
const historyCache = new Map<string, { rows: Row[]; from: string; to: string }>();

const priority: Record<string, number> = {
  major_forex_daily_rates_history: 0,
  equity_hourly_prices: 1,
  equity_hourly_prices_history: 2,
  major_forex_hourly_rates: 3,
  crypto_hourly_prices: 4,
  cryptocurrency_hourly_prices: 4,
  sp500_upcoming_earnings: 0,
  earth_materials_hourly_prices: 6,
  earth_and_materials_hourly_prices: 6,
  sp500_companies: 7
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char] as string);
}

function asObject(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
}

function niceName(value: string): string {
  const names: Record<string, string> = {
    equity_hourly_prices: "Aktien · Stundenkurse",
    equity_hourly_prices_history: "Aktien · historische Kurse",
    major_forex_hourly_rates: "Devisen · Stundenkurse",
    major_forex_hourly_rates_history: "Devisen · Stundenhistorie",
    major_forex_daily_rates_history: "Devisen · 5-Jahres-Historie",
    crypto_hourly_prices: "Krypto · Stundenkurse",
    cryptocurrency_hourly_prices: "Krypto · Stundenkurse",
    sp500_upcoming_earnings: "Earnings · Termine",
    earth_materials_hourly_prices: "Rohstoffe · Stundenkurse",
    earth_and_materials_hourly_prices: "Rohstoffe · Stundenkurse",
    sp500_companies: "Unternehmen · Profile"
  };
  return names[value] || value.replaceAll("_", " ");
}

function formatDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "–";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: value.includes("T") ? "short" : undefined }).format(date);
}

function formatCell(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "–";
  if (typeof value === "number" && Number.isFinite(value)) {
    const digits = /volume|count|shares/i.test(key) ? 0 : 4;
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits }).format(value);
  }
  if (typeof value === "boolean") return value ? "Ja" : "Nein";
  if (typeof value === "string" && /date|time|timestamp/i.test(key)) return formatDate(value);
  if (Array.isArray(value)) return value.length + " Einträge";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function extractRows(document: JsonObject): Row[] {
  const dataset = String(document.dataset || "");
  const companies = document.companies;
  if (dataset.includes("earnings") && Array.isArray(companies)) {
    return companies.flatMap((company) => {
      const entry = asObject(company);
      if (!entry || !Array.isArray(entry.earnings_dates)) return [];
      return entry.earnings_dates.map((event) => ({ symbol: entry.symbol, name: entry.name, ...(asObject(event) || {}) }));
    });
  }
  for (const key of ["prices", "rates", "companies", "records", "items", "data", "history"]) {
    const value = document[key];
    if (Array.isArray(value)) return value.map(asObject).filter((row): row is Row => Boolean(row));
  }
  return [];
}

function fieldValue(row: Row, candidates: string[]): unknown {
  for (const candidate of candidates) if (row[candidate] !== undefined && row[candidate] !== null) return row[candidate];
  return undefined;
}

function renderChart(rows: Row[], datasetName: string): void {
  const chart = document.querySelector<HTMLDivElement>("#chart")!;
  const title = document.querySelector<HTMLHeadingElement>("#chart-title")!;
  title.textContent = niceName(datasetName);
  const numberKey = ["close", "rate", "price", "value", "last"].find((key) => rows.some((row) => typeof row[key] === "number"));
  const timeKey = ["bar_time", "date", "timestamp", "datetime", "time"].find((key) => rows.some((row) => typeof row[key] === "string"));
  if (!numberKey || !timeKey) {
    chart.innerHTML = '<div class="empty-state"><span class="empty-mark">◎</span><strong>Für diesen Datensatz ist keine Zeitreihe vorhanden.</strong><span>Die Einträge stehen unten in der Tabelle.</span></div>';
    return;
  }
  const symbols = Array.from(new Set(rows.map((row) => String(fieldValue(row, ["symbol", "ticker", "pair"]) || "")).filter(Boolean))).sort();
  const selected = instrumentSelect.value || symbols[0] || "";
  const visible = rows.filter((row) => !selected || String(fieldValue(row, ["symbol", "ticker", "pair"]) || "") === selected);
  const businessPoints = visible.map((row) => ({
    x: Date.parse(String(row[timeKey])),
    y: Number(row[numberKey])
  })).filter((point) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const weekday = new Date(point.x).getUTCDay();
    return weekday !== 0 && weekday !== 6;
  }).sort((a, b) => a.x - b.x);
  const rangeDays: Record<string, number> = { "3d": 3, "1w": 7, "1m": 30, "3m": 91, "6m": 183, "1y": 365, "3y": 1095, "5y": 1825 };
  const selectedRange = rangeSelect.value || "max";
  const latestTimestamp = businessPoints.length ? businessPoints[businessPoints.length - 1].x : 0;
  const cutoffDays = rangeDays[selectedRange];
  const datedPoints = cutoffDays
    ? businessPoints.filter((point) => point.x >= latestTimestamp - cutoffDays * 86400000)
    : businessPoints;
  if (datedPoints.length < 2) {
    chart.innerHTML = '<div class="empty-state"><span class="empty-mark">◎</span><strong>Für dieses Instrument liegt noch kein Verlauf vor.</strong><span>Der Atlas-Datensatz enthält weniger als zwei Handelstage.</span></div>';
    return;
  }
  const maxPoints = 240;
  const points = datedPoints.length <= maxPoints
    ? datedPoints
    : Array.from({ length: maxPoints }, (_, index) => datedPoints[Math.round(index * (datedPoints.length - 1) / (maxPoints - 1))]);
  const width = 900, height = 260, padX = 12, padY = 18;
  const min = Math.min(...points.map((point) => point.y));
  const max = Math.max(...points.map((point) => point.y));
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = padX + (index / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((point.y - min) / span) * (height - padY * 2);
    return [x, y];
  });
  const path = coords.map((point, index) => (index ? "L" : "M") + point[0].toFixed(1) + " " + point[1].toFixed(1)).join(" ");
  const first = datedPoints[0];
  const last = datedPoints[datedPoints.length - 1];
  const delta = last.y - first.y;
  const changePct = first.y ? delta / first.y * 100 : 0;
  const trend = Math.abs(delta) < 0.0000001 ? "neutral" : delta > 0 ? "positive" : "negative";
  const sign = delta > 0 ? "+" : "";
  const firstDate = new Date(first.x).toISOString();
  const lastDate = new Date(last.x).toISOString();
  const chartSvg = '<svg class="line-chart" viewBox="0 0 900 260" role="img" aria-label="Kursverlauf ' + escapeHtml(selected || datasetName) + '">' +
    '<line x1="0" y1="66" x2="900" y2="66" class="chart-grid"/><line x1="0" y1="130" x2="900" y2="130" class="chart-grid"/><line x1="0" y1="194" x2="900" y2="194" class="chart-grid"/>' +
    '<path d="' + path + '" class="chart-line ' + trend + '"/><circle cx="' + coords[coords.length - 1][0].toFixed(1) + '" cy="' + coords[coords.length - 1][1].toFixed(1) + '" r="4.5" class="chart-dot ' + trend + '"/>' +
    "</svg>";
  chart.innerHTML = '<div class="chart-value"><div><strong>' + escapeHtml(formatCell(numberKey, last.y)) + '</strong><span>' + escapeHtml(formatDate(lastDate)) + '</span></div><b class="chart-change ' + trend + '">' + sign + changePct.toFixed(2).replace(".", ",") + "% · " + sign + escapeHtml(formatCell(numberKey, delta)) + '</b></div>' + chartSvg +
    '<div class="chart-axis"><span>' + escapeHtml(formatDate(firstDate)) + '</span><span>' + datedPoints.length.toLocaleString("de-DE") + " Werte · " + escapeHtml(selected || "alle Werte") + "</span><span>" + escapeHtml(formatDate(lastDate)) + "</span></div>";
}


function berlinToday(): string {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function numericValue(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function formatRevenue(value: unknown, currency = "USD"): string {
  const number = numericValue(value);
  if (number === undefined) return "–";
  const safeCurrency = /^[A-Z]{3}$/.test(currency) ? currency : "USD";
  try {
    return new Intl.NumberFormat("de-DE", {
      style: "currency", currency: safeCurrency, notation: "compact", maximumFractionDigits: 2
    }).format(number);
  } catch {
    return new Intl.NumberFormat("de-DE", { notation: "compact", maximumFractionDigits: 2 }).format(number) + " " + safeCurrency;
  }
}

function earningsRowsInWindow(): Row[] {
  const today = berlinToday();
  const window = earningsRangeSelect.value || "upcoming";
  return allRows.filter((row) => {
    const date = String(row.date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    return window === "all" || (window === "past" ? date < today : date >= today);
  });
}

function renderEarningsChart(rows: Row[], currency: string): void {
  const chart = document.querySelector<HTMLDivElement>("#chart")!;
  const today = berlinToday();
  const weeks = new Map<string, { actual: number; estimate: number; count: number }>();
  for (const row of rows) {
    if (String(row.revenue_currency || "USD") !== currency) continue;
    const dateText = String(row.date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) continue;
    const date = new Date(dateText + "T00:00:00Z");
    const day = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - day);
    const week = date.toISOString().slice(0, 10);
    const bucket = weeks.get(week) || { actual: 0, estimate: 0, count: 0 };
    const reported = numericValue(row.reported_revenue);
    const estimated = numericValue(row.revenue_estimate);
    if (reported !== undefined && reported > 0) bucket.actual += reported;
    else if (estimated !== undefined && estimated > 0) bucket.estimate += estimated;
    bucket.count += 1;
    weeks.set(week, bucket);
  }
  const points = Array.from(weeks, ([week, values]) => ({ week, ...values }))
    .filter((point) => point.actual || point.estimate)
    .sort((a, b) => a.week.localeCompare(b.week))
    .slice(-52);
  if (!points.length) {
    chart.innerHTML = '<div class="empty-state"><span class="empty-mark">◎</span><strong>Für diesen Zeitraum liegen keine Revenue-Werte vor.</strong><span>Die Earnings-Termine stehen in der Tabelle.</span></div>';
    return;
  }
  const width = 900, height = 250, left = 14, right = 12, top = 14, bottom = 28;
  const max = Math.max(...points.map((point) => point.actual + point.estimate));
  const usableWidth = width - left - right;
  const usableHeight = height - top - bottom;
  const step = usableWidth / points.length;
  const barWidth = Math.max(3, step * 0.62);
  const bars = points.map((point, index) => {
    const total = point.actual + point.estimate;
    const x = left + index * step + (step - barWidth) / 2;
    const actualHeight = point.actual / max * usableHeight;
    const estimateHeight = point.estimate / max * usableHeight;
    const baseY = height - bottom;
    const actualY = baseY - actualHeight;
    const estimateY = actualY - estimateHeight;
    const actualRect = point.actual
      ? '<rect class="revenue-actual" x="' + x.toFixed(1) + '" y="' + actualY.toFixed(1) + '" width="' + barWidth.toFixed(1) + '" height="' + Math.max(1, actualHeight).toFixed(1) + '"><title>' + escapeHtml(formatDate(point.week)) + ': gemeldet ' + escapeHtml(formatRevenue(point.actual, currency)) + '</title></rect>'
      : "";
    const estimateRect = point.estimate
      ? '<rect class="revenue-estimate" x="' + x.toFixed(1) + '" y="' + estimateY.toFixed(1) + '" width="' + barWidth.toFixed(1) + '" height="' + Math.max(1, estimateHeight).toFixed(1) + '"><title>' + escapeHtml(formatDate(point.week)) + ': prognostiziert ' + escapeHtml(formatRevenue(point.estimate, currency)) + '</title></rect>'
      : "";
    const month = point.week.slice(0, 7);
    const previousMonth = index ? points[index - 1].week.slice(0, 7) : "";
    const label = index === 0 || month !== previousMonth
      ? '<text x="' + (x + barWidth / 2).toFixed(1) + '" y="' + (height - 7) + '" text-anchor="middle" class="revenue-axis-label">' + escapeHtml(new Intl.DateTimeFormat("de-DE", { month: "short", timeZone: "UTC" }).format(new Date(point.week + "T00:00:00Z"))) + '</text>'
      : "";
    return actualRect + estimateRect + label;
  }).join("");
  const first = points[0].week, last = points[points.length - 1].week;
  const actualTotal = points.reduce((sum, point) => sum + point.actual, 0);
  const estimateTotal = points.reduce((sum, point) => sum + point.estimate, 0);
  chart.innerHTML = '<div class="chart-value"><div><strong>Revenue je Woche</strong><span>' + escapeHtml(formatDate(first)) + ' bis ' + escapeHtml(formatDate(last)) + '</span></div><b class="earnings-chart-total">' + escapeHtml(formatRevenue(actualTotal + estimateTotal, currency)) + '</b></div>' +
    '<svg class="revenue-chart" viewBox="0 0 900 250" role="img" aria-label="Wöchentlicher gemeldeter und prognostizierter Umsatz">' +
    '<line x1="' + left + '" y1="' + (top + usableHeight / 2) + '" x2="' + (width - right) + '" y2="' + (top + usableHeight / 2) + '" class="chart-grid"/>' +
    '<line x1="' + left + '" y1="' + (height - bottom) + '" x2="' + (width - right) + '" y2="' + (height - bottom) + '" class="chart-grid"/>' + bars + '</svg>' +
    '<div class="revenue-legend"><span><i class="legend-actual"></i> Gemeldet: ' + escapeHtml(formatRevenue(actualTotal, currency)) + '</span><span><i class="legend-estimate"></i> Prognostiziert: ' + escapeHtml(formatRevenue(estimateTotal, currency)) + '</span></div>';
}

function renderEarningsView(): void {
  if (!activeMeta) return;
  const today = berlinToday();
  const events = allRows.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(String(row.date || "").slice(0, 10)));
  const visibleEvents = earningsRowsInWindow();
  const next30 = events.filter((row) => {
    const date = String(row.date).slice(0, 10);
    const days = (Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000;
    return days >= 0 && days < 30;
  });
  const companies = new Set(visibleEvents.map((row) => String(row.symbol || "")).filter(Boolean));
  const forecastCount = events.filter((row) => numericValue(row.revenue_estimate) !== undefined).length;
  const currency = earningsCurrencySelect.value || "USD";
  const reported = events.filter((row) => String(row.revenue_currency || "USD") === currency).reduce((sum, row) => sum + (numericValue(row.reported_revenue) || 0), 0);
  document.querySelector<HTMLDivElement>("#summary")!.innerHTML = [
    '<article class="summary-card"><span>Berichte in den nächsten 30 Tagen</span><strong>' + next30.length.toLocaleString("de-DE") + '</strong><small>Termine über alle Firmen</small></article>',
    '<article class="summary-card"><span>Firmen im Zeitraum</span><strong>' + companies.size.toLocaleString("de-DE") + '</strong><small>' + visibleEvents.length.toLocaleString("de-DE") + ' Termine</small></article>',
    '<article class="summary-card"><span>Revenue-Prognosen</span><strong>' + forecastCount.toLocaleString("de-DE") + '</strong><small>Termine mit Analystenschätzung</small></article>',
    '<article class="summary-card"><span>Gemeldeter Umsatz · ' + escapeHtml(currency) + '</span><strong>' + escapeHtml(formatRevenue(reported, currency)) + '</strong><small>Historische Reports in ausgewählter Währung</small></article>'
  ].join("");
  const rangeLabel = earningsRangeSelect.options[earningsRangeSelect.selectedIndex]?.text || "Zukünftig";
  document.querySelector<HTMLHeadingElement>("#chart-title")!.textContent = "Revenue-Verlauf · " + currency + " · " + rangeLabel;
  document.querySelector<HTMLElement>("#record-total")!.textContent = events.length.toLocaleString("de-DE") + " Termine";
  renderEarningsChart(visibleEvents, currency);

  const query = searchInput.value.trim().toLocaleLowerCase("de-DE");
  const filtered = query ? visibleEvents.filter((row) =>
    [row.symbol, row.name, row.date, row.publication_timing, row.revenue_currency]
      .some((value) => String(value ?? "").toLocaleLowerCase("de-DE").includes(query))
  ) : visibleEvents;
  const isFuture = (row: Row) => String(row.date).slice(0, 10) >= today;
  const ordered = [...filtered].sort((a, b) => {
    const aFuture = isFuture(a), bFuture = isFuture(b);
    if (aFuture !== bFuture) return aFuture ? -1 : 1;
    return aFuture
      ? String(a.date).localeCompare(String(b.date))
      : String(b.date).localeCompare(String(a.date));
  });
  const columns = ["name", "symbol", "date", "publication_timing", "revenue_estimate", "reported_revenue", "eps_estimate", "reported_eps"];
  const labels: Record<string, string> = {
    name: "Unternehmen", symbol: "Ticker", date: "Berichtstag", publication_timing: "Zeitpunkt",
    revenue_estimate: "Revenue-Prognose", reported_revenue: "Gemeldeter Revenue",
    eps_estimate: "EPS-Prognose", reported_eps: "Gemeldeter EPS"
  };
  document.querySelector<HTMLTableSectionElement>("#table-head")!.innerHTML = "<tr>" + columns.map((key) => "<th>" + escapeHtml(labels[key]) + "</th>").join("") + "</tr>";
  const shown = ordered.slice(0, 100);
  document.querySelector<HTMLTableSectionElement>("#table-body")!.innerHTML = shown.map((row) => "<tr>" + columns.map((key) => {
    if (key === "revenue_estimate" || key === "reported_revenue") return "<td>" + escapeHtml(formatRevenue(row[key], String(row.revenue_currency || "USD"))) + "</td>";
    if (key === "date") return "<td>" + escapeHtml(formatDate(String(row[key] || ""))) + "</td>";
    if (key === "eps_estimate" || key === "reported_eps") return "<td>" + escapeHtml(formatCell(key, row[key])) + "</td>";
    if (key === "publication_timing") {
      const timing: Record<string, string> = { BMO: "Vor Börsenöffnung", AMC: "Nach Börsenschluss", TAS: "Im Tagesverlauf" };
      return "<td>" + escapeHtml(timing[String(row[key])] || row[key] || "–") + "</td>";
    }
    return "<td>" + escapeHtml(row[key] || "–") + "</td>";
  }).join("") + "</tr>").join("");
  document.querySelector<HTMLElement>("#table-meta")!.textContent = ordered.length.toLocaleString("de-DE") + " Earnings-Termine" + (query ? " · gefiltert" : "");
  document.querySelector<HTMLElement>("#table-foot")!.textContent = ordered.length > shown.length ? "Die Tabelle zeigt 100 passende Termine. Nutze die Suche für weitere Firmen oder Ticker." : "";
}

function summaryCards(rows: Row[], meta: DatasetMeta): string {
  const symbols = new Set(rows.map((row) => fieldValue(row, ["symbol", "ticker", "pair"])).filter((value) => value !== undefined));
  const recent = rows.length ? rows[rows.length - 1] : undefined;
  const latest = recent ? fieldValue(recent, ["close", "rate", "price", "value"]) : undefined;
  return [
    '<article class="summary-card"><span>Werte im Datensatz</span><strong>' + escapeHtml(symbols.size || rows.length) + '</strong><small>Instrumente und Einträge</small></article>',
    '<article class="summary-card"><span>Einträge</span><strong>' + escapeHtml(rows.length.toLocaleString("de-DE")) + '</strong><small>Zeilen verfügbar</small></article>',
    '<article class="summary-card"><span>Letzter Messwert</span><strong>' + escapeHtml(latest === undefined ? "–" : formatCell("close", latest)) + '</strong><small>' + escapeHtml(recent ? fieldValue(recent, ["symbol", "ticker", "pair"]) || "Aktueller Datensatz" : "Noch keine Messung") + '</small></article>',
    '<article class="summary-card"><span>Snapshot</span><strong class="summary-date">' + escapeHtml(formatDate(meta.updated_at)) + '</strong><small>vom Atlas-Pi</small></article>'
  ].join("");
}

function renderTable(rows: Row[]): void {
  const query = searchInput.value.trim().toLocaleLowerCase("de-DE");
  const filtered = query ? rows.filter((row) => Object.values(row).some((value) => formatCell("", value).toLocaleLowerCase("de-DE").includes(query))) : rows;
  const preferred = ["symbol", "ticker", "name", "pair", "bar_time", "date", "open", "high", "low", "close", "rate", "volume", "publication_timing"];
  const allKeys = Array.from(new Set(filtered.flatMap((row) => Object.keys(row))));
  const columns = preferred.filter((key) => allKeys.includes(key)).concat(allKeys.filter((key) => !preferred.includes(key))).slice(0, 10);
  const timeKey = ["bar_time", "date", "timestamp", "datetime", "time"].find((key) => filtered.some((row) => typeof row[key] === "string"));
  const ordered = timeKey ? [...filtered].sort((a, b) => Date.parse(String(b[timeKey])) - Date.parse(String(a[timeKey]))) : filtered;
  const columnLabels: Record<string, string> = {
    symbol: "Ticker", ticker: "Ticker", name: "Unternehmen", pair: "Währungspaar",
    bar_time: "Zeit (Berlin)", date: "Datum", open: "Eröffnung", high: "Hoch",
    low: "Tief", close: "Kurs", adj_close: "Kurs (angepasst)", volume: "Volumen"
  };
  document.querySelector<HTMLTableSectionElement>("#table-head")!.innerHTML = columns.length ? "<tr>" + columns.map((key) => "<th>" + escapeHtml(columnLabels[key] || key.replaceAll("_", " ")) + "</th>").join("") + "</tr>" : "";
  const shown = ordered.slice(0, 100);
  document.querySelector<HTMLTableSectionElement>("#table-body")!.innerHTML = shown.map((row) => "<tr>" + columns.map((key) => "<td>" + escapeHtml(formatCell(key, row[key])) + "</td>").join("") + "</tr>").join("");
  document.querySelector<HTMLElement>("#table-meta")!.textContent = filtered.length.toLocaleString("de-DE") + " Einträge" + (query ? " · gefiltert" : "");
  document.querySelector<HTMLElement>("#table-foot")!.textContent = filtered.length > shown.length ? "Die Tabelle zeigt die 100 neuesten passenden Einträge. Suche, um weitere Werte einzugrenzen." : "";
}

function setMessage(message: string, error = false): void {
  const element = document.querySelector<HTMLElement>("#message")!;
  element.hidden = !message;
  element.classList.toggle("error", error);
  element.textContent = message;
}


async function loadEquityHistory(symbol: string): Promise<void> {
  const chart = document.querySelector<HTMLDivElement>("#chart")!;
  historyCoverage.hidden = false;
  chart.innerHTML = '<div class="empty-state">Historische Kurse für ' + escapeHtml(symbol) + ' werden geladen …</div>';
  try {
    let cached = historyCache.get(symbol);
    if (!cached) {
      const filename = "equity_history_" + symbol + ".json";
      const documentData = await fetchJson<JsonObject>("/api/data?dataset=" + encodeURIComponent(filename));
      const rows = extractRows(documentData);
      const from = String(documentData.available_from || (rows[0] && rows[0].bar_time) || "");
      const to = String(documentData.available_to || (rows[rows.length - 1] && rows[rows.length - 1].bar_time) || "");
      cached = { rows, from, to };
      historyCache.set(symbol, cached);
    }
    const combined = new Map<string, Row>();
    for (const row of cached.rows) {
      const timestamp = String(row.bar_time || row.date || "");
      if (timestamp) combined.set(timestamp, row);
    }
    const live = allRows.find((row) => String(fieldValue(row, ["symbol", "ticker"]) || "") === symbol);
    if (live) {
      const timestamp = String(live.bar_time || live.date || "");
      if (timestamp) combined.set(timestamp, live);
    }
    const rows = Array.from(combined.values()).sort((a, b) => Date.parse(String(a.bar_time || a.date)) - Date.parse(String(b.bar_time || b.date)));
    const fromDate = cached.from ? formatDate(cached.from) : "unbekannt";
    const toDate = cached.to ? formatDate(cached.to) : "unbekannt";
    const availableDays = cached.from && cached.to ? Math.max(1, Math.ceil((Date.parse(cached.to) - Date.parse(cached.from)) / 86400000)) : 0;
    const requestedDays: Record<string, number> = { "3d": 3, "1w": 7, "1m": 30, "3m": 91, "6m": 183, "1y": 365, "3y": 1095, "5y": 1825 };
    const labels: Record<string, string> = { max: "Maximum", "5y": "5 Jahre", "3y": "3 Jahre", "1y": "1 Jahr", "6m": "6 Monate", "3m": "3 Monate", "1m": "1 Monat", "1w": "1 Woche", "3d": "3 Tage" };
    const wanted = requestedDays[rangeSelect.value];
    const shortfall = wanted && availableDays && wanted > availableDays ? " · Quelle enthält weniger Historie als gewählt; angezeigt wird der gesamte vorhandene Zeitraum." : "";
    historyCoverage.textContent = "Kursarchiv: " + fromDate + " bis " + toDate + " · " + availableDays + " Tage verfügbar · Zeitraum: " + (labels[rangeSelect.value] || "Maximum") + shortfall;
    renderChart(rows, "equity_hourly_prices");
  } catch (error) {
    historyCoverage.textContent = "Die historische Kursdatei für " + symbol + " konnte nicht geladen werden.";
    chart.innerHTML = '<div class="empty-state"><span class="empty-mark">◎</span><strong>Verlauf nicht verfügbar.</strong><span>' + escapeHtml(error instanceof Error ? error.message : "Atlas-Datensatz nicht erreichbar.") + "</span></div>";
  }
}

function renderDataset(): void {
  if (!activeMeta || !activeDocument) return;
  allRows = extractRows(activeDocument);
  document.querySelector<HTMLElement>("#source-name")!.textContent = String(activeDocument.provider || "Atlas Scraper");
  document.querySelector<HTMLElement>("#dataset-description")!.textContent = "Dataset: " + niceName(activeMeta.dataset);
  document.querySelector<HTMLElement>("#dataset-updated")!.textContent = formatDate(activeMeta.updated_at);
  document.querySelector<HTMLElement>("#record-total")!.textContent = Number(activeMeta.record_count ?? allRows.length).toLocaleString("de-DE");
  document.querySelector<HTMLElement>("#dataset-size")!.textContent = (activeMeta.bytes / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " KB";
  const isEarnings = activeMeta.dataset === "sp500_upcoming_earnings";
  const symbols = Array.from(new Set(allRows.map((row) => String(fieldValue(row, ["symbol", "ticker", "pair"]) || "")).filter(Boolean))).sort();
  const isEquity = activeMeta.dataset === "equity_hourly_prices";
  const previousSymbol = instrumentSelect.value;
  earningsRangeWrap.hidden = !isEarnings;
  const currencies = Array.from(new Set(allRows.map((row) => String(row.revenue_currency || "")).filter(Boolean))).sort();
  const previousCurrency = earningsCurrencySelect.value;
  earningsCurrencySelect.innerHTML = currencies.map((currency) => '<option value="' + escapeHtml(currency) + '">' + escapeHtml(currency) + '</option>').join("");
  earningsCurrencyWrap.hidden = !isEarnings || currencies.length < 2;
  if (currencies.includes(previousCurrency)) earningsCurrencySelect.value = previousCurrency;
  else if (currencies.includes("USD")) earningsCurrencySelect.value = "USD";
  else if (currencies.length) earningsCurrencySelect.value = currencies[0];
  instrumentWrap.hidden = isEarnings || (!isEquity && symbols.length < 2);
  rangeWrap.hidden = !isEquity;
  historyCoverage.hidden = !isEquity;
  instrumentSelect.innerHTML = symbols.map((symbol) => {
    const row = allRows.find((entry) => String(fieldValue(entry, ["symbol", "ticker", "pair"]) || "") === symbol);
    const label = row ? symbol + " · " + String(row.name || "") : symbol;
    return '<option value="' + escapeHtml(symbol) + '">' + escapeHtml(label) + "</option>";
  }).join("");
  if (symbols.includes(previousSymbol)) instrumentSelect.value = previousSymbol;
  else if (isEquity && symbols.includes("AAPL")) instrumentSelect.value = "AAPL";
  if (isEarnings) {
    const range = document.querySelector<HTMLSelectElement>("#range-select")!;
    range.value = "max";
    renderEarningsView();
  } else {
    document.querySelector<HTMLDivElement>("#summary")!.innerHTML = summaryCards(allRows, activeMeta);
    if (isEquity && instrumentSelect.value) void loadEquityHistory(instrumentSelect.value);
    else renderChart(allRows, activeMeta.dataset);
    renderTable(allRows);
  }
  setMessage("");
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Datenabruf fehlgeschlagen (" + response.status + ")");
  return body as T;
}

async function loadDataset(meta: DatasetMeta): Promise<void> {
  activeMeta = meta;
  activeDocument = undefined;
  document.querySelector<HTMLDivElement>("#chart")!.innerHTML = '<div class="empty-state">Atlas-Datensatz wird geladen …</div>';
  try {
    activeDocument = await fetchJson<JsonObject>("/api/data?dataset=" + encodeURIComponent(meta.filename));
    renderDataset();
  } catch (error) {
    setMessage(error instanceof Error ? error.message : "Datensatz konnte nicht geladen werden.", true);
    document.querySelector<HTMLDivElement>("#chart")!.innerHTML = '<div class="empty-state">Der Datensatz ist momentan nicht verfügbar.</div>';
  }
}

async function loadCatalog(keepSelection = true): Promise<void> {
  setMessage("");
  refreshButton.disabled = true;
  try {
    catalog = await fetchJson<Catalog>("/api/data");
    const datasets = [...(catalog.datasets || [])].filter((meta) => !meta.dataset.startsWith("equity_history_")).sort((a, b) => (priority[a.dataset] ?? 99) - (priority[b.dataset] ?? 99) || a.dataset.localeCompare(b.dataset));
    datasetSelect.innerHTML = datasets.map((meta) => '<option value="' + escapeHtml(meta.filename) + '">' + escapeHtml(niceName(meta.dataset)) + "</option>").join("");
    datasetSelect.disabled = datasets.length === 0;

    if (!datasets.length) {
      activeMeta = undefined;
      activeDocument = undefined;
      document.querySelector<HTMLDivElement>("#summary")!.innerHTML = "";
      document.querySelector<HTMLDivElement>("#chart")!.innerHTML = '<div class="empty-state"><span class="empty-mark">◎</span><strong>Atlas ist erreichbar, aber noch keine Datensätze sind veröffentlicht.</strong><span>Der Scraper legt nach seinem nächsten Lauf die ersten Dateien ab.</span></div>';
      document.querySelector<HTMLElement>("#table-meta")!.textContent = "Keine Datensätze verfügbar";
      return;
    }
    const previous = keepSelection && activeMeta ? datasets.find((item) => item.dataset === activeMeta?.dataset) : undefined;
    const selected = previous || datasets.find((item) => item.dataset === "sp500_upcoming_earnings") || datasets.find((item) => item.dataset === "equity_hourly_prices") || datasets[0];
    datasetSelect.value = selected.filename;
    document.querySelector<HTMLElement>("#last-refresh")!.textContent = "Datenstand Berlin: " + new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }).format(new Date(selected.updated_at));
    await loadDataset(selected);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : "Atlas konnte nicht erreicht werden.", true);
    document.querySelector<HTMLDivElement>("#chart")!.innerHTML = '<div class="empty-state">Die Verbindung zu Atlas konnte nicht aufgebaut werden.</div>';
  } finally {
    refreshButton.disabled = false;
  }
}

datasetSelect.addEventListener("change", () => {
  const selected = catalog.datasets.find((item) => item.filename === datasetSelect.value);
  if (selected) void loadDataset(selected);
});
refreshButton.addEventListener("click", () => void loadCatalog(true));
instrumentSelect.addEventListener("change", () => activeMeta?.dataset === "equity_hourly_prices" ? void loadEquityHistory(instrumentSelect.value) : renderChart(allRows, activeMeta?.dataset || ""));
rangeSelect.addEventListener("change", () => activeMeta?.dataset === "equity_hourly_prices" ? void loadEquityHistory(instrumentSelect.value) : renderChart(allRows, activeMeta?.dataset || ""));
searchInput.placeholder = "Firma oder Ticker suchen";
searchInput.addEventListener("input", () => activeMeta?.dataset === "sp500_upcoming_earnings" ? renderEarningsView() : renderTable(allRows));
earningsRangeSelect.addEventListener("change", () => activeMeta?.dataset === "sp500_upcoming_earnings" ? renderEarningsView() : undefined);
earningsCurrencySelect.addEventListener("change", () => activeMeta?.dataset === "sp500_upcoming_earnings" ? renderEarningsView() : undefined);
void loadCatalog(false);
