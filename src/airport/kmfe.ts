// KMFE surface model, traced from the Jeppesen 10-9 airport diagram dated 14 AUG 26 that the
// user supplied (flight-simulation chart, NOT for navigation). The chart image is not part of the
// project. Points are written as pixel positions on that 924x2000 screenshot so they can be checked
// and corrected against it. Expect roughly 10-30 m of tracing error. Hold-line positions are
// estimates. RWY 14 on Twy A follows the chart's HS1 note: the marking is perpendicular to RWY 14.

export const FT = 0.3048;

// The chart is true-north up. Scale comes from RWY 14/32's 7,120 ft length.
const PX_14: [number, number] = [281.5, 620];
const PX_32: [number, number] = [538.5, 933];
const PX_MID: [number, number] = [(PX_14[0] + PX_32[0]) / 2, (PX_14[1] + PX_32[1]) / 2];
const L1432 = 7120 * FT;
export const M_PER_PX = L1432 / Math.hypot(PX_32[0] - PX_14[0], PX_32[1] - PX_14[1]);

export interface XY { x: number; y: number }

// chart pixels -> local meters (x east, y north, origin at RWY 14/32 midpoint)
export function fromChart(px: number, py: number): XY {
  return { x: (px - PX_MID[0]) * M_PER_PX, y: (PX_MID[1] - py) * M_PER_PX };
}

export const ARP = fromChart(424, 767); // charted airport reference point
const thr14 = fromChart(...PX_14);
const thr32 = fromChart(...PX_32);
// unit vector from the RWY 14 end toward the RWY 32 end
export const RUNWAY_DIR: XY = { x: (thr32.x - thr14.x) / L1432, y: (thr32.y - thr14.y) / L1432 };
export const RUNWAY_NORMAL: XY = { x: -RUNWAY_DIR.y, y: RUNWAY_DIR.x }; // NE, terminal side

export function uvToXY(u: number, v: number): XY {
  return { x: u * RUNWAY_DIR.x + v * RUNWAY_NORMAL.x, y: u * RUNWAY_DIR.y + v * RUNWAY_NORMAL.y };
}

// Inverse of uvToXY: runway-frame meters for a point in the local frame.
export function xyToUV(p: XY): { u: number; v: number } {
  return { u: p.x * RUNWAY_DIR.x + p.y * RUNWAY_DIR.y, v: p.x * RUNWAY_NORMAL.x + p.y * RUNWAY_NORMAL.y };
}

export const RUNWAY_14_32 = { id: "14/32", widthM: 150 * FT, lengthM: L1432, thr14, thr32 };
export const RUNWAY_18_36 = {
  id: "18/36",
  widthM: 60 * FT,
  lengthM: 2639 * FT,
  thr18: fromChart(478, 662),
  thr36: fromChart(454.4, 812.5),
};

export type NodeId = string;
export type NodeKind = "gate" | "taxiway" | "hold" | "runway";
export const NODES: Record<NodeId, { id: NodeId; pos: XY; kind: NodeKind }> = {};

function n(id: NodeId, px: number, py: number, kind: NodeKind = "taxiway") {
  NODES[id] = { id, pos: fromChart(px, py), kind };
}

// Taxiway A, NW to SE
n("A_END", 297, 608.5); n("HS1", 310, 609); n("HOLD14", 313, 622, "hold"); n("A4J", 325, 637);
n("A_SPUR", 351, 665); n("A_N2", 376, 692); n("A_APN", 387, 708); n("A3J", 396, 722);
n("A_DJ", 411, 741); n("A_ARP", 430, 768); n("A_CJ", 446, 788); n("A_E1", 471, 817.5);
n("A_E2", 512.5, 870); n("A1J", 517, 876); n("A_S", 552, 921); n("HOLD32", 548.5, 928, "hold");
// runway ends and exits
n("R14", 283.5, 620, "runway"); n("R32", 539, 932.5, "runway"); n("R18", 478, 662, "runway");
n("RW_A4", 315.5, 661.5, "runway"); n("RW_A3", 379, 738.8, "runway"); n("RW_C", 444.5, 818.6, "runway");
n("RW_A1", 503.3, 890, "runway");
// Twy C (west of RWY 18/36), and the loop north of the RWY 18 end
n("C1J", 448.5, 777); n("C_D", 454.5, 737); n("C2J", 461, 691); n("C_TOP", 466, 655);
n("HOLD18", 473, 656, "hold"); n("C_NE", 488, 657);
// connectors across RWY 18/36
n("C1_W", 453, 778, "hold"); n("C1_E", 466, 781, "hold");
n("D_W", 413, 729); n("D_M", 440, 735); n("D_H1", 460, 738, "hold"); n("D_H2", 473, 740, "hold");
n("C2_W", 467, 691.5, "hold"); n("C2_E", 480, 693, "hold");
// terminal apron and gates
n("APN_W", 397, 697); n("APN_E", 414, 692);
n("G1", 409.7, 666, "gate"); n("G2", 389.2, 666.6, "gate"); n("G3", 415.4, 672, "gate");
n("G4", 385.4, 673.7, "gate");
n("G5", 409.2, 688, "gate"); n("G6", 398.7, 687.5, "gate");
// east (general aviation) ramp
// flight school parking beside C2 (location supplied by the user; exact ramp spot is an estimate)
n("FS", 492, 694, "gate");
n("E_N", 487, 667); n("E_C2", 486, 694); n("E_D", 484, 741); n("E_C1", 475, 783); n("E_S", 473, 808);

