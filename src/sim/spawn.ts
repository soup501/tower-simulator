// Extra arrivals (plan 10.4) and gate occupancy. Spawning runs only for a world created with a seed, and every
// random draw goes through the seeded generator in world.rng, so the same seed repeats the same run.
import { NODES, uvToXY, xyToUV, type XY } from "../airport/kmfe";
import { FIXES, THRESHOLD_U } from "../airport/procedures";
import { KT, NM, norm360 } from "./flight";
import { AIRLINE_FLIGHTS } from "./flights";
import { nextRandom } from "./rng";
import { INACTIVE, isFlying } from "./safety";
import { SHIFTS } from "./shifts";
import type { Aircraft, RadioEntry, World } from "./world";

const TICKS_PER_MIN = 600;                 // 100 ms ticks
export const FIRST_SPAWN_TICK = 4 * TICKS_PER_MIN;
const GAP_MIN_TICKS = 3 * TICKS_PER_MIN;   // gap to the next arrival: 3 to 5 minutes
const GAP_SPAN_TICKS = 2 * TICKS_PER_MIN;
const RETRY_TICKS = 30 * 10;               // a blocked spawn is retried after 30 seconds
export const MAX_INBOUND = 3;
export const MAX_ACTIVE = 8;
export const MAX_ACTIVE_SHIFT = 14; // shift worlds also hold parked airliners and flight school Cessnas
export const GATE_COUNT = 6;
export const GONE_PARKED_TICKS = 2 * 60 * 10; // parked two minutes after arriving at a gate
const SPACING_M = 5 * NM;
const SPACING_FT = 1000;
const ENTRY_ALT_FT = 4000;
const ENTRY_SPEED_KT = 210;
const GATE_WORDS = ["one", "two", "three", "four", "five", "six"];

// Entry points in the runway frame (plan 9.5). The north entry is the plan's opening arrival; the west
// entry is its alternate. The northeast entry is for Houston flights. None lies south of the field.
export const ENTRY_POINTS = {
  north: { u: THRESHOLD_U - 16 * NM, v: 8 * NM },
  northeast: { u: THRESHOLD_U - 6 * NM, v: 14 * NM },
  west: { u: THRESHOLD_U - 14 * NM, v: -7 * NM },
} as const;
export type EntryName = keyof typeof ENTRY_POINTS;
const ENTRY_NAMES = Object.keys(ENTRY_POINTS) as EntryName[];
const SHIFT_ENTRY_NAMES: EntryName[] = ["north", "west"];

// Arrival templates, modelled on AAL2448 (E175) and UAL678 (737). Real MFE flight numbers.
const TEMPLATES = [
  { callsign: "AAL1522", spoken: "American fifteen twenty-two", type: "E175" },
  { callsign: "UAL678", spoken: "United six seventy-eight", type: "B737" },
];

export function entryXY(name: EntryName): XY {
  const e = ENTRY_POINTS[name];
  return uvToXY(e.u, e.v);
}

// True when a candidate at `pos` and `altFt` is at least 5 NM or 1,000 ft from every flying aircraft.
export function clearOfTraffic(pos: XY, altFt: number, aircraft: Aircraft[]): boolean {
  return aircraft.every(
    (o) => !isFlying(o) || Math.hypot(o.pos.x - pos.x, o.pos.y - pos.y) >= SPACING_M || Math.abs(o.altFt - altFt) >= SPACING_FT,
  );
}

// A gate is taken by a parked aircraft at its node, or by a taxiing aircraft whose last path node it is (plan 10.4).
export function gateOccupied(w: World, gate: number): boolean {
  const node = `G${gate}`;
  const p = NODES[node]?.pos;
  return Object.values(w.aircraft).some(
    (a) =>
      (a.phase === "parked" && a.node === node) ||
      (a.phase === "taxiing" && a.path.length > 0 && a.path[a.path.length - 1] === node) ||
      // an aircraft still on the gate (for example one just pushed back) holds it until it has moved off
      (p !== undefined && !INACTIVE.includes(a.phase) && a.altFt < 1000 && Math.hypot(a.pos.x - p.x, a.pos.y - p.y) < 30),
  );
}

export function gatesTaken(w: World): number {
  let n = 0;
  for (let g = 1; g <= GATE_COUNT; g++) if (gateOccupied(w, g)) n++;
  return n;
}

// The refusal the radio layer should give to "taxi to gate N", or null when the gate is free.
export function gateRefusal(w: World, gate: number): string | null {
  if (!Number.isInteger(gate) || gate < 1 || gate > GATE_COUNT) return null;
  return gateOccupied(w, gate) ? `Unable, gate ${GATE_WORDS[gate - 1]} is occupied.` : null;
}

