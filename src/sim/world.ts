// Deterministic engine: ground operations, runway 14 arrivals and departures.
// Geometry comes from airport/kmfe.ts. Internal units are meters and seconds; the UI shows knots and feet.
import { NODES, EDGES, findEdge, edgeKey, uvToXY, xyToUV, RUNWAY_14_32, RUNWAY_DIR, spokenTaxiway, spokenRunway, type NodeId } from "../airport/kmfe";
import { addIncident, checkRunwayEvents, checkCollisions, checkSeparation, runwayOccupants, RECOVERY_TICKS } from "./safety";
import { expireParked, spawnTraffic, entryXY, FIRST_SPAWN_TICK } from "./spawn";
import { directorStep, openingShift } from "./director";
import { isShiftName, type ShiftName } from "./shifts";
import { KT, NM, glideFt, fly } from "./flight";
import { perfFor } from "./perf";
import { advancePattern, flyToEntry, wantsTouchAndGo, TOUCH_AND_GO_MS, TOUCH_AND_GO_ROLL, TOUCH_AND_GO_TICKS } from "./pattern";
import { advanceInbound, missiHandoff } from "./approach";
import { advanceTransit, type TransitState } from "./transit";
import { FIXES, type FixId } from "../airport/procedures";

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
  | "inbound"           // flying the approach toward the runway 14 threshold (approach.ts)
  | "transit"           // crossing the Class D without landing, or waiting outside for permission (transit.ts)
  | "pattern"           // flying the traffic pattern (not simulated yet)
  | "final"             // arrival established on the runway 14 final approach course
  | "landing"           // landed, rolling out
  | "exiting"           // on the runway exit to taxiway A
  | "vacated"           // clear of runway 14
  | "go_around"         // flying a left circuit back to the runway 14 final
  | "rejecting"         // takeoff cancelled, braking on the runway
  | "disabled"          // stopped after a collision
  | "removed"           // towed away after a collision
  | "gone";             // departure more than 20 NM out: kept for the record, hidden from the maps and safety checks

export interface Aircraft {
  id: string;
  callsign: string;
  spoken: string;
  type: string;
  phase: Phase;
  frequency: "ground" | "tower" | "approach"; // the position this pilot last spoke with; never used to refuse an instruction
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
  pattern?: PatternState;  // traffic pattern circuit, while flying one (phase pattern, or go_around on its upwind leg)
  landingType?: LandingType; // what the landing clearance permits; only meaningful with landingCleared
  wantsClosedTraffic?: boolean; // closed traffic approved for the takeoff: the departure joins the pattern at liftoff
  closedTrafficRequested?: "left" | "right"; // closed traffic asked for while taxiing, not yet approved (plan 8.3)
  rollFromU?: number;      // where a touch-and-go roll began, so it lifts off after a short roll
  rollTicks?: number;     // ticks spent rolling on the runway after touchdown; a touch-and-go relaunches at 8 s
  rejected?: boolean;      // leaving the runway after a cancelled takeoff
  held?: boolean;          // stopped on the taxiway by "hold position", until "continue taxiing"
  pendingRequest?: boolean; // the pilot has asked for pushback and the controller has not answered yet
  approachCleared?: boolean; // cleared for the ILS runway 14 approach (set on final, or on an inbound aircraft by air.ts)
  transit?: TransitState;  // crossing state; only used in phase transit
  flight?: InboundFlight;  // inbound approach state; only used in phase inbound, or on final after a localizer capture
  // Heading, altitude and speed given by the controller to an airborne aircraft (true heading, MSL feet, knots).
  // Unset values keep the climb-out behaviour.
  target?: { headingDeg?: number; turn?: "left" | "right"; altFt?: number; speedKt?: number };
  disabledTick?: number;
  parkedTick?: number;     // tick the aircraft parked at a gate after taxiing in; it becomes gone two minutes later
  turnAtTick?: number;     // shift worlds: tick the airliner at the gate asks for push and start (turnaround)
  goneTick?: number;       // tick the director first saw the flight gone; it is forgotten five minutes later
}

