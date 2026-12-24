// Deterministic engine: ground operations and the runway 14 arrival demo.
// Geometry comes from airport/kmfe.ts. Internal units are meters and seconds; the UI shows knots and feet.
import { NODES, findEdge, edgeKey, uvToXY, RUNWAY_14_32, RUNWAY_DIR, spokenTaxiway, spokenRunway, type NodeId } from "../airport/kmfe";

export type Phase =
  | "parked"            // at gate, no start clearance
  | "pushing"           // push and start approved
  | "ready_to_taxi"     // pilot called ready to taxi
  | "taxiing"           // moving along the cleared route
  | "crossing_hold"     // stopped before a runway crossing; needs explicit crossing clearance
  | "holding_short"     // stopped at a runway hold position; pilot about to call
  | "ready_for_departure" // pilot called holding short, ready for departure
  | "lined_up"          // line up and wait: on runway, no takeoff clearance
  | "rolling"           // takeoff roll
  | "airborne"          // departed
  | "final"             // arrival established on the runway 14 final approach course
  | "landing"           // landed, rolling out
  | "exiting"           // on the runway exit to taxiway A
  | "vacated";          // clear of runway 14

export interface Aircraft {
  id: string;
  callsign: string;
  spoken: string;
  type: string;
  phase: Phase;
  frequency: "ground" | "tower";
  node: NodeId;            // current surface node
  path: NodeId[];          // remaining nodes on the cleared route (node list, next node first)
  pos: { x: number; y: number };
  u: number;               // runway frame: along RWY 14 heading, meters from runway midpoint
  v: number;               // runway frame: across, meters (+ NE)
  headingDeg: number;      // true heading
  speedMs: number;
  altFt: number;           // MSL feet
  nextCallTick?: number;   // tick for a scripted pilot call
  authorizedCrossings: string[]; // edge keys the controller has cleared for crossing
  landingCleared: boolean;
  routeNames: string[];    // taxiway names on the cleared route
}

export interface Radio {
  channel: "ground" | "tower" | "approach";
  from: string;
  text: string;
  aircraftId?: string;
}

export interface RadioEntry extends Radio {
  id: number;
  tick: number;
}

export interface World {
  tick: number;
  aircraft: Record<string, Aircraft>;
  radio: RadioEntry[];
  nextRadioId: number;
}

export const TICK_SECONDS = 0.1;
const KT = 0.514444;
const GROUND_MS = 10 * KT;
const EXIT_MS = 10 * KT;
const APPROACH_MS = 130 * KT;
// takeoff and initial climb by type; simplified tuning values, not certified performance
const JET = { accel: 0.4, maxMs: 70, rollM: 1500, climbFtPerTick: 4 };
const LIGHT = { accel: 0.15, maxMs: 33, rollM: 350, climbFtPerTick: 1.2 };
const perf = (type: string) => (type === "C172" ? LIGHT : JET);
const READY_TO_TAXI_DELAY = 30;   // ticks after push approval
const HOLD_CALL_DELAY = 20;       // ticks after reaching a runway hold
export const THRESHOLD_U = -RUNWAY_14_32.lengthM / 2; // RWY 14 end (NW) in the runway frame
const SHORT_FINAL_U = THRESHOLD_U - 315; // arrival waits here without a landing clearance
// default arrival exit: Twy A3
const EXIT_U = NODES.RW_A3.pos.x * RUNWAY_DIR.x + NODES.RW_A3.pos.y * RUNWAY_DIR.y;

export type Scenario = "shift" | "departure" | "arrival" | "ga";

