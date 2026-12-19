# Website_01

Schlanke TypeScript/Vite-Oberfläche für die Marktdaten aus Atlas. Die Seite läuft auf Vercel und fragt den Raspberry Pi bei jedem Seitenaufruf serverseitig ab. Der Browser kommuniziert nur mit derselben Website-Origin.

## Architektur

- Frontend: Vite + TypeScript, ohne UI-Framework oder Chart-Bibliothek.
- API-Proxy: Vercel Function unter /api/data.
- Daten: Atlas hält JSON-Snapshots lokal; AWS/S3 wird von dieser Website und dem Scraper nicht verwendet.
- Zugriff: Der Atlas-Endpoint nutzt HTTPS über Tailscale Funnel und Bearer-Authentifizierung. Das Token bleibt ausschließlich in Vercel und Atlas.

## Einrichtung

Für das Vercel-Projekt werden diese serverseitigen Umgebungsvariablen benötigt:

- ATLAS_API_URL: HTTPS-Basis-URL des Atlas-Pi, zum Beispiel https://atlas.example.ts.net
- ATLAS_API_TOKEN: derselbe geheime Bearer-Token wie auf Atlas

ATLAS_API_TOKEN darf nie ein NEXT_PUBLIC_-Präfix erhalten. Der Proxy akzeptiert ausschließlich einen Katalogabruf oder einen Dateinamen aus dem Atlas-Manifest.

## Lokal starten

~~~sh
npm install
npm run dev
~~~

Der lokale Vite-Server zeigt die Oberfläche; der API-Aufruf benötigt die Vercel-Umgebungsvariablen und einen erreichbaren Atlas-Endpunkt.
