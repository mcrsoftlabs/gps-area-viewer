# GPS Area Viewer · Web v18.2

Designed and developed by Mithun C Nair (MCR).

Download a JSON backup of important work before upgrading. Close older tabs. Extract the patch over the Web v18.1 folder containing index.html, preserving subfolders. Keep existing vendor files. Serve the folder with VS Code Live Server or Python's HTTP server. Use HTTPS for the installed PWA at /gps-area-viewer/. After the new service worker activates, reload and check About for Web v18.2.

## Web v18.2 field guide

- Tracks → Layers searches by name, type and source. Source groups switch a file's layers on or off. Filters only narrow the list. Select matches to replace the current checked set, or expand one row and choose Select only.
- Tracks → Layer tools → Split by target area uses the active measurement method. Select one actual polygon, set the target unit and choose a side. A straight latitude or longitude cut may give multiple pieces. Sum the Target pieces. Check the result against the original before field use. Straight cuts in geographic coordinates can introduce small measurement differences, particularly over long distances.
- Buffer zone uses local WGS84 azimuthal equidistant coordinates with rounded corners. Positive metres expand a polygon or surround a track. Negative metres shrink a polygon. For a point, expand its Points row. Limit 50 km buffer, with layer vertices within 100 km of the centre. Results are approximate and intended for local work. Original layers stay available.
- Expand an imported track to view Elevation profile. GPX elevations, KML third coordinates and Garmin track heights are used where present. Heights are in metres and may include placeholders supplied by the device. No terrain lookup or smoothing. Gaps break the graph. Editing vertices removes the profile on the edited layer. Preserve a JSON copy before edits.
- Coordinate grid follows the map border ticks. In PDF layout, leave scale blank for automatic fit or enter a denominator (5000 for 1 to 5000). Print the resulting PDF at actual size on matching paper.
- Continuous GPS recording is removed. The location control requests a single position. Previously saved paths remain ordinary tracks.
- JSTS 1.6.2 is included under the Eclipse Distribution License in vendor/jsts-LICENSE.txt.


In Edit vertices, double-click or double-tap the same line segment within 400 ms to insert one vertex. Only the part you tap needs to be visible. The editor checks the original edges even when endpoint markers are hidden. At a hidden endpoint it reveals the existing vertex to avoid duplicates. Single-click a vertex to select it, drag to move it and double-click to remove it. On a touch screen select the vertex before dragging. New drawings still use single taps.

When editing, a waypoint follows the vertex only if the two have the same source filename and each has just one match within 3 metres. With no source, only identical coordinates match. The app infers these links from proximity, so check the named markers before finishing. Other points stay in place. Removing a vertex keeps its original independent waypoint. Finish commits the updated track and waypoint together. Cancel restores the original coordinates. Undo and redo work both during editing and after Finish.


Select only the intended open path and press Join selected tracks. If the first and last legs cross within tolerance and both overshoots are at most one metre, review the proposed intersection, trim lengths and WGS84 estimate. OK adds a validated polygon and switches off the original track. Cancel leaves it unchanged. Undo restores the previous selection. A suggested trim is an estimate, not confirmation of a surveyed corner. Long tails, ambiguous matches, estimated connectors and invalid results are excluded.


- Open Tracks → Layer tools. Check one open track to split it at an interior vertex (numbered from 1). Check two open tracks to merge them. Exactly one pair of ends must be within Gap tolerance. The estimated connector is shown in blue.
- Select one closed polygon for Split polygon. Tap two distinct map positions to define an infinite straight line. The line can create several pieces. For Union, Intersection or Difference select exactly two closed polygons. Difference subtracts the second checked polygon from the first in list order. The app switches off originals and selects the result. An empty result leaves the map unchanged. Undo restores the previous selection.
- These tools use straight lines in local latitude and longitude and validate their output. Use small, local survey layers away from the date line and poles. Degenerate intersections or very complex layers can fail. Overlay limits the product of input edge counts to 12 million. Verify field boundaries in an independent GIS before official use.
- Drag the grip beside a layer, or expand its name and use Up and Down. The top row draws last. Expand to set line colour, width and pattern. Map labels show measurements in the current units. Styles persist in project snapshots and apply to PDF and PNG linework.
- Import UTF-8 CSV or an unencrypted Excel .xlsx workbook. Use the first worksheet with Name, Latitude and Longitude headers and WGS84 decimal degrees. Names are optional. Extra columns Type (Point, Track or Polygon), Group and Ring allow grouped shapes. Ring 0 is the exterior. Positive rings are holes. Keep vertices in row order. Export Excel or CSV to obtain a template. Use JSON backups for settings, styles and source metadata. Legacy .xls is unsupported. Excel worksheet XML and shared strings together must fit 32 MiB.
- Export → PDF layout controls portrait, landscape or best fit, a survey note, author and optional measurements. The A4 or A3 PDF includes a scale bar, grid, north arrow and a compact legend with two style samples. Noto Sans Malayalam is bundled for map labels and headings. The interface remains in English.

## Projects and recovery