export type EdgeKind = "apron" | "taxiway" | "crossing";
export interface EdgeDef { a: NodeId; b: NodeId; name: string; kind: EdgeKind; runway?: string }

export const EDGES: EdgeDef[] = [];
function chain(name: string, kind: EdgeKind, ...ids: NodeId[]) {
  for (let i = 1; i < ids.length; i++) EDGES.push({ a: ids[i - 1], b: ids[i], name, kind });
}
function crossing(name: string, a: NodeId, b: NodeId) {
  EDGES.push({ a, b, name, kind: "crossing", runway: "18/36" });
}

chain("A", "taxiway", "R14", "A_END", "HS1", "HOLD14", "A4J", "A_SPUR", "A_N2", "A_APN", "A3J",
  "A_DJ", "A_ARP", "A_CJ", "A_E1", "A_E2", "A1J", "A_S", "HOLD32", "R32");
chain("A4", "taxiway", "A4J", "RW_A4");
chain("A3", "taxiway", "A3J", "RW_A3");
chain("A1", "taxiway", "A1J", "RW_A1");
chain("C", "taxiway", "RW_C", "A_CJ", "C1J", "C_D", "C2J", "C_TOP", "HOLD18", "C_NE");
chain("C", "taxiway", "HOLD18", "R18");
chain("C1", "taxiway", "C1J", "C1_W"); crossing("C1", "C1_W", "C1_E"); chain("C1", "taxiway", "C1_E", "E_C1");
chain("C2", "taxiway", "C2J", "C2_W"); crossing("C2", "C2_W", "C2_E"); chain("C2", "taxiway", "C2_E", "E_C2");
chain("D", "taxiway", "A_DJ", "D_W", "D_M", "C_D", "D_H1"); crossing("D", "D_H1", "D_H2"); chain("D", "taxiway", "D_H2", "E_D");
// aprons (no taxiway name needed to use them)
chain("apron", "apron", "APN_W", "A_N2");
chain("apron", "apron", "APN_W", "A_APN");
chain("apron", "apron", "APN_W", "APN_E");
chain("apron", "apron", "APN_W", "D_W");
chain("apron", "apron", "APN_W", "G2"); chain("apron", "apron", "APN_W", "G4");
chain("apron", "apron", "APN_W", "G6");
chain("apron", "apron", "APN_E", "G5");
chain("apron", "apron", "APN_E", "G3"); chain("apron", "apron", "APN_E", "G1");
chain("apron", "apron", "C_NE", "E_N", "E_C2", "E_D", "E_C1", "E_S", "A_E1");

chain("apron", "apron", "FS", "E_C2");

