// Canvas renderers for the airport surface and the regional airspace.
import type { World, Aircraft } from "../sim/world";
import {
  NODES, EDGES, APRONS, BUILDINGS, TOWER, HOT_SPOT_1, TAXIWAY_LABELS, GATE_LABELS,
  RUNWAY_14_32, RUNWAY_18_36, RUNWAY_DIR, FLIGHT_SCHOOL_LABEL, fromChart, type XY,
} from "../airport/kmfe";
import { C, FLIGHT_COLOR } from "./theme";
import { isAirborne, SAMPLE_TRANSIT } from "./traffic";
import { runwayOccupants } from "../sim/safety";

export type MapKind = "ground" | "air";
export interface Hit { id: string; x: number; y: number }

const NM = 1852;
const ARP = fromChart(424, 767); // charted airport reference point

function setup(c: HTMLCanvasElement) {
  const { width: w, height: h } = c.getBoundingClientRect();
  if (!w || !h) return null;
  const ratio = window.devicePixelRatio || 1;
  c.width = Math.round(w * ratio);
  c.height = Math.round(h * ratio);
  const g = c.getContext("2d");
  if (!g) return null;
  g.scale(ratio, ratio);
  return { g, w, h };
}

function tools(g: CanvasRenderingContext2D, toX: (x: number) => number, toY: (y: number) => number) {
  const path = (pts: XY[]) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(toX(p.x), toY(p.y)) : g.moveTo(toX(p.x), toY(p.y))));
  };
  return {
    fill(pts: XY[], color: string) {
      path(pts);
      g.closePath();
      g.fillStyle = color;
      g.fill();
    },
    line(pts: XY[], color: string, width: number, dash: number[] = []) {
      path(pts);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    },
    text(t: string, p: XY, color = C.ink, size = 10, dx = 0, dy = 0) {
      g.font = `650 ${size}px ui-monospace, Menlo, monospace`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 3;
      g.strokeStyle = "rgba(255,254,248,0.75)";
      g.strokeText(t, toX(p.x) + dx, toY(p.y) + dy);
      g.fillStyle = color;
      g.fillText(t, toX(p.x) + dx, toY(p.y) + dy);
    },
  };
}

function plane(g: CanvasRenderingContext2D, x: number, y: number, heading: number, color: string, selected: boolean) {
  if (selected) {
    g.beginPath();
    g.arc(x, y, 13, 0, Math.PI * 2);
    g.strokeStyle = color;
    g.lineWidth = 1.4;
    g.stroke();
  }
  g.save();
  g.translate(x, y);
  g.rotate((heading * Math.PI) / 180);
  g.beginPath();
  [[0, -9], [2, -2], [8, 2], [8, 4], [2, 3], [2, 6], [4, 8], [0, 7], [-4, 8], [-2, 6], [-2, 3], [-8, 4], [-8, 2], [-2, -2]]
    .forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.closePath();
  g.fillStyle = color;
  g.strokeStyle = C.panel;
  g.lineWidth = 1.2;
  g.fill();
  g.stroke();
  g.restore();
}

function tag(g: CanvasRenderingContext2D, x: number, y: number, w: number, color: string, title: string, sub?: string) {
  g.font = "650 10px ui-monospace, Menlo, monospace";
  const width = Math.max(g.measureText(title).width, sub ? g.measureText(sub).width : 0) + 10;
  const lx = x + width + 16 >= w ? x - width - 11 : x + 11;
  const ly = y - 18;
  g.beginPath();
  g.roundRect(lx, ly, width, sub ? 27 : 16, 4);
  g.fillStyle = C.panel;
  g.fill();
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = color;
  g.fillText(title, lx + 5, ly + 11.5);
  if (sub) {
    g.fillStyle = C.sub;
    g.fillText(sub, lx + 5, ly + 22.5);
  }
}

function furniture(g: CanvasRenderingContext2D, w: number, h: number, barPx: number, barLabel: string) {
  g.font = "650 10px ui-monospace, Menlo, monospace";
  g.fillStyle = C.sub;
  g.textBaseline = "alphabetic";
  g.textAlign = "right";
  g.fillText("N ↑", w - 8, 16);
  g.textAlign = "left";
  g.fillText(barLabel, 10, h - 16);
  g.strokeStyle = C.sub;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(10, h - 10);
  g.lineTo(10 + barPx, h - 10);
  g.stroke();
}

