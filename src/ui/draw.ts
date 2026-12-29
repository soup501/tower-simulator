// Canvas renderers for the airport surface and the regional airspace.
import type { World, Aircraft } from "../sim/world";
import {
  NODES, EDGES, APRONS, BUILDINGS, TOWER, HOT_SPOT_1, TAXIWAY_LABELS, GATE_LABELS,
  RUNWAY_14_32, RUNWAY_18_36, RUNWAY_DIR, RUNWAY_NORMAL, FLIGHT_SCHOOL_LABEL, fromChart, uvToXY, type XY,
} from "../airport/kmfe";
import { FIXES, APPROACH_GATE_U, THRESHOLD_U } from "../airport/procedures";
import { perfFor } from "../sim/perf";
import { KT, trueToMag, magToTrue } from "../sim/flight";
import { C, FLIGHT_COLOR, tint } from "./theme";
import { isAirborne, SAMPLE_TRANSIT } from "./traffic";
import { runwayOccupants } from "../sim/safety";
import { dangers } from "../sim/radar";

// Danger radar warnings (red, not a palette colour, so they stand out from the traffic).
const DANGER = "#b3261e";

export type MapKind = "ground" | "air";
export interface Hit { id: string; x: number; y: number }
// One remembered position for the trail: runway-frame meters and feet MSL.
export interface TrailPoint { x: number; y: number; altFt: number }
// What the regional map shows beyond the world: the range in NM and each aircraft's trail (oldest first).
export interface MapView { rangeNM: number; trails: Record<string, TrailPoint[]>; zoom?: number }  // zoom 1 fits the view; more shows detail

const NM = 1852;
const ARP = fromChart(424, 767); // charted airport reference point
const LOW_FT = 2000;             // surface map: airborne aircraft below this are drawn with an altitude tag
const HALF_LEN = RUNWAY_14_32.lengthM / 2;
const VERTICAL_DEADBAND_FT = 150;

export type Box = { x: number; y: number; w: number; h: number };
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Moves a box down in steps until it clears every taken box (at most `tries` steps). If none is clear,
// the last position is returned, so a crowded map still draws every tag.
export function nudgeClear(box: Box, taken: Box[], step = 30, tries = 4): Box {
  let b = box;
  for (let i = 0; i < tries && taken.some((t) => overlaps(t, b)); i++) b = { ...b, y: b.y + step };
  return b;
}

// The first candidate that clears every taken box, or the first candidate if none does.
export function freeSpot(candidates: Box[], taken: Box[]): Box {
  return candidates.find((c) => !taken.some((t) => overlaps(t, c))) ?? candidates[0];
}

// The box a centred canvas label occupies. Monospace glyphs are about 0.62 em wide.
export function textBox(s: string, size: number, p: XY, dx = 0, dy = 0): Box {
  const w = s.length * size * 0.62;
  return { x: p.x + dx - w / 2, y: p.y + dy - size / 2, w, h: size };
}
// Where an aircraft tag goes: the side away from the edge, then a few vertical offsets, so it clears every
// taken box (reserved labels and tags already placed). If none is clear, it is nudged down from its first spot.
export function placeTag(x: number, y: number, canvasW: number, width: number, height: number, taken: Box[]): Box {
  const right = x + 11;
  const left = x - width - 11;
  const sides = x + width + 16 >= canvasW ? [left, right] : [right, left];
  const candidates: Box[] = sides.flatMap((lx) => [0, 30, 60, 90, -30, -60].map((dy) => ({ x: lx, y: y - 18 + dy, w: width, h: height })));
  const free = candidates.find((c) => !taken.some((t) => overlaps(t, c)));
  return free ?? nudgeClear({ x: sides[0], y: y - 18, w: width, h: height }, taken);
}

const feet = (ft: number) => Math.round(ft).toLocaleString("en-US");
const threeDigits = (deg: number) => String(Math.round(deg) % 360).padStart(3, "0");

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

