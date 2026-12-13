# Beach, Please! 2026 map

## Artwork and registration

The attendee map and Organizer Dashboard share the full 1536 × 1024 `beach-please-2026-clean.png` supplied in the Crowdly integration package. Its SHA-256 is `90c039a520e1e3a539dc2ba307ad836ef528027eed060344f4949f6f9a97c678`. Decoded RGBA occupies 6 MiB. The labeled reference and the optional synthetic scenario stay outside the app.

`data/map-config.json` defines the frame and fixed position. The origin is at the top left. All screen positions use translation plus scale times the illustration point. Markers keep screen-sized touch targets. `data/pois.json` supplies 32 landmarks. The package's music and partner legends (references 01 and 04) also identify Eclipse Music Spot, Domeniile Mitroi, The Bus and Coca-Cola. Codes repeat across legends. Selection uses the landmark ID and kind.

`CoordinateAdapter.ts` registers the API's 2026 normalized positions against the previous 1080 × 1020 drawing. Six known festival sites map to the corresponding illustration anchors by ID. The other control points are Nibiru, The Fool, first aid, the southeast entrance and two roundabouts. Each pair supplies a local offset. Arbitrary recordings, mission centers and dashboard cells blend those offsets with inverse squared distance weights. The ratio between the drawn and normalized entrance separations sets a common display scale for offsets and mission radii. All locations are approximate. The API retains the original coordinates and radii for validation.

The separate July 2025 fixture projection rotates offsets around `st_main` by 180 degrees at 690 illustration pixels per normalized unit. Only the explicit mock setting enables that projection. Its single recording snapshot is displayed at its exact timestamp.

## Recordings and missions

The heatmap sums Gaussian contributions from the selected five-minute recording window on a 192 × 128 indexed PNG. Each cell covers 8 × 8 illustration pixels. The colors are relative to that window's peak. They describe accepted recordings only. The organizer map weights each sample by its recording count for the selected reporting period.

The recording timeline and the mission clock are independent. The server's festival clock and freeze flag take precedence when replay is configured. The blue position is local to the map. Selecting a mission or recentering changes the camera only. Upload and Replay continue to use their API identifiers. Video timestamps, GPS and validation stay in the existing pipeline.

`navigation/WalkingGraph.ts` builds an undirected network from the supplied walkway polylines. The bends around the west plaza, main lawn and east food court were adjusted to follow the paths around planted islands and stalls. Only named endpoints connect edges. A* starts at the configured position and finishes at a named approach or a connected path inside the projected mission radius. The audience lawn between the main VIP deck and the eastern stands uses the same plaza approach as the Main Stage. The preview stops at the plaza even when the highlighted filming area lies farther onto the lawn. An unreachable target stays selected without a connecting line. These routes illustrate the drawing and have no verified physical scale.

## Interaction references

Inspected the registry sources on 12 December 2026. Reimplemented the motion and interaction patterns in React Native with no Watermelon runtime or bundled registry source.

- [Continuous Tabs](https://registry.watermelon.sh/r/continuous-tabs.json) — measured spring pill for filters and detail tabs.
- [Fluid Tabs](https://registry.watermelon.sh/r/fluid-tabs.json) — navigation indicator and icon emphasis.
- [Extended Toolbar](https://registry.watermelon.sh/r/extended-toolbar.json) — secondary controls revealed from the layers button.
- [Morphing Discovery Bar](https://registry.watermelon.sh/r/morphing-discovery-bar.json) — compact search expanding into results.
- [Sheet](https://registry.watermelon.sh/r/sheet-2.json) — bottom panel, heading, content and dismissal with native drag snap points.
