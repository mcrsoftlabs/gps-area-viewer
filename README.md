# GPS Area Viewer · Web v15.2

Designed and developed by Mithun C Nair (MCR).

Copy this patch over the existing web-15 or web-15.1 folder containing index.html. Keep vendor, icons and the manifest. Open the folder in VS Code and run Live Server. For the installed PWA use HTTPS at /gps-area-viewer/. Refresh after the new service worker activates. Save a copy of important projects before upgrading.

## Measuring land

- Merge segments defaults to off. When enabled, it connects consecutive open segments of one track within Gap tolerance. Dashed blue segments are estimates included in the length. Larger gaps stay separate. Previously merged tracks cannot be separated automatically. Reimport originals to recalculate them.
- Auto Join requires unique reciprocal endpoint matches. Polygon checks are mandatory for imported, drawn, joined, edited and exported boundaries. An invalid editable outline must be corrected before Finish. Keep holes strictly inside the outline and apart from each other.
- For multiple boundaries, Measure shows the individual sum, overlap and net area. Overlap counts land covered at least twice once. Net counts each parcel once. Edge sum adds individual perimeters, including shared edges and hole edges. Vector exports preserve individual features.
- Coverage intersects straight segments in longitude and latitude and measures the resulting strips using the selected method. Use for local GPS estimates. Boundaries crossing the date line are unsupported. Very complex overlays may need a smaller selection. Verify survey work independently.
- GPX, KML, KMZ, XML and Garmin GDB have a 32 MiB file limit. Embedded KML has a combined 32 MiB limit. KMZ reads all embedded KML documents without following external links. Garmin v1–3 import supports tracks, waypoints and routes with resolvable points. Garmin records that cannot be read are reported. Check the import messages and feature counts before measuring. GPX and Garmin closed tracks with invalid boundaries remain lines. Invalid KML polygons are rejected.
- Work is saved in browser storage. Failed writes preserve the previous save. Export > Download project backup saves all tracks and points, including hidden ones. Import a Web v15 JSON backup to replace tracks, points and title. Unfinished drawings are not included. For a damaged older project, download its previous save before clearing browser storage.
- Map imagery requires an internet connection. GPS calculations and file conversions run locally. Map providers can infer the area viewed.

## Checking the release

Open tests/index.html to run the regression suite with synthetic data. It uses the bundled libraries and does not access saved projects. Verify live tiles, touch editing, downloads, offline reopening and a real Garmin file on the intended devices before distribution.