// Parked two minutes after arriving at a gate: the aircraft becomes gone and the gate is free.
export function expireParked(w: World): World {
  let aircraft: Record<string, Aircraft> | undefined;
  for (const a of Object.values(w.aircraft)) {
    if (a.phase !== "parked" || a.parkedTick === undefined || w.tick - a.parkedTick < GONE_PARKED_TICKS) continue;
    if (w.shift && a.type !== "C172") continue; // in a shift the traffic director turns parked airliners around instead
    if (!aircraft) aircraft = { ...w.aircraft };
    aircraft[a.id] = { ...a, phase: "gone" };
  }
  return aircraft ? { ...w, aircraft } : w;
}

// Spawns at most one arrival when its time has come. Blocked spawns retry after 30 seconds.
export function spawnTraffic(w: World): World {
  if (w.nextSpawnTick === undefined || w.rng === undefined || w.tick < w.nextSpawnTick) return w;
  if (gatesTaken(w) >= GATE_COUNT) return { ...w, rng: nextRandom(w.rng).state, nextSpawnTick: w.tick + RETRY_TICKS };

  const active = Object.values(w.aircraft).filter((a) => !INACTIVE.includes(a.phase));
  const draw = nextRandom(w.rng);
  const retry: World = { ...w, rng: draw.state, nextSpawnTick: w.tick + RETRY_TICKS };
  // both callsigns in use by live flights: wait for one to leave
  const templates = w.shift ? AIRLINE_FLIGHTS : TEMPLATES;
  const template = templates.find((t) => !active.some((a) => a.callsign === t.callsign));
  if (!template) return retry;
  const inbound = active.filter((a) => a.phase === "inbound").length;
  if (inbound >= MAX_INBOUND || active.length >= (w.shift ? MAX_ACTIVE_SHIFT : MAX_ACTIVE)) return retry;

  // Shift arrivals use the north and west entries, which capture the localizer; the northeast one does not.
  const names = w.shift ? SHIFT_ENTRY_NAMES : ENTRY_NAMES;
  const entry = names[Math.floor(draw.value * names.length)];
  const pos = entryXY(entry);
  if (!clearOfTraffic(pos, ENTRY_ALT_FT, Object.values(w.aircraft))) return retry;

  const gap = nextRandom(draw.state);
  const id = template.callsign; // replaces the record of an earlier flight that has left
  const fix = uvToXY(FIXES.FATOR.u, FIXES.FATOR.v);
  const { u, v } = xyToUV(pos);
  const ac: Aircraft = {
    id,
    callsign: template.callsign,
    spoken: template.spoken,
    type: template.type,
    phase: "inbound",
    frequency: "approach",
    node: "",
    path: [],
    pos,
    u,
    v,
    headingDeg: norm360((Math.atan2(fix.x - pos.x, fix.y - pos.y) * 180) / Math.PI),
    speedMs: ENTRY_SPEED_KT * KT,
    altFt: ENTRY_ALT_FT,
    authorizedCrossings: [],
    landingCleared: false,
    routeNames: [],
    approachCleared: false,
    flight: { calls: [] },
  };
  const radio: RadioEntry = {
    id: w.nextRadioId,
    tick: w.tick,
    channel: "approach",
    from: ac.callsign,
    text: `Valley Approach, ${ac.spoken}, inbound from the ${entry}, four thousand, ready for vectors.`,
    aircraftId: id,
  };
  return {
    ...w,
    aircraft: { ...w.aircraft, [id]: ac },
    radio: [...w.radio, radio],
    nextRadioId: w.nextRadioId + 1,
    rng: gap.state,
    nextSpawnTick: w.tick + gapTicks(w, gap.value),
  };
}

// Ticks to the next airline arrival. In a shift world the gap comes from the shift, and inside a bank (a wave) it is
// shorter. Otherwise it is the plan's 3 to 5 minutes.
function gapTicks(w: World, draw: number): number {
  if (w.shift) {
    const profile = SHIFTS[w.shift];
    const inBank = profile.bank !== undefined && (w.tick / TICKS_PER_MIN) % profile.bank.everyMin < profile.bank.lengthMin;
    const [lo, hi] = inBank ? profile.bank!.gapMin : profile.arrivalGapMin;
    return Math.round((lo + draw * (hi - lo)) * TICKS_PER_MIN);
  }
  return GAP_MIN_TICKS + Math.floor(draw * (GAP_SPAN_TICKS + 1));
}