export function createWorld(scenario: Scenario = "departure"): World {
  if (scenario === "shift") {
    // all simulated traffic on one desk
    const parts = (["departure", "ga", "arrival"] as const).map((s) => createWorld(s));
    const radio = parts.flatMap((p) => p.radio).map((r, i) => ({ ...r, id: i + 1 }));
    return { tick: 0, aircraft: Object.assign({}, ...parts.map((p) => p.aircraft)), radio, nextRadioId: radio.length + 1 };
  }
  const w: World = { tick: 0, aircraft: {}, radio: [], nextRadioId: 1 };
  const base = {
    frequency: "ground" as const,
    node: "G3A",
    path: [] as NodeId[],
    pos: NODES.G3A.pos,
    u: 0,
    v: 0,
    headingDeg: 0,
    speedMs: 0,
    altFt: 107,
    authorizedCrossings: [] as string[],
    landingCleared: false,
    routeNames: [] as string[],
  };
  if (scenario === "departure") {
    w.aircraft.UAL1234 = {
      ...base,
      id: "UAL1234",
      callsign: "UAL1234",
      spoken: "United twelve thirty-four",
      type: "B737",
      phase: "parked",
    };
    w.radio.push({
      id: 1,
      tick: 0,
      channel: "ground",
      from: "UAL1234",
      text: "McAllen Ground, United twelve thirty-four, gate three alpha, request push and start.",
      aircraftId: "UAL1234",
    });
    w.nextRadioId = 2;
  } else if (scenario === "ga") {
    // General aviation on the east ramp: must cross RWY 18/36 to reach most of the field.
    w.aircraft.N123AB = {
      ...base,
      id: "N123AB",
      callsign: "N123AB",
      spoken: "Skyhawk one two three alpha bravo",
      type: "C172",
      phase: "ready_to_taxi",
      node: "FS",
      pos: NODES.FS.pos,
      headingDeg: 270,
    };
    w.radio.push({
      id: 1,
      tick: 0,
      channel: "ground",
      from: "N123AB",
      text: "McAllen Ground, Skyhawk one two three alpha bravo, at the flight school by Charlie two, ready to taxi, VFR departure.",
      aircraftId: "N123AB",
    });
    w.nextRadioId = 2;
  } else {
    // Arrival demo: established on the runway 14 final, 2,000 m from the threshold.
    const u0 = THRESHOLD_U - 2000;
    const xy = uvToXY(u0, 0);
    w.aircraft.AAL2448 = {
      ...base,
      id: "AAL2448",
      callsign: "AAL2448",
      spoken: "American twenty-four forty-eight",
      type: "E175",
      phase: "final",
      frequency: "tower",
      node: "",
      pos: xy,
      u: u0,
      v: 0,
      headingDeg: headingOf(RUNWAY_DIR),
      speedMs: APPROACH_MS,
      altFt: altitudeOnGlide(u0),
    };
    w.radio.push({
      id: 1,
      tick: 0,
      channel: "tower",
      from: "AAL2448",
      text: "McAllen Tower, American twenty-four forty-eight, established on the runway one four final, two miles out, full stop.",
      aircraftId: "AAL2448",
    });
    w.nextRadioId = 2;
  }
  return w;
}

function headingOf(dir: { x: number; y: number }): number {
  const deg = (Math.atan2(dir.x, dir.y) * 180) / Math.PI;
  return (deg + 360) % 360;
}

function altitudeOnGlide(u: number): number {
  const distM = Math.max(0, THRESHOLD_U - u);
  return 107 + Math.tan((3 * Math.PI) / 180) * distM / 0.3048;
}

export function logRadio(w: World, r: Radio): World {
  const rec: RadioEntry = { id: w.nextRadioId, tick: w.tick, ...r };
  return { ...w, radio: [...w.radio, rec], nextRadioId: w.nextRadioId + 1 };
}

// One fixed 100 ms tick. Pure: returns a new world.
export function step(w: World): World {
  let world: World = { ...w, tick: w.tick + 1 };
  const next: Record<string, Aircraft> = {};
  const emitted: Radio[] = [];
  for (const ac of Object.values(world.aircraft)) {
    next[ac.id] = advance(ac, world.tick, emitted);
  }
  world = { ...world, aircraft: next };
  for (const r of emitted) world = logRadio(world, r);
  return world;
}

