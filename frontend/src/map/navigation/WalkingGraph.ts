import type { Point } from '../MapGeometry';

export type Edge = { a: Point; b: Point; length: number; tolerance: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const exampleStart = { x: 906, y: 376 };

// The plan is schematic. These are conservative centerlines in plan space.
// Shared coordinate pairs are junctions. A crossing alone never connects paths.
export function walkingGraph() {
  const edges: Edge[] = [];
  const nodes = new Map<string, Point>();
  function path(tolerance: number, ...line: [number, number][]) {
    let a: Point | undefined;
    for (const [x, y] of line) {
      const key = x + ',' + y;
      const b = nodes.get(key) ?? { x, y };
      nodes.set(key, b);
      if (a) edges.push({ a, b, length: distance(a, b), tolerance });
      a = b;
    }
  }

  // Essence plaza, upper food-court promenade and the central junction.
  path(13, [937,366], [906,376], [875,354], [840,336], [803,325], [757,323],
    [709,326], [669,339], [634,359], [590,380], [565,394], [545,411], [532,432]);
  path(7, [532,432], [518,432], [504,438], [497,449], [503,462], [518,468],
    [534,460], [537,445], [532,432]);
  path(9, [565,394], [568,352], [569,319], [563,289], [543,275], [474,265], [426,264],
    [388,258], [342,251], [306,242], [277,238]);
  // Upper entrance and west side of the activation blocks.
  path(8, [67,137], [92,154], [126,172], [137,192], [190,196], [223,198], [230,225], [250,235], [277,238]);
  path(5, [277,238], [296,258], [303,285], [288,300], [273,319], [257,352], [244,376]);
  path(6, [244,376], [228,379], [224,390], [232,401], [248,398], [252,389], [244,376]);
  path(6, [252,389], [311,398], [378,405], [446,413], [473,429], [497,449]);
  path(6, [224,390], [185,390], [155,388], [120,385]);
  // Main field. Follow the three curved paths around the roundabout and runway.
  path(6, [232,401], [229,439], [227,486], [231,526], [241,570]);
  path(6, [241,570], [229,583], [230,601], [247,613], [263,609], [272,589], [263,574], [241,570]);
  path(6, [272,589], [312,570], [342,558], [371,544], [400,527], [429,508],
    [453,491], [475,470], [497,449]);
  path(6, [263,609], [287,638], [316,664], [352,689], [394,712], [444,736],
    [452,684], [458,626], [466,555], [474,493], [475,470]);
  // East and south plaza. Stay outside the rows of stands and VIP decks.
  path(10, [906,376], [918,399], [932,432], [940,466], [932,505], [924,549],
    [921,592], [918,633], [909,677], [900,718], [900,776], [899,823]);
  path(7, [909,677], [881,674], [854,668], [835,648], [816,624], [799,608],
    [775,607], [743,607], [715,597], [687,600]);
  path(5, [799,608], [804,589], [818,576], [822,548], [814,514], [791,494], [770,491],
    [744,503], [705,505], [662,510], [649,523]);
  path(5, [791,494], [804,478], [803,460], [787,451], [763,444], [725,439],
    [685,431], [651,425], [619,420], [580,420], [558,425], [537,445]);
  path(5, [534,460], [543,478], [546,502], [573,507], [615,514], [639,518], [649,523]);
  // The garden and the public forecourt of Nibiru Arena.
  path(4, [649,523], [619,554], [592,581], [584,590], [590,598], [605,595], [605,585], [592,581]);
  path(4, [605,595], [644,597], [687,600], [716,668], [648,666], [580,665], [540,661], [590,598]);
  path(4, [649,523], [657,549], [670,575], [687,600]);
  path(9, [580,665], [577,690], [584,724], [578,757], [577,795]);
  // The lower entry lane ends at a canopy. No through-access is confirmed.
  path(8, [1012,1002], [982,971], [942,950], [904,946], [884,926], [883,886]);
  return edges;
}

export const network = walkingGraph();