export function drawMap(kind: MapKind, c: HTMLCanvasElement, world: World, selected: string): Hit[] {
  return kind === "ground" ? drawSurface(c, world, selected) : drawAirspace(c, world, selected);
}

function drawSurface(c: HTMLCanvasElement, world: World, selected: string): Hit[] {
  const s = setup(c);
  if (!s) return [];
  const { g, w, h } = s;
  const min = fromChart(262, 975);
  const max = fromChart(565, 530);
  const k = Math.min(w / (max.x - min.x), h / (max.y - min.y));
  const toX = (x: number) => w / 2 + (x - (min.x + max.x) / 2) * k;
  const toY = (y: number) => h / 2 - (y - (min.y + max.y) / 2) * k;
  const t = tools(g, toX, toY);
  const detail = k * (max.x - min.x) > 260; // hide minor labels on small insets

  g.fillStyle = C.field;
  g.fillRect(0, 0, w, h);
  for (const a of APRONS) t.fill(a, C.apron);
  g.lineCap = "round";
  for (const e of EDGES) if (e.kind !== "apron") t.line([NODES[e.a].pos, NODES[e.b].pos], C.taxi, Math.max(2, 20 * k));
  g.lineCap = "butt";
  for (const r of [
    { a: RUNWAY_14_32.thr14, b: RUNWAY_14_32.thr32, width: RUNWAY_14_32.widthM },
    { a: RUNWAY_18_36.thr18, b: RUNWAY_18_36.thr36, width: RUNWAY_18_36.widthM },
  ]) {
    t.line([r.a, r.b], C.runway, Math.max(3, r.width * k));
    t.line([r.a, r.b], C.marks, 1, [4, 5]);
  }
  for (const b of BUILDINGS) t.fill(b, C.runway);
  if (runwayOccupants(world.aircraft).length) {
    t.line([RUNWAY_14_32.thr14, RUNWAY_14_32.thr32], "rgba(140,78,25,0.55)", Math.max(9, RUNWAY_14_32.widthM * k * 2));
  }

  for (const n of Object.values(NODES)) {
    if (n.kind !== "hold") continue;
    const e = EDGES.find((x) => (x.a === n.id || x.b === n.id) && x.kind === "taxiway");
    if (!e) continue;
    const o = NODES[e.a === n.id ? e.b : e.a].pos;
    const len = Math.hypot(o.x - n.pos.x, o.y - n.pos.y) || 1;
    const nx = (-(o.y - n.pos.y) / len) * 20;
    const ny = ((o.x - n.pos.x) / len) * 20;
    t.line([{ x: n.pos.x + nx, y: n.pos.y + ny }, { x: n.pos.x - nx, y: n.pos.y - ny }], C.warning, 2);
  }
  t.text("14", RUNWAY_14_32.thr14, C.ink, 13, -16, 0);
  t.text("32", RUNWAY_14_32.thr32, C.ink, 13, 10, 13);
  t.text("18", RUNWAY_18_36.thr18, C.ink, 11, 0, -16);
  t.text("36", RUNWAY_18_36.thr36, C.ink, 11, -4, 12);
  if (detail) {
    g.beginPath();
    g.arc(toX(HOT_SPOT_1.pos.x), toY(HOT_SPOT_1.pos.y), HOT_SPOT_1.radiusM * k, 0, Math.PI * 2);
    g.strokeStyle = C.warning;
    g.lineWidth = 1.2;
    g.stroke();
    t.text("HS1", HOT_SPOT_1.pos, C.warning, 9, 26, -6);
    for (const l of TAXIWAY_LABELS) t.text(l.text, l.pos, C.teal, 10);
    for (const [id, label] of Object.entries(GATE_LABELS)) t.text(label, NODES[id].pos, C.ink, 8);
    t.text("TWR", TOWER, C.ink, 9, 8, -12);
    t.text("TERMINAL", fromChart(401, 642), C.ink, 9);
    t.text("FLIGHT SCHOOL", FLIGHT_SCHOOL_LABEL, C.city, 9, 34, 18);
  }
  furniture(g, w, h, 500 * 0.3048 * k, "500 FT");

  const hits: Hit[] = [];
  for (const a of Object.values(world.aircraft)) {
    if (isAirborne(a) || a.phase === "removed") continue;
    const x = toX(a.pos.x);
    const y = toY(a.pos.y);
    const color = FLIGHT_COLOR[a.id] ?? C.ink;
    plane(g, x, y, a.headingDeg, color, a.id === selected);
    tag(g, x, y, w, color, a.id);
    hits.push({ id: a.id, x, y });
  }
  return hits;
}