// Paved areas and buildings, for drawing only.
const poly = (pts: [number, number][]) => pts.map(([x, y]) => fromChart(x, y));
export const APRONS: XY[][] = [
  // terminal apron
  poly([[380, 660], [425, 664], [425, 696], [411, 699], [421, 717], [431, 723], [420, 734], [410, 741],
    [392, 730], [382, 722], [377, 705], [368, 689]]),
  // north ramp at the RWY 14 end
  poly([[285, 561], [325, 566], [323, 593], [319, 615], [310, 620], [304, 615], [295, 607], [281, 613],
    [283, 608], [295, 590], [285, 576]]),
  // east ramp
  poly([[484, 635], [502, 637], [492, 730], [490, 792], [492, 806], [476, 806], [468, 796], [472, 760], [480, 690]]),
];
export const BUILDINGS: XY[][] = [
  poly([[389, 651], [413, 656], [412, 662], [402, 660], [399, 675], [403, 678], [400, 680], [395, 676], [398, 659], [388, 657]]), // terminal
  poly([[287, 553], [321, 558], [320, 564], [286, 559]]),
  poly([[497, 684], [501, 685], [498, 706], [494, 705]]), // flight school
];
export const FLIGHT_SCHOOL_LABEL = fromChart(500, 694);
export const TOWER = fromChart(427.5, 662);
export const HOT_SPOT_1 = { pos: fromChart(309, 606), radiusM: 9 * M_PER_PX };

export const TAXIWAY_LABELS: { text: string; pos: XY }[] = (
  [["A", 352, 678], ["A", 424, 772], ["A", 505, 852], ["A", 545, 896], ["A4", 318, 652], ["A3", 385, 726],
   ["A1", 505, 877], ["C", 440, 806], ["C", 462, 668], ["C1", 462, 773], ["C2", 474, 686], ["D", 438, 729]] as const
).map(([text, x, y]) => ({ text, pos: fromChart(x, y) }));

export const GATE_LABELS: Record<NodeId, string> = {
  G1: "1", G2: "2", G3: "3", G4: "4", G5: "5", G6: "6",
};

export const NOTES = [
  "Twy C between C2 and the approach end of RWY 18 is not visible from the tower.",
  "RWY 18/36 is not available to Part 121/380 scheduled passenger operations.",
];

// Order-independent edge key.
export function edgeKey(a: NodeId, b: NodeId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function findEdge(a: NodeId, b: NodeId): EdgeDef | undefined {
  return EDGES.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
}

// From the RWY 14 hold on Twy A, through the north end, onto the runway.
export const RWY14_ENTRY: NodeId[] = ["HS1", "A_END", "R14"];

export const HOLD_FOR_RUNWAY: Record<string, NodeId> = { "14": "HOLD14", "32": "HOLD32", "18": "HOLD18" };

const LETTERS: Record<string, string> = { A: "Alpha", B: "Bravo", C: "Charlie", D: "Delta" };
const DIGITS: Record<string, string> = { "1": "one", "2": "two", "3": "three", "4": "four" };
export function spokenTaxiway(name: string): string {
  const letter = LETTERS[name[0]] ?? name[0];
  return name.length > 1 ? `${letter} ${DIGITS[name[1]] ?? name[1]}` : letter;
}
export function spokenRunway(rw: string): string {
  return ({ "14": "one four", "32": "three two", "18": "one eight", "36": "three six" } as Record<string, string>)[rw] ?? rw;
}

// Shortest route that uses the named taxiways in the order given. Apron edges are free to use;
// any other taxiway is off limits. Returns the node list from `from` to `to`, or null.
export function findRoute(from: NodeId, to: NodeId, via: string[]): NodeId[] | null {
  interface State { node: NodeId; i: number; dist: number; path: NodeId[] }
  const best = new Map<string, number>();
  const open: State[] = [{ node: from, i: -1, dist: 0, path: [from] }];
  while (open.length) {
    open.sort((a, b) => a.dist - b.dist);
    const cur = open.shift()!;
    if (cur.node === to && cur.i === via.length - 1) return cur.path;
    for (const e of EDGES) {
      const next = e.a === cur.node ? e.b : e.b === cur.node ? e.a : null;
      if (!next) continue;
      // a gate is a parking place, never a through route (a parked aircraft would be driven over)
      if (NODES[next].kind === "gate" && next !== to) continue;
      let i = cur.i;
      if (e.kind !== "apron") {
        if (via[i + 1] === e.name) i += 1;
        else if (via[i] !== e.name) continue;
      }
      const a = NODES[cur.node].pos;
      const b = NODES[next].pos;
      const dist = cur.dist + Math.hypot(b.x - a.x, b.y - a.y);
      const key = `${next}:${i}`;
      if (dist >= (best.get(key) ?? Infinity)) continue;
      best.set(key, dist);
      open.push({ node: next, i, dist, path: [...cur.path, next] });
    }
  }
  return null;
}
