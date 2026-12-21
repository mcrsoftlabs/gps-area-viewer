# GPS Area Viewer · Web v16

Designed and developed by Mithun C Nair (MCR).

Download a JSON backup of important work before upgrading. Close older tabs. Extract the patch over the Web v15.2 folder containing index.html, preserving subfolders. Keep existing vendor files. Serve the folder with VS Code Live Server or Python's HTTP server. Use HTTPS for the installed PWA at /gps-area-viewer/. After the new service worker activates, reload and check About for Web v16.

## Projects and recovery

- Projects → Save copy creates a named local snapshot. Open restores a copy into the working map. Replace updates the named copy. New map starts a fresh workspace. Opening or starting a map resets undo history. Clear All clears the working map only.
- IndexedDB autosaves the working map separately, including an unfinished drawing or vertex edit. Wait for Saved locally before closing. Reopen in the same browser profile and origin. Clearing site data, private browsing or storage eviction can remove this data. Projects do not sync across devices.
- When upgrading on the same site, v16 imports the previous localStorage draft. It removes the old entry only after a successful IndexedDB transaction and only if it is unchanged. Stale writes from another tab are rejected. On storage errors, download a backup before reloading. When IndexedDB is unavailable the fallback only supports a single local draft.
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
- GPX, KML, KMZ, XML and Garmin GDB have a 64 MiB file limit and a 256 MiB batch limit. Embedded KML has a combined 32 MiB limit. KMZ reads all embedded KML documents without following external links. Garmin v1–3 import supports tracks, waypoints and routes with resolvable points. Garmin records that cannot be read are reported. Check the import messages and feature counts before measuring. GPX and Garmin closed tracks with invalid boundaries remain lines. Invalid KML polygons are rejected.
- Map imagery requires an internet connection. GPS calculations and file conversions run locally. Map providers can infer the area viewed.

## Checking the release

Serve tests/index.html over HTTP(S) with IndexedDB and Workers enabled for all 66 checks to run the regression suite with synthetic data. It uses the bundled libraries and does not access saved projects. Verify live tiles, touch editing, downloads, offline reopening and a real Garmin file on the intended devices before distribution.