// Inbound approach state (plan 6.5). approachCleared stays a top-level field.
export interface InboundFlight {
  localizer?: "armed" | "captured";   // told to intercept, or cleared for the approach; captured once on the localizer
  established?: boolean;              // captured and within 15 m and 1 degree of the course
  directTo?: FixId;
  base?: "left" | "right";  // the base side the pilot was told to fly; kept after the base point so landing can be cleared from base
  baseTo?: { u: number; v: number };  // a base-leg point to fly to, set by "make left base" (plan 9.6); cleared on reaching it
  missed?: boolean;                   // flying the simplified missed approach (plan 9.7)
  assigned?: { headingDeg?: number; turn?: "left" | "right"; altFt?: number; speedKt?: number }; // true heading, MSL feet, knots
  calls: string[];                    // one-time pilot calls already made, e.g. "through_localizer"
  firstCallTick?: number;             // tick of the arrival's first call (plan 9.8)
  lastInstructionTick?: number;       // tick of the last instruction the sim saw (plan 9.8)
  repeated?: boolean;                 // the unanswered call was repeated once (plan 9.8)
  towerCallDue?: number;              // tick the MISSI call to the tower is due after "contact tower" (plan 9.4)
  instructionSig?: string;            // internal: snapshot of instruction state, to spot new instructions
}

export type LandingType = "land" | "touch_and_go" | "stop_and_go" | "low_approach" | "option";