function advance(ac: Aircraft, tick: number, out: Radio[]): Aircraft {
  switch (ac.phase) {
    case "pushing":
      return scheduleCall(ac, tick, READY_TO_TAXI_DELAY, "ready_to_taxi", out, (a) => ({
        channel: "ground",
        from: a.callsign,
        text: `McAllen Ground, ${a.spoken}, ready to taxi.`,
        aircraftId: a.id,
      }));
    case "taxiing":
      return taxi(ac, tick, out);
    case "holding_short":
      return scheduleCall(ac, tick, HOLD_CALL_DELAY, "ready_for_departure", out, (a) => ({
        channel: "tower",
        from: a.callsign,
        text: `McAllen Tower, ${a.spoken}, holding short runway ${holdRunway(a)}, ready for departure.`,
        aircraftId: a.id,
      }));
    case "lined_up":
      return ac.path.length ? enterRunway(ac) : ac;
    case "rolling":
      return ac.path.length ? enterRunway(ac) : roll(ac);
    case "airborne":
      return { ...ac, u: ac.u + ac.speedMs * TICK_SECONDS, altFt: Math.min(ac.altFt + perf(ac.type).climbFtPerTick, 3000), pos: uvToXY(ac.u + ac.speedMs * TICK_SECONDS, ac.v) };
    case "final":
      return arrivalFinal(ac);
    case "landing":
      return landingRoll(ac, out);
    case "exiting":
      return exitTaxi(ac, out);
    default:
      return ac;
  }
}

function holdRunway(ac: Aircraft): string {
  return ac.node === "HOLD32" ? "three two" : ac.node === "HOLD18" ? "one eight" : "one four";
}

// Fires a scripted call once when its delay expires, then moves to the next phase.
function scheduleCall(
  ac: Aircraft,
  tick: number,
  delay: number,
  nextPhase: Phase,
  out: Radio[],
  build: (a: Aircraft) => Radio,
): Aircraft {
  const due = ac.nextCallTick ?? tick + delay;
  if (tick >= due) {
    out.push(build(ac));
    return { ...ac, phase: nextPhase, nextCallTick: undefined, frequency: nextPhase === "ready_for_departure" ? "tower" : ac.frequency };
  }
  return ac.nextCallTick === undefined ? { ...ac, nextCallTick: due } : ac;
}

function taxi(ac: Aircraft, tick: number, out: Radio[]): Aircraft {
  if (ac.path.length === 0) {
    const atHold = NODES[ac.node]?.kind === "hold";
    return { ...ac, phase: atHold ? "holding_short" : "parked", speedMs: 0, nextCallTick: undefined };
  }
  const nextNode = ac.path[0];
  const edge = findEdge(ac.node, nextNode);
  // Runway crossing needs an explicit crossing clearance first.
  if (edge?.kind === "crossing" && !ac.authorizedCrossings.includes(edgeKey(edge.a, edge.b))) {
    out.push({
      channel: "ground",
      from: ac.callsign,
      text: `McAllen Ground, ${ac.spoken}, holding short runway ${spokenRunway(edge.runway!.split("/")[0])} at ${spokenTaxiway(edge.name)}.`,
      aircraftId: ac.id,
    });
    return { ...ac, phase: "crossing_hold", speedMs: 0 };
  }
  const target = NODES[nextNode].pos;
  const dx = target.x - ac.pos.x;
  const dy = target.y - ac.pos.y;
  const dist = Math.hypot(dx, dy);
  const stepM = GROUND_MS * TICK_SECONDS;
  const heading = (Math.atan2(dx, dy) * 180) / Math.PI;
  if (dist <= stepM) {
    return { ...ac, node: nextNode, path: ac.path.slice(1), pos: { ...target }, speedMs: GROUND_MS, headingDeg: (heading + 360) % 360 };
  }
  return {
    ...ac,
    pos: { x: ac.pos.x + (dx / dist) * stepM, y: ac.pos.y + (dy / dist) * stepM },
    speedMs: GROUND_MS,
    headingDeg: (heading + 360) % 360,
  };
}

