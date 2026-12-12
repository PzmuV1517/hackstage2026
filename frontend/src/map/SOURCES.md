# Beach, Please! 2026 map

Reviewed 12 December 2026. The displayed venue is the 8–12 July 2026 edition at NIBIRU, Costinești.

## Cartography

- [InfoMusic, 8 July 2026](https://www.infomusic.ro/2026/07/beach-please-2026-program-scene-ore/) published the [edition-specific stage plan](https://static.infomusic.ro/media/2026/07/harta-beach-please-2026-scene.jpg). The best edition-specific source located was 1080 × 1440. The drawing area above the legend defines a 1080 × 1020 world. Right is +x, down is +y. There is no verified north arrow, projection or physical distance scale.
- [NIBIRU map](https://nibiru.net/harta) and [general 2026 site plan](https://nibiru.net/harta/harta-oficiala-2026-v2.webp) at 3840 × 2016 helped identify common facility symbols and the food area. Its stage and attraction layout differs. Edition-specific positions take precedence. [Festival archive](https://beach-please.ro/previous-editions) provided context only.
- Compared the new illustration side by side and at 46% reference opacity. Control points include the main runway tip near (238,708), roundabouts at (250,591) and (519,450), gates near (67,137) and (1012,1002), and stage anchors A–D in `MapGeometry.ts`. Adjustments included shortening the runway and uncovering the center garden paths. The diagram does not establish exact fences, roof lines, small stand boundaries, trees, lighting or individual partner assignments. Unidentified activations are grouped. Use for exploration only.

All four local layers are original procedural illustrations drawn for the project. Terrain is a 1620 × 1530 JPEG. Paths and lighting (including vegetation) are separate 1620 × 1530 transparent PNGs. Structures are a 2160 × 2040 transparent PNG. The common frame uses the full extent of each asset, with about 45 MiB of decoded RGBA at full resolution. These layers avoid a per-frame scene of hundreds of vector objects. For replacement artwork retain the same aspect ratio and registration. The camera maps each point to translation + scale × world point. Interactive symbols stay in screen points.

Use the original layers under the project's terms. No source artwork, sponsor logos, third-party screenshots or licensed photo library are included in these assets. The source plans and local review comparisons are reference material only. Seek permission for redistribution of third-party artwork. Video previews use the API thumbnail URLs. The fixtures return unrelated sample photographs.

## Data boundary

The contract fixtures describe July 2025, including just one map snapshot at 22:06 on 10 July. The histogram covers a different granularity. Show the snapshot only within its five-minute window. Counts in the stage sheet use the matched setlist IDs, excluding the unmatched recording. Heat sums Gaussian contributions from the map endpoint with a 44-unit standard deviation. Colors are relative to the window peak with a minimum peak of two. This measures recording activity only.

`CoordinateAdapter.ts` rotates the 2025 mock offsets around `st_main` by 180 degrees at 690 plan units per normalized unit to illustrate a stage-facing audience. It preserves the input IDs and relative displacements. The scale is an illustration choice. The old sponsor mission does not establish a sponsor location in 2026. No second-stage equivalence is assumed. The adapter is disabled for non-mock data.

Before enabling live spatial layers, supply edition-specific normalized stage, mission, place and accepted video coordinates, matching performance and song IDs, real thumbnails and time windows. Confirm coordinate axes, bounds and registration against several non-collinear plan landmarks, including the main stage and gates. The current backend has 2026 bounds but repeats the mock stage positions. GPS bounds alone cannot align this diagram. Replace the projection and stage ID mapping once calibrated. Until then live positions are withheld, and the expanded timeline lists available video IDs.

Demo registration (December 2026): for live 2026 data the API's normalized x/y are read as fractions of this plan (x·1080, y·1020), and `backend/app/festival.json` places stages and places in that frame (Main Stage A = 0.214, 0.776). The backend maps GPS to x/y linearly through the festival bounds, so planted demo GPS lands on the plan. This is not a surveyed fit and must be replaced before real positions are shown.

## Mission navigation

The annotated Crowdly screenshot places the example at about (516,434) in a displayed plan from (24,230) to (610,783). This becomes (906,376) in the shared world. The 2025 fixture’s available mission projects to (438,516). Its accessible approach is approximately (431,506) on the public path inside the fixture radius. The underlying mission ID and coordinates stay unchanged.

`navigation/WalkingGraph.ts` traces a subset of the illustrated pedestrian corridors. Adjacent vertices have Euclidean edge lengths in world units. The lower entrance stops before a canopy whose public through-access is unknown. A* projects the origin onto a nearby corridor and the destination onto a path within the mission radius. It never adds an off-path segment to the building or pin. The graph is for demonstration. Real pedestrian access, closures, accessibility and barriers require organizer review.

The demo assumes a 600 m wide scenario over 1080 plan units. This is a simulation setting, independent of GPS. Walking time uses 1.2 m/s, rounded up to whole minutes. Simulated playback runs at 15×. After a detour the total includes the distance already walked and the new route, excluding the manual relocation. Activity heat never alters routing costs.

For real navigation, pair survey-quality WGS84 positions with identifiable plan coordinates at both entrances, multiple path intersections and stages spread across the site. Use at least three non-collinear pairs for an affine fit and independent retained landmarks to measure error. Check orientation and local scale against surveyed walkway lengths. A distorted plan may require local transforms and per-edge distances. Supply the verified venue boundary, headings, actual mission positions/radii in the same frame and organizer-approved walkable paths before enabling live routes. The 2026 bounds are only a coarse rejection check.

GPS is opt-in and foreground only. No raw location or route is sent to the Crowdly API or saved. In the absence of a verified projection, a fix inside the coarse bounds produces a calibration message. A simulated walk never validates a mission. Arrival opens the existing upload route with the original mission ID only when the user chooses to upload.

## Interaction references

Inspected the registry sources on 12 December 2026. Reimplemented the motion and interaction patterns in React Native with no Watermelon runtime or bundled registry source.

- [Continuous Tabs](https://registry.watermelon.sh/r/continuous-tabs.json) — measured spring pill for filters and detail tabs.
- [Fluid Tabs](https://registry.watermelon.sh/r/fluid-tabs.json) — navigation indicator and icon emphasis.
- [Extended Toolbar](https://registry.watermelon.sh/r/extended-toolbar.json) — secondary controls revealed from the layers button.
- [Morphing Discovery Bar](https://registry.watermelon.sh/r/morphing-discovery-bar.json) — compact search expanding into results.
- [Sheet](https://registry.watermelon.sh/r/sheet-2.json) — bottom panel, heading, content and dismissal with native drag snap points.