export interface PatternState {
  side: "left" | "right";
  leg: "upwind" | "crosswind" | "downwind" | "base" | "final_turn";
  extend?: boolean;        // downwind extended 2 NM before the base turn
  holdBase?: boolean;      // with extend, no base turn at all until extend is cleared by "turn base" (plan 8.5)
  followId?: string;       // the traffic being followed; the base turn waits on it (plan 8.6)
  short?: boolean;         // short approach: base turn 900 m from the threshold
  remaining: number;       // touch-and-goes the pilot still wants
  circuit?: number;        // circuits flown so far; varies a light aircraft pilot's touch-and-go or full-stop choice
  reported: string[];      // calls made on this circuit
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

export type IncidentKind = "go_around_traffic" | "landing_occupied" | "takeoff_occupied" | "collision" | "loss_of_separation" | "mid_air" | "ground_conflict";

export interface Incident {
  id: number;
  tick: number;
  kind: IncidentKind;
  title: string;
  aircraftIds: string[];
  detail: string;
  radio: RadioEntry[];     // recent calls involving these aircraft
}

export interface World {
  tick: number;
  shift?: ShiftName;       // set in the three shift worlds: the traffic director runs
  nextDirectorTick?: number;
  aircraft: Record<string, Aircraft>;
  radio: RadioEntry[];
  nextRadioId: number;
  incidents: Incident[];
  seed?: number;           // seed the run was created with (plan 10.4)
  rng?: number;            // mulberry32 state, advanced by spawning only
  nextSpawnTick?: number;  // tick of the next spawn attempt; unset means no spawning
  groundConflicts?: string[]; // ground conflicts in progress, ids sorted and joined with "|"
  activePairs?: string[];  // aircraft pairs currently in loss of separation, "A|B" sorted (plan 11)
}

export const TICK_SECONDS = 0.1;
const GROUND_MS = 10 * KT;
const EXIT_MS = 10 * KT;
const GONE_M = 20 * NM;           // departures beyond this leave the picture
const JOIN_PATTERN_M = 6 * NM;   // an airborne aircraft with a pattern joins it inside this distance of the field
// takeoff and initial climb by type; simplified tuning values, not certified performance
const JET = { accel: 0.4, maxMs: 70, rollM: 1500 };
const LIGHT = { accel: 0.15, maxMs: 33, rollM: 350 };
const perf = (type: string) => (type === "C172" ? LIGHT : JET);
const READY_TO_TAXI_DELAY = 80;   // ticks (8 s of sim time) after push approval: a real pilot takes a while to call back
const HOLD_CALL_DELAY = 60;       // ticks (6 s) after reaching a runway hold
export const THRESHOLD_U = -RUNWAY_14_32.lengthM / 2; // RWY 14 end (NW) in the runway frame
export const SHORT_FINAL_U = THRESHOLD_U - 315; // go-around decision point
export const RUNWAY_HEADING = (Math.atan2(RUNWAY_DIR.x, RUNWAY_DIR.y) * 180 / Math.PI + 360) % 360;
// default arrival exit: Twy A3
export const EXIT_U = NODES.RW_A3.pos.x * RUNWAY_DIR.x + NODES.RW_A3.pos.y * RUNWAY_DIR.y;

export type Scenario = "shift" | "departure" | "arrival" | "ga" | "busy" | "radar" | ShiftName;

// A seed turns on spawning of extra arrivals (plan 10.4). Without one the scenario is exactly as before.
export function createWorld(scenario: Scenario = "departure", seed?: number): World {
  if (isShiftName(scenario)) return openingShift(scenario, (seed ?? 1) >>> 0);
  const w = scenarioWorld(scenario);
  if (seed === undefined) return w;
  const s = seed >>> 0;
  return { ...w, seed: s, rng: s, nextSpawnTick: FIRST_SPAWN_TICK };
}

function scenarioWorld(scenario: Scenario): World {
  if (scenario === "shift") {
    // all simulated traffic on one desk
    const parts = (["departure", "ga", "arrival"] as const).map((s) => createWorld(s));
    const radio = parts.flatMap((p) => p.radio).map((r, i) => ({ ...r, id: i + 1 }));
    return { tick: 0, aircraft: Object.assign({}, ...parts.map((p) => p.aircraft)), radio, nextRadioId: radio.length + 1, incidents: [] };
  }
  const w: World = { tick: 0, aircraft: {}, radio: [], nextRadioId: 1, incidents: [] };
  const base = {
    frequency: "ground" as const,
    node: "G3",
    path: [] as NodeId[],
    pos: NODES.G3.pos,
    u: 0,
    v: 0,
    headingDeg: 0,
    speedMs: 0,
    altFt: 107,
    authorizedCrossings: [] as string[],
    landingCleared: false,
    routeNames: [] as string[],
  };
  if (scenario === "busy") {
    // Plan 10.3: United at gate 3, N123AB wanting closed traffic, AAL2448 inbound from the north.
    w.aircraft.UAL678 = {
      ...base,
      id: "UAL678",
      callsign: "UAL678",
      spoken: "United six seventy-eight",
      type: "B737",
      phase: "parked",
      pendingRequest: true,
    };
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
    const fix = uvToXY(FIXES.FATOR.u, FIXES.FATOR.v);
    const pos = entryXY("north");
    const { u, v } = xyToUV(pos);
    w.aircraft.AAL2448 = {
      ...base,
      id: "AAL2448",
      callsign: "AAL2448",
      spoken: "American twenty-four forty-eight",
      type: "E175",
      phase: "inbound",
      frequency: "approach",
      node: "",
      pos,
      u,
      v,
      headingDeg: headingOf({ x: fix.x - pos.x, y: fix.y - pos.y }),
      speedMs: 210 * KT,
      altFt: 4000,
      approachCleared: false,
      flight: { calls: [] },
    };
    w.radio.push(
      { id: 1, tick: 0, channel: "ground", from: "UAL678", text: "McAllen Ground, United six seventy-eight, gate three, request push and start.", aircraftId: "UAL678" },
      { id: 2, tick: 0, channel: "ground", from: "N123AB", text: "McAllen Ground, Skyhawk one two three alpha bravo, at the flight school by Charlie two, ready to taxi, request closed traffic.", aircraftId: "N123AB" },
      { id: 3, tick: 0, channel: "approach", from: "AAL2448", text: "McAllen Approach, American twenty-four forty-eight, inbound from the north, four thousand, ready for vectors.", aircraftId: "AAL2448" },
    );
    w.nextRadioId = 4;
  } else if (scenario === "radar") {
    // Debugging the danger radar: two airborne aircraft on a head-on track, 5 NM apart on the north axis, held on
    // their headings and altitudes by target so the sim does not turn them away.
    const flyingAt = (id: string, type: string, x: number, y: number, headingDeg: number, knots: number, altFt: number) => {
      const { u, v } = xyToUV({ x, y });
      return {
        ...base, id, callsign: id, spoken: id, type, phase: "airborne" as const, frequency: "tower" as const,
        pos: { x, y }, u, v, headingDeg, speedMs: knots * KT, altFt,
        target: { headingDeg, altFt, speedKt: knots },
      };
    };
    w.aircraft.N123AB = flyingAt("N123AB", "C172", 0, 0, 0, 110, 2000);
    w.aircraft.AAL2448 = flyingAt("AAL2448", "E175", 0, 9260, 180, 180, 2000);
    w.nextRadioId = 1;
  } else if (scenario === "departure") {
    w.aircraft.UAL1234 = {
      ...base,
      id: "UAL1234",
      callsign: "UAL1234",
      spoken: "United twelve thirty-four",
      type: "B737",
      phase: "parked",
      pendingRequest: true,
    };
    w.radio.push({
      id: 1,
      tick: 0,
      channel: "ground",
      from: "UAL1234",
      text: "McAllen Ground, United twelve thirty-four, gate three, request push and start.",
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
    // Arrival demo: established on the runway 14 final, two nautical miles from the threshold.
    const u0 = THRESHOLD_U - 3700;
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
      speedMs: perfFor("E175").finalKt * KT,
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
  return glideFt(THRESHOLD_U - u);
}

export function logRadio(w: World, r: Radio): World {
  const rec: RadioEntry = { id: w.nextRadioId, tick: w.tick, ...r };
  return { ...w, radio: [...w.radio, rec], nextRadioId: w.nextRadioId + 1 };
}

// A ground conflict is a violation. Either two taxiing aircraft overlap, or taxiing aircraft wait for each other in a
// ring (two of them head-on, or more around a junction), so none of them can ever move. The controller clears it by
// removing one of them ("#delete <aircraft>"). Each conflict is logged once, for as long as it lasts. The ring can run
// through the runway: a landed aircraft that cannot exit keeps the next departure, and the queue behind it, waiting.
const OVERLAP_M = 3;
function groundConflicts(w: World): World {
  const moving = Object.values(w.aircraft).filter((a) => a.phase === "taxiing" && !a.held);
  const exiting = Object.values(w.aircraft).filter((a) => a.phase === "exiting" && !onSegment(a));
  const waitsFor = new Map([...moving, ...exiting].map((a) => [a.id, taxiBlockers(a, w.aircraft).map((b) => b.id)]));
  for (const a of Object.values(w.aircraft)) if (a.phase === "ready_for_departure") waitsFor.set(a.id, exiting.map((b) => b.id));
  const found = new Map<string, { ids: string[]; what: string }>();
  const add = (ids: string[], what: string) => {
    const sorted = [...ids].sort();
    if (!found.has(sorted.join("|"))) found.set(sorted.join("|"), { ids: sorted, what });
  };
  // the shortest ring of waiting aircraft through each one, if there is one
  for (const a of moving) {
    const queue = [[a.id]];
    const seen = new Set<string>();
    while (queue.length) {
      const chain = queue.shift()!;
      const nexts = waitsFor.get(chain[chain.length - 1]) ?? [];
      if (nexts.includes(a.id)) {
        add(chain, "each is waiting for another to move");
        break;
      }
      for (const id of nexts) {
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push([...chain, id]);
      }
    }
  }
  for (let i = 0; i < moving.length; i++) {
    for (let j = i + 1; j < moving.length; j++) {
      if (distance(moving[i], moving[j]) < OVERLAP_M) add([moving[i].id, moving[j].id], "they are on the same spot");
    }
  }
  if (!found.size && !w.groundConflicts?.length) return w;
  let world = w;
  for (const [key, { ids, what }] of found) {
    if (w.groundConflicts?.includes(key)) continue;
    world = addIncident(world, "ground_conflict", ids, `${ids.join(", ")}: ${what}. Type #delete ${ids[ids.length - 1]} to remove one.`);
  }
  return { ...world, groundConflicts: [...found.keys()] };
}

// One fixed 100 ms tick. Pure: returns a new world.
export function step(w: World): World {
  let world: World = { ...w, tick: w.tick + 1 };
  const next: Record<string, Aircraft> = {};
  const emitted: Radio[] = [];
  const goArounds: { id: string; blockers: string[] }[] = [];
  for (const ac of Object.values(world.aircraft)) {
    // the decision to go around uses the runway as it was at the start of the tick
    // A pattern aircraft joins final past the decision point, so it is checked at once: no landing clearance, no landing.
    // A pattern aircraft that joins final already past the decision point, uncleared, goes around at once.
    const patternFinalUncleared = ac.phase === "final" && ac.pattern !== undefined && !ac.landingCleared && ac.u >= SHORT_FINAL_U;
    if (patternFinalUncleared || (ac.phase === "final" && ac.u < SHORT_FINAL_U && ac.u + ac.speedMs * TICK_SECONDS >= SHORT_FINAL_U)) {
      const blockers = runwayOccupants(world.aircraft, ac.id).map((a) => a.id);
      if (blockers.length || !ac.landingCleared) {
        const reason = blockers.length ? "traffic on the runway" : "no landing clearance";
        next[ac.id] = goAround(ac);
        emitted.push({ channel: "tower", from: ac.callsign, text: `McAllen Tower, ${ac.spoken}, going around, ${reason}.`, aircraftId: ac.id });
        if (blockers.length) goArounds.push({ id: ac.id, blockers });
        continue;
      }
    }
    // taxi reads the aircraft already moved this tick, so a segment taken earlier in the tick is seen as taken
    next[ac.id] = advance(ac, world, emitted, { ...world.aircraft, ...next });
    // Pilot calls (plan 8.8): each call a pattern aircraft newly records is said once on the tower channel.
    const madeBefore = ac.pattern?.reported ?? [];
    for (const c of next[ac.id].pattern?.reported ?? []) {
      if (!madeBefore.includes(c)) emitted.push({ channel: "tower", from: ac.callsign, text: `${ac.spoken}, ${c}.`, aircraftId: ac.id });
    }
  }
  world = { ...world, aircraft: next };
  for (const r of emitted) world = logRadio(world, r);
  world = groundConflicts(world);
  for (const g of goArounds) {
    world = addIncident(world, "go_around_traffic", [g.id, ...g.blockers], `${g.id} went around because ${g.blockers.join(", ")} was on the runway.`);
  }
  world = checkRunwayEvents(w, world);
  world = checkCollisions(world);
  world = checkSeparation(world);
  world = expireParked(world);
  world = spawnTraffic(world);
  world = directorStep(world);
  return recover(world);
}

// Go-around: climb straight ahead on the upwind leg, then fly the left traffic pattern (§8.4).
export function goAround(ac: Aircraft): Aircraft {
  return {
    ...ac,
    phase: "go_around",
    landingCleared: false,
    landingType: undefined,
    rollFromU: undefined,
    pattern: { side: ac.pattern?.side ?? "left", leg: "upwind", remaining: 0, reported: [] },
  };
}

function recover(w: World): World {
  const done = Object.values(w.aircraft).filter((a) => a.phase === "disabled" && w.tick - a.disabledTick! >= RECOVERY_TICKS);
  if (!done.length) return w;
  const aircraft = { ...w.aircraft };
  for (const a of done) aircraft[a.id] = { ...a, phase: "removed" };
  return logRadio({ ...w, aircraft }, { channel: "tower", from: "System", text: "Disabled aircraft removed. Runway one four is clear." });
}

function advance(ac: Aircraft, start: World, out: Radio[], live: Record<string, Aircraft> = start.aircraft): Aircraft {
  const tick = start.tick;
  switch (ac.phase) {
    case "pushing":
      return scheduleCall(ac, tick, READY_TO_TAXI_DELAY, "ready_to_taxi", out, (a) => ({
        channel: "ground",
        from: a.callsign,
        text: `McAllen Ground, ${a.spoken}, ready to taxi.`,
        aircraftId: a.id,
      }));
    case "taxiing":
      return taxi(ac, tick, out, live);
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
    case "airborne": {
      // closed traffic still pending (plan 8.3): once 2 NM past the departure end it departs without it, and says so once
      const a = closedTrafficTimeout(ac, out);
      // closed traffic (radio sets pattern): within 6 NM of the field the aircraft joins the pattern on its leg
      if (a.pattern && Math.hypot(a.pos.x, a.pos.y) <= JOIN_PATTERN_M) return advancePattern({ ...a, phase: "pattern" }, start);
      // farther out, a downwind or base entry flies to its entry point at pattern altitude (plan 8.3)
      if (a.pattern && (a.pattern.leg === "downwind" || a.pattern.leg === "base")) return flyToEntry(a);
      return a.target ? flyTarget(a) : climbOut(a);
    }
    case "transit":
      return advanceTransit(ac, tick, out);
    case "inbound":
      return advanceInbound(ac, start, out);
    case "final": {
      // an ILS aircraft that passes MISSI on final calls the tower (plan 9.4); it may fall back to inbound
      const handed = missiHandoff(ac, out, start.tick);
      return handed.phase === "final" ? arrivalFinal(handed) : handed;
    }
    case "landing":
      return landingRoll(ac, out);
    case "exiting":
      return exitTaxi(ac, out, live);
    case "go_around":
      return ac.target ? flyTarget(ac) : advancePattern(ac, start);
    case "pattern":
      return advancePattern(ac, start);
    case "rejecting":
      return landingRoll(ac, out);
    default:
      return ac;
  }
}

// Closed traffic requested but not approved: 2 NM past the runway 14/32 departure end (the RWY 32 end, runway frame +u),
// the aircraft departs without it. The flag is cleared, so this happens once.
const DEPARTURE_END_U = RUNWAY_14_32.lengthM / 2;
const CLOSED_TRAFFIC_WAIT_M = 2 * NM;
function closedTrafficTimeout(ac: Aircraft, out: Radio[]): Aircraft {
  if (!ac.closedTrafficRequested || ac.wantsClosedTraffic) return ac;
  if (ac.u - DEPARTURE_END_U < CLOSED_TRAFFIC_WAIT_M) return ac;
  out.push({ channel: "tower", from: ac.callsign, text: `${ac.spoken}, no closed traffic, continuing departure.`, aircraftId: ac.id });
  return { ...ac, closedTrafficRequested: undefined };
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

// Ground phases that take up room on the taxiways and ramps. Aircraft on the runway are not taxi traffic.
const SURFACE_BLOCKERS: Phase[] = [
  "parked", "pushing", "ready_to_taxi", "taxiing", "crossing_hold", "holding_short", "ready_for_departure", "exiting", "vacated",
];

// True when `b` is within `metres` and in front of `a` along a's heading.
function aheadWithin(a: Aircraft, b: Aircraft, metres: number): boolean {
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  if (Math.hypot(dx, dy) >= metres) return false;
  const r = (a.headingDeg * Math.PI) / 180;
  return dx * Math.sin(r) + dy * Math.cos(r) > 0;
}

// Taxi spacing (scenario plan step 2). A taxiway segment (the piece between two nodes) holds one aircraft.
// - To leave its node, an aircraft needs the next segment empty and the node at its far end free: nobody on it, and
//   nobody already on the way to it. Until then it waits at its node.
// - Aircraft can end up waiting for each other. That is a ground conflict, which the controller clears with #delete.
const AT_NODE_M = 6;
const AHEAD_M = 6;

function distance(a: Aircraft, b: Aircraft): number {
  return Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y);
}

function onSegment(a: Aircraft): boolean {
  if (a.path.length === 0 || NODES[a.node] === undefined) return false;
  const n = NODES[a.node].pos;
  return Math.hypot(a.pos.x - n.x, a.pos.y - n.y) > 1;
}

function nodeTakenBy(node: NodeId, b: Aircraft): boolean {
  const p = NODES[node].pos;
  return Math.hypot(b.pos.x - p.x, b.pos.y - p.y) < AT_NODE_M || (onSegment(b) && b.path[0] === node);
}

// The aircraft that keep this one from moving; none when it may go.
function taxiBlockers(ac: Aircraft, aircraft: Record<string, Aircraft>): Aircraft[] {
  if (ac.path.length === 0) return [];
  const others = Object.values(aircraft).filter((b) => b.id !== ac.id && SURFACE_BLOCKERS.includes(b.phase));
  if (onSegment(ac)) return others.filter((b) => aheadWithin(ac, b, AHEAD_M));
  const far = ac.path[0];
  if (!NODES[far]) return [];
  const key = edgeKey(ac.node, far);
  return others.filter((b) => (onSegment(b) && edgeKey(b.node, b.path[0]) === key) || nodeTakenBy(far, b));
}

export function taxiBlocked(ac: Aircraft, aircraft: Record<string, Aircraft>): boolean {
  return taxiBlockers(ac, aircraft).length > 0;
}

function taxi(ac: Aircraft, tick: number, out: Radio[], aircraft: Record<string, Aircraft>): Aircraft {
  if (ac.held) return ac;
  if (ac.path.length === 0) {
    const atHold = NODES[ac.node]?.kind === "hold";
    const atGate = !atHold && NODES[ac.node]?.kind === "gate";
    return {
      ...ac,
      phase: atHold ? "holding_short" : "parked",
      speedMs: 0,
      nextCallTick: undefined,
      parkedTick: atGate ? tick : undefined,
    };
  }
  // A blocked aircraft waits at its node. A deadlock is a ground conflict (see groundConflicts), cleared with #delete.
  if (taxiBlocked(ac, aircraft)) return { ...ac, speedMs: 0 };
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
  const touchAndGo = ac.rollFromU !== undefined;
  const rolled = u - (ac.rollFromU ?? THRESHOLD_U);
  if (rolled >= (touchAndGo ? TOUCH_AND_GO_ROLL : p.rollM)) {
    const lifted = { ...ac, speedMs: speed, u, pos: uvToXY(u, 0), altFt: 107, rollFromU: undefined, rollTicks: undefined };
    // closed traffic: join the pattern on upwind; otherwise depart on runway heading. The circuit keeps its
    // extend and holdBase settings; only the follow ends with the touch-and-go.
    if (ac.pattern || ac.wantsClosedTraffic) {
      return {
        ...lifted,
        phase: "pattern",
        pattern: { ...ac.pattern, side: ac.pattern?.side ?? "left", leg: "upwind", remaining: ac.pattern?.remaining ?? 0, reported: [], followId: undefined },
      };
    }
    return { ...lifted, phase: "airborne" };
  }
  return { ...ac, speedMs: speed, u, pos: uvToXY(u, 0) };
}

// Runway heading climb-out: 3,000 ft, accelerating to the type's climb speed. Departures beyond 20 NM are gone.
// Without instructions a departure flies runway heading until 500 ft, then turns north-east, away from the Mexican border.
const DEFAULT_DEPARTURE_HEADING = 50;
function climbOut(ac: Aircraft): Aircraft {
  const s = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: ac.speedMs / KT, altFt: ac.altFt },
    { headingDeg: ac.altFt >= 500 ? DEFAULT_DEPARTURE_HEADING : RUNWAY_HEADING, speedKt: perfFor(ac.type).climbKt, altFt: 3000 },
    perfFor(ac.type),
    TICK_SECONDS,
  );
  const { u, v } = xyToUV(s);
  const next: Aircraft = { ...ac, u, v, pos: { x: s.x, y: s.y }, headingDeg: s.headingDeg, speedMs: s.speedKt * KT, altFt: s.altFt };
  return Math.hypot(s.x, s.y) > GONE_M ? { ...next, phase: "gone" } : next;
}

// Flies to the controller's heading, altitude and speed. Without an altitude the aircraft holds where it is or
// climbs to 3,000 ft, as a departure does; without a speed it flies at the climb-out speed.
function flyTarget(ac: Aircraft): Aircraft {
  const t = ac.target!;
  const p = perfFor(ac.type);
  const s = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: ac.speedMs / KT, altFt: ac.altFt },
    { headingDeg: t.headingDeg ?? ac.headingDeg, turn: t.turn, speedKt: t.speedKt ?? p.climbKt, altFt: t.altFt ?? Math.max(3000, ac.altFt) },
    p,
    TICK_SECONDS,
  );
  const { u, v } = xyToUV(s);
  const next: Aircraft = { ...ac, u, v, pos: { x: s.x, y: s.y }, headingDeg: s.headingDeg, speedMs: s.speedKt * KT, altFt: s.altFt };
  return Math.hypot(s.x, s.y) > GONE_M ? { ...next, phase: "gone" } : next;
}