- Projects → Save copy creates a named local snapshot. Open restores a copy into the working map. Replace updates the named copy. New map starts a fresh workspace. Opening or starting a map resets undo history. Clear All clears the working map only.
- IndexedDB autosaves the working map separately, including an unfinished drawing or vertex edit. Wait for Saved locally before closing. Reopen in the same browser profile and origin. Clearing site data, private browsing or storage eviction can remove this data. Projects do not sync across devices.
- When upgrading on the same site, the app imports the previous localStorage draft. It removes the old entry only after a successful IndexedDB transaction and only if it is unchanged. Stale writes from another tab are rejected. On storage errors, download a backup before reloading. When IndexedDB is unavailable the fallback only supports a single local draft.
- Download backup writes the existing web-15 JSON interchange format with completed tracks and points, including hidden tracks. Import a JSON backup to restore geometry and title. Finish drawings before making portable backups.
- Ctrl+Z undoes changes. Ctrl+Y or Ctrl+Shift+Z redoes them. During drawing or vertex editing the shortcuts operate on that edit. Map data history retains up to 30 actions per session.
- Track and waypoint lists show the original filename for new imports. Older records may lack extensions or provenance. Lists show 100 rows at a time. For more than 250 points, labels appear on interaction to reduce map clutter.
- Imports, measurement during import, overlap checks on import and Auto Join run in disposable Web Workers on supported HTTP(S) sites. Cancel discards the pending batch. On file URLs or when Workers cannot be created, processing uses the main thread with limited cancellation between steps. Large redraws, restoring work and changing measurement methods can still take time.
- A spatial index narrows endpoint comparisons before geodesic matching. A sweep of bounding boxes filters distant polygons. No coordinates are simplified for measurement. File limits are ceilings, not memory guarantees. Split dense datasets on low-memory devices.
- Bundled sax-js is used by the worker. See vendor/sax-LICENSE.md.

## Measuring land

- Merge segments defaults to off. When enabled, it connects consecutive open segments of one track within Gap tolerance. Dashed blue segments are estimates included in the length. Larger gaps stay separate. Previously merged tracks cannot be separated automatically. Reimport originals to recalculate them.
- Auto Join requires unique reciprocal endpoint matches. Polygon checks are mandatory for imported, drawn, joined, edited and exported boundaries. An invalid editable outline must be corrected before Finish. Keep holes strictly inside the outline and apart from each other.
- For multiple boundaries, Measure shows the individual sum, overlap and net area. Overlap counts land covered at least twice once. Net counts each parcel once. Edge sum adds individual perimeters, including shared edges and hole edges. Vector exports preserve individual features.
- Coverage intersects straight segments in longitude and latitude and measures the resulting strips using the selected method. Use for local GPS estimates. Boundaries crossing the date line are unsupported. Very complex overlays may need a smaller selection. Verify survey work independently.
- GPX, KML, KMZ, XML, XLSX, CSV and Garmin GDB have a 64 MiB file limit and a 256 MiB batch limit. Embedded KML has a combined 32 MiB limit. KMZ reads all embedded KML documents without following external links. Garmin v1–3 import supports tracks, waypoints and routes with resolvable points. Garmin records that cannot be read are reported. Check the import messages and feature counts before measuring. GPX and Garmin closed tracks with invalid boundaries remain lines. Invalid KML polygons are rejected.
- Map imagery requires an internet connection. GPS calculations and file conversions run locally. Map providers can infer the area viewed.

## Checking the release

Serve tests/index.html over HTTP(S) with IndexedDB and Workers enabled for all 140 checks to run the regression suite with synthetic data. It uses the bundled libraries and does not access saved projects. Verify live tiles, touch editing, downloads, offline reopening and a real Garmin file on the intended devices before distribution.

## Maps in Web v18.2

Serve the app over HTTPS or localhost. The former Streets option is now explicitly labelled OpenStreetMap. Direct file opening instead labels its fallback Esri Streets.

Choose Google Maps to open a separate reference view without entering an API key. Google receives the main map centre and zoom on opening. The view is independent. Panning the reference does not edit the project or send tracks. On large screens use Match main map after moving the main map. On smaller screens close and reopen the reference. Reload view returns to the requested centre. Google controls the embedded map and actual zoom. If embedding is blocked, choose Open externally. A connection is required. No Google imagery is cached by the app or included in exports.

Optional API options offers a choice of Roadmap, Satellite, Hybrid and Terrain. Open this view sends only the current map centre, zoom and base style to a Google Maps URL. Hybrid uses satellite on that external link. The editable option uses the official Google Maps JavaScript API and keeps editable Leaflet overlays.

Only for the optional editable Google base layer, enable Maps JavaScript API and billing for your Google project. Restrict a browser key to that API and the intended website referrers (e.g. https://mcrsoftlabs.github.io/* or http://127.0.0.1:48731/* for desktop). Set quotas. Enter the key at runtime. To preconfigure a deployment, use the google-maps-key meta content in index.html with a restricted public browser key. Browser keys are visible to visitors. Never embed server keys. No key is included. The app does not save the typed key in projects, backups or browser storage.

Google Maps is opt-in each time the page opens. Returning to another base layer stops synchronizing Google. The last non-Google layer is saved. Google imagery is not included in image exports. Switch layers for PNG, or use PDF for a vector-style sketch. Online map providers receive view requests. Map details and coverage vary by location and zoom.
