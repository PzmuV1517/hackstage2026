# Organizer Command Center visual QA

Tested the Expo web app in isolated Chromium against the local API, PostGIS and object storage after migration 0009. Used an authenticated organizer and a separate guest session. No fixture responses or screenshot backgrounds.

| Viewport | Sidebar | Command map | Overview |
| --- | ---: | ---: | --- |
| 1920 × 1080 | 281 px | 1139 × 584 | One viewport |
| 1672 × 941 reference | 245 px | 991 × 509 | One viewport |
| 1440 × 900 | 211 px | 854 × 491 | One viewport |
| 1280 × 800 | 195 px | 754 × 430 | One viewport |
| 820 × 1180 | Drawer | 796 × 614 | Three indicators per row, charts below feed |
| 390 × 844 | Drawer | 366 × 439 | Two indicators per row, layers collapsed |

Compared against the supplied Overview. At reference size the map starts at (263, 215), within three pixels of the target. All six cards share one row above the map, the activity and content rail sits on the right, and all three charts fit below. No horizontal workspace scrolling at the tested sizes. Verified drawer behavior, keyboard dismissal, zoom, panning, full-screen mode, layer toggles, stage selection, media preview and reporting period changes.

Fixed default button styles overriding navigation and KPI alignment, grouped crowded recording markers by zoom, moved the eastern stage label clear of the zoom controls and fitted the festival name in the sidebar. Rechecked desktop and touch layouts.

The venue uses Crowdly’s existing illustrated map. The demo clock, measured recording clusters, actual thumbnails and sparse charts differ from the illustrative reference. Percent changes need a nonzero baseline. No measured crowd engagement or quality score is available. The map shows recording coverage only.

Visual QA final result: passed for the tested browser sizes. Native hardware and production-scale load were outside this check.