// Final approach on the runway 14 course. Speed eases to the type's final speed; altitude holds until the
// glide path comes down to the aircraft and then follows it, so it never jumps to the glide path.
function arrivalFinal(ac: Aircraft): Aircraft {
  const p = perfFor(ac.type);
  const distM = Math.max(0, THRESHOLD_U - ac.u);
  const s = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: RUNWAY_HEADING, speedKt: ac.speedMs / KT, altFt: ac.altFt },
    { headingDeg: RUNWAY_HEADING, speedKt: p.finalKt, altFt: Math.min(ac.altFt, glideFt(distM)) },
    p,
    TICK_SECONDS,
  );
  const u = ac.u + ac.speedMs * TICK_SECONDS;
  if (u >= THRESHOLD_U) {
    return { ...ac, phase: "landing", u: THRESHOLD_U, altFt: 107, pos: uvToXY(THRESHOLD_U, 0), speedMs: s.speedKt * KT };
  }
  return { ...ac, u, speedMs: s.speedKt * KT, altFt: s.altFt, pos: uvToXY(u, 0), headingDeg: RUNWAY_HEADING };
}

function landingRoll(ac: Aircraft, out: Radio[]): Aircraft {
  const speed = Math.max(Math.min(12, ac.speedMs + 0.2), ac.speedMs - 0.25);
  const u = ac.u + speed * TICK_SECONDS;
  const rollTicks = ac.phase === "landing" ? (ac.rollTicks ?? 0) + 1 : ac.rollTicks;
  // touch-and-go: at 45 kt, or 8 s after touchdown if still faster, power up and go round again. The runway
  // stays occupied until liftoff.
  if (ac.phase === "landing" && (speed <= TOUCH_AND_GO_MS || (rollTicks ?? 0) >= TOUCH_AND_GO_TICKS) && wantsTouchAndGo(ac)) {
    const pat = ac.pattern!;
    return {
      ...ac,
      phase: "rolling",
      u,
      speedMs: speed,
      pos: uvToXY(u, 0),
      rollFromU: u,
      rollTicks: undefined,
      pattern: { ...pat, remaining: pat.remaining - 1, leg: "upwind", reported: [], circuit: (pat.circuit ?? 0) + 1 },
    };
  }
  if (u >= EXIT_U) {
    out.push({ channel: "tower", from: ac.callsign, text: `McAllen Tower, ${ac.spoken}, exiting at Alpha three, runway one four.`, aircraftId: ac.id });
    return { ...ac, phase: "exiting", u: EXIT_U, speedMs: EXIT_MS, pos: uvToXY(EXIT_U, 0), path: ["A3J"], node: "RW_A3" };
  }
  return { ...ac, u, speedMs: speed, pos: uvToXY(u, 0), rollTicks };
}