// A label box with one or more lines. Each line is [text, color]. A label that would cover one already
// placed is moved down, so the lower aircraft of two close tags is the one offset.
function tag(g: CanvasRenderingContext2D, x: number, y: number, w: number, lines: [string, string][], taken: Box[], alpha = 1) {
  g.font = "650 10px ui-monospace, Menlo, monospace";
  const width = Math.max(...lines.map(([t]) => g.measureText(t).width)) + 10;
  const height = 16 + 11 * (lines.length - 1);
  const { x: lx, y: ly } = placeTag(x, y, w, width, height, taken);
  taken.push({ x: lx, y: ly, w: width, h: height });
  g.globalAlpha = alpha;
  g.beginPath();
  g.roundRect(lx, ly, width, height, 4);
  g.fillStyle = C.panel;
  g.fill();
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  lines.forEach(([text, color], i) => {
    g.fillStyle = color;
    g.fillText(text, lx + 5, ly + 11.5 + 11 * i);
  });
  g.globalAlpha = 1;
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

export function drawMap(kind: MapKind, c: HTMLCanvasElement, world: World, selected: string, view: MapView): Hit[] {
  return kind === "ground" ? drawSurface(c, world, selected, view.zoom ?? 1) : drawAirspace(c, world, selected, view);
}

// Vertical movement over the trail window, from the altitude change since the oldest kept position.
function verticalOf(a: Aircraft, trail: TrailPoint[] | undefined): "up" | "down" | "level" {
  if (!trail?.length) return "level";
  const d = a.altFt - trail[0].altFt;
  return d > VERTICAL_DEADBAND_FT ? "up" : d < -VERTICAL_DEADBAND_FT ? "down" : "level";
}

const ARROW = { up: "↑", down: "↓", level: "–" } as const;

function drawSurface(c: HTMLCanvasElement, world: World, selected: string, zoom: number): Hit[] {
  const s = setup(c);
  if (!s) return [];
  const { g, w, h } = s;
  const min = fromChart(262, 975);
  const max = fromChart(565, 530);
  const k = Math.min(w / (max.x - min.x), h / (max.y - min.y)) * zoom;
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
  const taken: Box[] = [];
  for (const a of Object.values(world.aircraft)) {
    if (a.phase === "removed" || a.phase === "gone") continue;
    const x = toX(a.pos.x);
    const y = toY(a.pos.y);
    const color = FLIGHT_COLOR[a.id] ?? C.ink;
    if (isAirborne(a)) {
      // Low flying aircraft share the surface map: lighter, with an altitude tag, and they can be selected.
      if (a.altFt >= LOW_FT || x < 0 || y < 0 || x > w || y > h) continue;
      g.globalAlpha = 0.5;
      plane(g, x, y, a.headingDeg, color, a.id === selected);
      g.globalAlpha = 1;
      tag(g, x, y, w, [[a.id, color], [`${feet(a.altFt)} ft`, C.sub]], taken, 0.7);
      hits.push({ id: a.id, x, y });
      continue;
    }
    plane(g, x, y, a.headingDeg, color, a.id === selected);
    tag(g, x, y, w, [[a.id, color]], taken);
    hits.push({ id: a.id, x, y });
  }
  return hits;
}

function drawAirspace(c: HTMLCanvasElement, world: World, selected: string, view: MapView): Hit[] {
  const s = setup(c);
  if (!s) return [];
  const { g, w, h } = s;
  // The view spans the range each way, with a NM of margin.
  const k = (Math.min(w, h) / ((2 * view.rangeNM + 1) * NM)) * (view.zoom ?? 1);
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
  if (view.rangeNM >= 15) circle(14.1, C.ridge, [2, 5]);
  circle(4.1, C.teal, [5, 3], C.water);

  // Magnetic compass rose on the outermost ring shown: a tick every 10 degrees, a label every 30, so headings can be read off the map.
  const roseNM = view.rangeNM >= 15 ? 14.1 : 4.1;
  for (let mag = 0; mag < 360; mag += 10) {
    const rad = (magToTrue(mag) * Math.PI) / 180;
    const at = (nm: number): XY => ({ x: ARP.x + Math.sin(rad) * nm * NM, y: ARP.y + Math.cos(rad) * nm * NM });
    const major = mag % 30 === 0;
    t.line([at(roseNM - (major ? 0.6 : 0.3)), at(roseNM + (major ? 0.6 : 0.3))], C.sub, 1);
    if (major) t.text(threeDigits(mag === 0 ? 360 : mag), at(roseNM + 1.1), C.sub, 9);
  }

  // extended centerlines: ILS 14 arrives from the NW (drawn to 18 NM), ILS 32 from the SE
  const along = (from: XY, nm: number): XY => ({ x: from.x + RUNWAY_DIR.x * nm * NM, y: from.y + RUNWAY_DIR.y * nm * NM });
  t.line([along(RUNWAY_14_32.thr14, -18), RUNWAY_14_32.thr14], C.ridge, 1.4, [6, 4]);
  t.line([RUNWAY_14_32.thr32, along(RUNWAY_14_32.thr32, 12)], C.ridge, 1.4, [2, 4]);
  t.line([RUNWAY_14_32.thr14, RUNWAY_14_32.thr32], C.runway, 3);
  t.line([RUNWAY_18_36.thr18, RUNWAY_18_36.thr36], C.runway, 1.5);

  // Screen boxes of the labels and the field symbol that aircraft tags must not cover.
  const reserved: Box[] = [];
  const arpPx = { x: toX(ARP.x), y: toY(ARP.y) };
  reserved.push(textBox("KMFE", 11, arpPx, 24, 8));
  reserved.push({ x: arpPx.x - 7, y: arpPx.y - 7, w: 14, h: 14 });

  // approach fixes as triangles, and the approach gate as a tick across the centerline
  // the fix labels are drawn after the aircraft (below), so an aircraft symbol never hides them
  const fixLabels: { id: string; p: XY }[] = [];
  for (const f of Object.values(FIXES)) {
    const p = uvToXY(f.u, f.v);
    const px = toX(p.x);
    const py = toY(p.y);
    g.beginPath();
    g.moveTo(px, py - 6);
    g.lineTo(px - 5, py + 4);
    g.lineTo(px + 5, py + 4);
    g.closePath();
    g.fillStyle = C.teal;
    g.fill();
    fixLabels.push({ id: f.id, p });
    reserved.push(textBox(f.id, 9, { x: px, y: py }, 12, -4));
  }
  const gate = uvToXY(APPROACH_GATE_U, 0);
  t.line([
    { x: gate.x + RUNWAY_NORMAL.x * 0.5 * NM, y: gate.y + RUNWAY_NORMAL.y * 0.5 * NM },
    { x: gate.x - RUNWAY_NORMAL.x * 0.5 * NM, y: gate.y - RUNWAY_NORMAL.y * 0.5 * NM },
  ], C.teal, 2.5);
  // the GATE label takes the first offset that does not cover a fix label or the field label
  const gatePx = { x: toX(gate.x), y: toY(gate.y) };
  const [gdx, gdy] = [[0, 12], [0, -14], [0, 26], [-24, 0], [24, 0]]
    .find(([dx, dy]) => !reserved.some((r) => overlaps(r, textBox("GATE", 8, gatePx, dx, dy)))) ?? [0, 12];
  t.text("GATE", gate, C.teal, 8, gdx, gdy);
  reserved.push(textBox("GATE", 8, gatePx, gdx, gdy));

  // the traffic pattern: left circuit on runway 14, from the upwind end to the base turn
  const perf = perfFor("C172");
  const baseU = THRESHOLD_U - perf.baseAftM;
  const W = perf.patternWidthM;
  t.line([
    { x: -HALF_LEN, y: 0 }, { x: HALF_LEN, y: 0 }, { x: HALF_LEN, y: W }, { x: baseU, y: W }, { x: baseU, y: 0 }, { x: THRESHOLD_U, y: 0 },
  ].map((p) => uvToXY(p.x, p.y)), C.teal, 1.2, [3, 3]);
  if (view.rangeNM <= 5) t.text("LEFT TRAFFIC", uvToXY(HALF_LEN * 0.4, W), C.teal, 9, 0, -10);

  t.text("KMFE", ARP, C.ink, 11, 24, 8);
  if (w > 300) {
    const ils32 = along(RUNWAY_14_32.thr32, 9);
    reserved.push(textBox("ILS 32", 10, { x: toX(ils32.x), y: toY(ils32.y) }, 26, -4));
    const classD = { x: toX(ARP.x), y: toY(ARP.y - 4.9 * NM) };
    reserved.push(textBox("CLASS D SFC–2,600 MSL", 9, classD));
    t.text("ILS 14", along(RUNWAY_14_32.thr14, -9), C.teal, 10, 24, -6);
    t.text("ILS 32", along(RUNWAY_14_32.thr32, 9), C.teal, 10, 26, -4);

    t.text("CLASS D SFC–2,600 MSL", { x: ARP.x, y: ARP.y - 4.9 * NM }, C.teal, 9);
    if (view.rangeNM >= 15) t.text("10 NM VIEWING BUFFER", { x: ARP.x, y: ARP.y - 13.3 * NM }, C.sub, 9);
    if (view.rangeNM >= 15) t.text("WESLACO →", { x: ARP.x + 11 * NM, y: ARP.y - 2 * NM }, C.city, 9);
  }
  furniture(g, w, h, 5 * NM * k, "5 NM");

  type AirItem = { id: string; pos: XY; headingDeg: number; speedMs?: number; altFt: number; color: string; sub?: string; aircraft?: Aircraft };
  const items: AirItem[] = [
    ...Object.values(world.aircraft).filter((a: Aircraft) => isAirborne(a)).map((a): AirItem => ({
      id: a.id, pos: a.pos, headingDeg: a.headingDeg, speedMs: a.speedMs, altFt: a.altFt, color: FLIGHT_COLOR[a.id] ?? C.ink, aircraft: a,
    })),
    { id: SAMPLE_TRANSIT.id, pos: SAMPLE_TRANSIT.pos, headingDeg: SAMPLE_TRANSIT.headingDeg, altFt: SAMPLE_TRANSIT.altFt, color: FLIGHT_COLOR[SAMPLE_TRANSIT.id] ?? C.ink, sub: "2,100 · SAMPLE" },
  ];

  // trails first, under the aircraft: the earlier positions, lighter as they age
  for (const it of items) {
    (view.trails[it.id] ?? []).forEach((p, i, all) => {
      g.beginPath();
      g.arc(toX(p.x), toY(p.y), 2, 0, Math.PI * 2);
      g.fillStyle = tint(it.color, 0.25 + (0.5 * (i + 1)) / all.length);
      g.fill();
    });
  }

  const hits: Hit[] = [];
  for (const it of items) {
    const x = toX(it.pos.x);
    const y = toY(it.pos.y);
    const rad = (it.headingDeg * Math.PI) / 180;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(rad) * 24, y - Math.cos(rad) * 24);
    g.strokeStyle = it.color;
    g.setLineDash([3, 2]);
    g.stroke();
    g.setLineDash([]);
    if (it.id === selected && it.speedMs) {
      // one minute ahead along the track: the line to judge an intercept by
      const d = it.speedMs * 60;
      const ahead = { x: it.pos.x + Math.sin(rad) * d, y: it.pos.y + Math.cos(rad) * d };
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(toX(ahead.x), toY(ahead.y));
      g.strokeStyle = C.teal;
      g.lineWidth = 1.2;
      g.setLineDash([6, 4]);
      g.stroke();
      g.setLineDash([]);
    }
    plane(g, x, y, it.headingDeg, it.color, it.id === selected);
    hits.push({ id: it.id, x, y });
  }

  // Danger radar: a red line between each pair in danger, labelled. Solid when too close, dashed on a collision course.
  for (const d of dangers(world.aircraft)) {
    const pa = world.aircraft[d.a];
    const pb = world.aircraft[d.b];
    const x1 = toX(pa.pos.x);
    const y1 = toY(pa.pos.y);
    const x2 = toX(pb.pos.x);
    const y2 = toY(pb.pos.y);
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.strokeStyle = DANGER;
    g.lineWidth = 3;
    g.setLineDash(d.kind === "too_close" ? [] : [7, 5]);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    const label = d.kind === "too_close" ? `TOO CLOSE ${d.nm.toFixed(1)} NM` : `COLLISION COURSE IN ${d.inSeconds} S`;
    g.font = "700 11px ui-monospace, Menlo, monospace";
    g.fillStyle = DANGER;
    g.fillText(label, (x1 + x2) / 2 + 8, (y1 + y2) / 2 - 6);
  }

  for (const { id, p } of fixLabels) t.text(id, p, C.teal, 9, 12, -4);

  // tags last, top to bottom, so the lower of two close labels is the one moved; they start clear of the reserved labels
  const taken: Box[] = [...reserved];
  for (const it of [...items].sort((p, q) => toY(p.pos.y) - toY(q.pos.y))) {
    const x = toX(it.pos.x);
    const y = toY(it.pos.y);
    const a = it.aircraft;
    if (!a) {
      tag(g, x, y, w, [[it.id, it.color], [it.sub ?? "", C.sub]], taken);
      continue;
    }
    const speedKt = a.speedMs ? String(Math.round(a.speedMs / KT)) : "";
    const lines: [string, string][] = [
      [it.id, it.color],
      [`${feet(a.altFt)} ${ARROW[verticalOf(a, view.trails[a.id])]} ${speedKt}`.trimEnd(), C.sub],
    ];
    // the current magnetic heading on every airborne tag, the way a controller reads it off the scope
    if (isAirborne(a)) lines.push([`HDG ${threeDigits(trueToMag(a.headingDeg))}`, C.sub]);
    if (it.id === selected) {
      const tgt = a.target ?? {};
      const hdg = tgt.headingDeg ?? a.flight?.assigned?.headingDeg;
      const alt = tgt.altFt ?? a.flight?.assigned?.altFt;
      if (hdg !== undefined || alt !== undefined) {
        const parts = [hdg !== undefined ? `HDG ${threeDigits(hdg)}` : "", alt !== undefined ? `ALT ${feet(alt)}` : ""].filter(Boolean);
        lines.push([parts.join(" · "), C.teal]);
      }
    }
    tag(g, x, y, w, lines, taken);
  }
  return hits;
}