function drawAirspace(c: HTMLCanvasElement, world: World, selected: string): Hit[] {
  const s = setup(c);
  if (!s) return [];
  const { g, w, h } = s;
  const k = Math.min(w, h) / (31 * NM); // the 14.1 NM buffer circle fits with a margin
  const toX = (x: number) => w / 2 + (x - ARP.x) * k;
  const toY = (y: number) => h / 2 - (y - ARP.y) * k;
  const t = tools(g, toX, toY);

  g.fillStyle = C.land;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = C.roads;
  g.lineWidth = 1;
  const grid = 5 * NM * k;
  for (let x = (w / 2) % grid; x < w; x += grid) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = (h / 2) % grid; y < h; y += grid) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }

  const circle = (r: number, color: string, dash: number[], fill?: string) => {
    g.beginPath();
    g.arc(toX(ARP.x), toY(ARP.y), r * NM * k, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.strokeStyle = color;
    g.lineWidth = 1.2;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
  };
  circle(14.1, C.ridge, [2, 5]);
  circle(4.1, C.teal, [5, 3], C.water);

  // extended centerlines: ILS 14 arrives from the NW, ILS 32 from the SE
  const along = (from: XY, nm: number): XY => ({ x: from.x + RUNWAY_DIR.x * nm * NM, y: from.y + RUNWAY_DIR.y * nm * NM });
  t.line([along(RUNWAY_14_32.thr14, -12), RUNWAY_14_32.thr14], C.ridge, 1.4, [6, 4]);
  t.line([RUNWAY_14_32.thr32, along(RUNWAY_14_32.thr32, 12)], C.ridge, 1.4, [2, 4]);
  t.line([RUNWAY_14_32.thr14, RUNWAY_14_32.thr32], C.runway, 3);
  t.line([RUNWAY_18_36.thr18, RUNWAY_18_36.thr36], C.runway, 1.5);
  t.text("KMFE", ARP, C.ink, 11, 24, 8);
  if (w > 300) {
    t.text("ILS 14", along(RUNWAY_14_32.thr14, -9), C.teal, 10, 24, -6);
    t.text("ILS 32", along(RUNWAY_14_32.thr32, 9), C.teal, 10, 26, -4);

    t.text("CLASS D SFC–2,600 MSL", { x: ARP.x, y: ARP.y - 4.9 * NM }, C.teal, 9);
    t.text("10 NM VIEWING BUFFER", { x: ARP.x, y: ARP.y - 13.3 * NM }, C.sub, 9);
    t.text("WESLACO →", { x: ARP.x + 11 * NM, y: ARP.y - 2 * NM }, C.city, 9);
  }
  furniture(g, w, h, 5 * NM * k, "5 NM");

  const hits: Hit[] = [];
  const air = [
    ...Object.values(world.aircraft).filter((a: Aircraft) => isAirborne(a)).map((a) => ({
      id: a.id, pos: a.pos, headingDeg: a.headingDeg, sub: `${Math.round(a.altFt).toLocaleString()} ${a.phase === "final" ? "↓" : a.phase === "go_around" ? "GA" : "↑"}`,
    })),
    { id: SAMPLE_TRANSIT.id, pos: SAMPLE_TRANSIT.pos, headingDeg: SAMPLE_TRANSIT.headingDeg, sub: "2,100 · SAMPLE" },
  ];
  for (const a of air) {
    const x = toX(a.pos.x);
    const y = toY(a.pos.y);
    const color = FLIGHT_COLOR[a.id] ?? C.ink;
    const rad = (a.headingDeg * Math.PI) / 180;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(rad) * 24, y - Math.cos(rad) * 24);
    g.strokeStyle = color;
    g.setLineDash([3, 2]);
    g.stroke();
    g.setLineDash([]);
    plane(g, x, y, a.headingDeg, color, a.id === selected);
    tag(g, x, y, w, color, a.id, a.sub);
    hits.push({ id: a.id, x, y });
  }
  return hits;
}