function exitTaxi(ac: Aircraft, out: Radio[], aircraft: Record<string, Aircraft>): Aircraft {
  if (ac.path.length === 0) {
    out.push({
      channel: "tower",
      from: ac.callsign,
      text: `McAllen Tower, ${ac.spoken}, clear of runway one four${ac.rejected ? ", request taxi back" : ""}.`,
      aircraftId: ac.id,
    });
    if (ac.rejected) return { ...ac, phase: "ready_to_taxi", rejected: false, frequency: "ground", node: "A3J", speedMs: 0 };
    return { ...ac, phase: "vacated", frequency: "ground", node: "A3J", speedMs: 0 };
  }
  const target = NODES[ac.path[0]].pos;
  const dx = target.x - ac.pos.x;
  const dy = target.y - ac.pos.y;
  const dist = Math.hypot(dx, dy);
  const stepM = EXIT_MS * TICK_SECONDS;
  // wait on the runway while the exit is occupied
  if (!onSegment(ac) && taxiBlocked(ac, aircraft)) return { ...ac, speedMs: 0 };
  if (dist <= stepM) return { ...ac, pos: { ...target }, node: ac.path[0], path: ac.path.slice(1) };
  return { ...ac, pos: { x: ac.pos.x + (dx / dist) * stepM, y: ac.pos.y + (dy / dist) * stepM }, headingDeg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360, speedMs: EXIT_MS };
}