// Taxi from the hold onto the runway 14 end after line up or takeoff clearance.
function enterRunway(ac: Aircraft): Aircraft {
  const target = NODES[ac.path[0]].pos;
  const dx = target.x - ac.pos.x;
  const dy = target.y - ac.pos.y;
  const dist = Math.hypot(dx, dy);
  const stepM = GROUND_MS * TICK_SECONDS;
  if (dist <= stepM) {
    const path = ac.path.slice(1);
    if (path.length) return { ...ac, path, pos: { ...target } };
    return { ...ac, path, u: THRESHOLD_U, v: 0, pos: uvToXY(THRESHOLD_U, 0), headingDeg: headingOf(RUNWAY_DIR), speedMs: 0 };
  }
  return {
    ...ac,
    pos: { x: ac.pos.x + (dx / dist) * stepM, y: ac.pos.y + (dy / dist) * stepM },
    headingDeg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360,
    speedMs: GROUND_MS,
  };
}

function roll(ac: Aircraft): Aircraft {
  const p = perf(ac.type);
  const speed = Math.min(p.maxMs, ac.speedMs + p.accel);
  const u = ac.u + speed * TICK_SECONDS;
  const rolled = u - THRESHOLD_U;
  if (rolled >= p.rollM) {
    return { ...ac, phase: "airborne", speedMs: speed, u, pos: uvToXY(u, 0), altFt: 107 };
  }
  return { ...ac, speedMs: speed, u, pos: uvToXY(u, 0) };
}

function arrivalFinal(ac: Aircraft): Aircraft {
  if (!ac.landingCleared) {
    // Hold on short final until landing clearance; no threshold crossing without it.
    if (ac.u >= SHORT_FINAL_U) return { ...ac, speedMs: 0, altFt: altitudeOnGlide(ac.u), pos: uvToXY(ac.u, 0) };
    const u = ac.u + APPROACH_MS * TICK_SECONDS;
    return { ...ac, u, speedMs: APPROACH_MS, altFt: altitudeOnGlide(u), pos: uvToXY(u, 0), headingDeg: headingOf(RUNWAY_DIR) };
  }
  const u = ac.u + APPROACH_MS * TICK_SECONDS;
  if (u >= THRESHOLD_U) {
    return { ...ac, phase: "landing", u: THRESHOLD_U, altFt: 107, pos: uvToXY(THRESHOLD_U, 0), speedMs: APPROACH_MS };
  }
  return { ...ac, u, speedMs: APPROACH_MS, altFt: altitudeOnGlide(u), pos: uvToXY(u, 0) };
}

function landingRoll(ac: Aircraft, out: Radio[]): Aircraft {
  const speed = Math.max(12, ac.speedMs - 0.25);
  const u = ac.u + speed * TICK_SECONDS;
  if (u >= EXIT_U) {
    out.push({ channel: "tower", from: ac.callsign, text: `McAllen Tower, ${ac.spoken}, exiting at Alpha three, runway one four.`, aircraftId: ac.id });
    return { ...ac, phase: "exiting", u: EXIT_U, speedMs: EXIT_MS, pos: uvToXY(EXIT_U, 0), path: ["A3J"], node: "RW_A3" };
  }
  return { ...ac, u, speedMs: speed, pos: uvToXY(u, 0) };
}

function exitTaxi(ac: Aircraft, out: Radio[]): Aircraft {
  if (ac.path.length === 0) {
    out.push({
      channel: "tower",
      from: ac.callsign,
      text: `McAllen Tower, ${ac.spoken}, clear of runway one four.`,
      aircraftId: ac.id,
    });
    return { ...ac, phase: "vacated", frequency: "ground", node: "A3J", speedMs: 0 };
  }
  const target = NODES[ac.path[0]].pos;
  const dx = target.x - ac.pos.x;
  const dy = target.y - ac.pos.y;
  const dist = Math.hypot(dx, dy);
  const stepM = EXIT_MS * TICK_SECONDS;
  if (dist <= stepM) return { ...ac, pos: { ...target }, node: ac.path[0], path: ac.path.slice(1) };
  return { ...ac, pos: { x: ac.pos.x + (dx / dist) * stepM, y: ac.pos.y + (dy / dist) * stepM }, headingDeg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360, speedMs: EXIT_MS };
}
