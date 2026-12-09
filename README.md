# GPS Area Viewer, web edition

A static app: plain HTML, CSS and JavaScript. No build step and no server code.

**Try it:** double-click `index.html`.

**Use it on phones:** upload this whole folder to any static host with https (GitHub Pages, Netlify, Cloudflare Pages). Open the address on the phone and choose "Add to Home Screen". After the first visit the app opens offline; map backgrounds still need a connection.

| File | Purpose |
|---|---|
| `js/geo.js` | Measurement, auto join, coordinate parsing |
| `js/io.js` | GPX, KML, KMZ and Garmin GDB reading; KML, KMZ, SHP and PDF writing |
| `js/sheet.js` | Sketch map and map image |
| `js/app.js` | Interface |
| `sw.js` | Offline support. Raise the number in `CACHE` with each release |

## Differences from desktop 2.6

- Maps come from Esri (satellite), OpenStreetMap and OpenTopoMap. Google tiles are left out: Google's terms require its own API and a billing key on the web. Check each provider's terms before heavy or commercial use. Opened from disk, all three styles use Esri, because OpenStreetMap refuses pages that send no web address.
- Garmin `.gdb` files are read directly, without GPSBabel. Tracks and waypoints are imported; saved routes are not.
- Spherical methods use a radius of 6,378,137 m. If the desktop app uses another radius, change `R` in `js/geo.js` to match.
- Auto join pairs two ends only when each is the other's single candidate within the tolerance.
