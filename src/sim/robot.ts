// Robot controller for shift tests. TEST-ONLY: nothing in the app may import this file.
// It plays the controller. Every instruction goes through interpret(), so the real radio path is exercised,
// and the report says whether the shift stayed healthy.
import { createWorld, step, type Aircraft, type IncidentKind, type Phase, type Scenario, type World } from "./world";
import { interpret } from "../radio/interpret";
import { findEdge, findRoute, spokenTaxiway, uvToXY } from "../airport/kmfe";
import { gateRefusal, GATE_COUNT } from "./spawn";
import { isFlying, runwayOccupants } from "./safety";
import { awaitingTransit } from "./transit";
import { THRESHOLD_U } from "../airport/procedures";

const TICKS_PER_MIN = 600;              // 100 ms ticks
const NM = 1852;
const CALL_SPACING_TICKS = 50;          // at most one robot call per aircraft per 5 s of sim time
const READY_WAIT_TICKS = 30;            // 3 s after the tower's "holding short" call before takeoff clearance
const STUCK_TICKS = 20 * TICKS_PER_MIN; // 20 simulated minutes with no progress; a takeoff queue can wait over 10
const CLOSE_GROUND_M = 40;              // ground pairs closer than this are reported
// Border proxy. Mexico is a few miles south of the field, and the map has no border line, so a flying aircraft
// more than 5 NM south of the field (the runway midpoint, the map origin) counts as heading for the border.
const BORDER_SOUTH_M = 5 * NM;
const HOLD14 = "HOLD14";
const VIA_GATE = ["A"];                 // "taxi to runway 14 via Alpha, hold short runway 14"
const VIA_SCHOOL = ["C2", "C", "A"];    // "... via Charlie two, Charlie, Alpha, ..."
const VIA_FREE_GATE = ["A", "D"];       // "taxi to gate 2 via Alpha, Delta"
const VIA_SCHOOL_FROM_RUNWAY = ["A", "C", "C2"]; // "taxi to flight school via Alpha, Charlie, Charlie two"

// Phases the robot is meant to leave alone: parked, or holding for the next call.
const HOLDING: Phase[] = ["parked", "holding_short", "ready_for_departure", "crossing_hold"];
const GONE: Phase[] = ["gone", "removed", "disabled"];
const GROUND: Phase[] = [
  "parked", "pushing", "ready_to_taxi", "taxiing", "crossing_hold", "holding_short", "ready_for_departure",
  "lined_up", "rolling", "landing", "exiting", "vacated", "rejecting",
];
const FLYING: Phase[] = ["transit", "airborne", "inbound", "pattern", "final", "go_around"];
const INCIDENT_KINDS: IncidentKind[] = ["go_around_traffic", "landing_occupied", "takeoff_occupied", "collision", "loss_of_separation", "mid_air", "ground_conflict"];

export interface RobotReport {
  scenario: string;
  seed: number;
  minutes: number;
  calls: { total: number; perMinute: number; byMinute: number[] }; // pilot calls, counted from the sim's own radio entries
  longestGapMinutes: number;     // longest stretch with no new call and no new aircraft
  aircraftSpawned: number;
  spawnedIds: string[];          // callsign of each flight that appeared, in order; a returning callsign counts again
  maxActive: number;             // most aircraft present at once
  lastPhases: Record<string, Phase>;
  incidents: Record<IncidentKind, number>;
  incidentList: { atMinute: number; kind: IncidentKind; title: string }[];
  stuck: { id: string; phase: Phase; atMinute: number }[];   // 20 minutes in one phase and at one taxiway node, not parked or holding
  groundPairsCloser40m: { a: string; b: string; atMinute: number; metres: number }[];
  southOfField: { id: string; atMinute: number; southNm: number }[];  // flying, more than 5 NM south (border proxy)
  robot: {
    instructions: number;        // instructions the robot sent through interpret()
    deleted: string[];           // aircraft removed by hand ("#delete") to clear a ground conflict
    refused: number;             // instructions the radio refused (ok false)
    unableOrNotUnderstood: number;
    noRoute: string[];           // aircraft the robot could find no taxi route for
    samples: string[];           // the first refusals and replies, for debugging
  };
}

interface Robot {
  instructions: number;
  deleted: string[];
  refused: number;
  unableOrNotUnderstood: number;
  noRoute: string[];
  samples: string[];
}

interface RobotState {
  phase: Record<string, Phase>;
  phaseSince: Record<string, number>;
  node: Record<string, string>;
  movedAt: Record<string, number>;    // last tick the phase or the taxiway node changed
  lastCall: Record<string, number>;
  done: Set<string>;           // "id|phase|episodeStart|action": each instruction is given once per episode
  flagged: Set<string>;        // aircraft already reported as stuck in this phase episode
}

// Standard phraseology the robot uses. Each form was checked against the radio parser.
// Chosen by the robot from the aircraft's node: the route must exist (findRoute), or the robot does not call.
function taxiToHold(ac: Aircraft): string[] | null {
  const options = ac.node === "FS" ? [VIA_SCHOOL, VIA_GATE] : [VIA_GATE, VIA_SCHOOL];
  return options.find((via) => findRoute(ac.node, HOLD14, via)) ?? null;
}

function spokenVia(via: string[]): string {
  return via.map(spokenTaxiway).join(", ");
}

interface Order { action: string; text: string }

const nmBetween = (a: Aircraft, b: Aircraft) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) / NM;
const landingSoon = (a: Aircraft) =>
  a.phase === "final" || (a.phase === "pattern" && (a.pattern?.leg === "base" || a.pattern?.leg === "final_turn"));

const arriving = (a: Aircraft) => landingSoon(a) || (a.phase === "inbound" && a.approachCleared === true);
const THRESHOLD = uvToXY(THRESHOLD_U, 0);
// One landing at a time: the aircraft nearest the threshold is cleared once the runway is empty. One that has run up
// behind another is sent around.
const TOO_CLOSE_NM = 1.5;
const DEPARTURE_GAP_NM = 3;
const LANDING_GAP_S = 100;  // a takeoff needs about a minute
const SEQUENCE_GAP_S = 150; // from the base turn a light aircraft needs about this long to land and exit
const secondsToLand = (o: Aircraft) => Math.hypot(o.pos.x - THRESHOLD.x, o.pos.y - THRESHOLD.y) / o.speedMs;
function landingOrder(w: World, ac: Aircraft): Order | null {
  const ahead = Object.values(w.aircraft).filter((o) => o.id !== ac.id && landingSoon(o) && (o.u > ac.u || (o.u === ac.u && o.id < ac.id)));
  if (ahead.some((o) => nmBetween(o, ac) < TOO_CLOSE_NM)) return { action: "around", text: "go around" };
  if (ac.landingCleared || ahead.length || runwayOccupants(w.aircraft, ac.id).length) return null;
  return { action: "land", text: "runway 14, cleared to land" };
}

// The one instruction an aircraft needs in its current phase, or null when it needs none.
function decide(w: World, ac: Aircraft, s: RobotState, tick: number, rep: Robot): Order | null {
  const sinceStart = tick - (s.phaseSince[ac.id] ?? tick);
  switch (ac.phase) {
    case "parked":
      return ac.pendingRequest ? { action: "push", text: "push and start approved, expect runway 14" } : null;

    case "ready_to_taxi": {
      const via = taxiToHold(ac);
      if (!via) {
        if (!rep.noRoute.includes(ac.id)) rep.noRoute.push(ac.id);
        return null;
      }
      return { action: "taxi", text: `taxi to runway 14 via ${spokenVia(via)}, hold short runway 14` };
    }

    case "crossing_hold": {
      const edge = ac.path[0] ? findEdge(ac.node, ac.path[0]) : undefined;
      if (!edge || edge.kind !== "crossing" || !edge.runway) return null;
      return { action: "cross", text: `cross runway ${edge.runway.split("/")[0]} at ${spokenTaxiway(edge.name)}` };
    }

    case "ready_for_departure": {
      if (sinceStart < READY_WAIT_TICKS) return null;
      if (runwayOccupants(w.aircraft, ac.id).length) return null;
      // no departure into the path of an aircraft about to land, or of one still climbing away
      const nearRunway = Object.values(w.aircraft).some((o) => {
        if (!isFlying(o)) return false;
        if (arriving(o)) return secondsToLand(o) < LANDING_GAP_S;
        const climbing = o.phase === "go_around" || o.phase === "airborne" || o.pattern?.leg === "upwind" || o.pattern?.leg === "crosswind";
        return climbing && Math.hypot(o.pos.x - THRESHOLD.x, o.pos.y - THRESHOLD.y) < DEPARTURE_GAP_NM * NM;
      });
      if (nearRunway) return null;
      // another aircraft holding at, or lined up on, the same position goes first
      const sharing = Object.values(w.aircraft).some(
        (o) => o.id !== ac.id && o.node === ac.node && ["holding_short", "ready_for_departure", "lined_up", "rolling"].includes(o.phase),
      );
      if (sharing) return null;
      // a Cessna flies closed traffic; airliners depart on runway heading
      return {
        action: "takeoff",
        text: ac.type === "C172" ? "left closed traffic approved, runway 14, cleared for takeoff" : "runway 14, cleared for takeoff",
      };
    }

    case "transit":
      return awaitingTransit(ac) ? { action: "transition", text: "transition approved, maintain 2000" } : null;

    case "inbound": {
      if (!ac.flight || ac.approachCleared) return null;
      // light aircraft join on a left base, clear of the jets on the localizer
      if (ac.type === "C172") return ac.flight.base ? null : { action: "base", text: "enter left base runway 14" };
      // the pilot turns to join the localizer unaided once cleared
      const verb = ac.altFt > 2000 ? "descend and maintain" : "maintain";
      return { action: "approach", text: `${verb} 2000 until established on the localizer, cleared ILS runway 14` };
    }

    case "final":
      return landingOrder(w, ac);

    case "pattern":
    case "go_around":
      // on downwind, let traffic that is about to land go first
      if (ac.phase === "pattern" && ac.pattern?.leg === "downwind") {
        const landing = Object.values(w.aircraft).filter((o) => o.id !== ac.id && arriving(o));
        if (!ac.pattern.extend) return landing.some((o) => secondsToLand(o) < SEQUENCE_GAP_S) ? { action: "extend", text: "extend downwind" } : null;
        // extended: turn in when there is a gap alongside and nobody close behind
        const gap = landing.every((o) => nmBetween(o, ac) > 2.5 && (o.u > ac.u || secondsToLand(o) > SEQUENCE_GAP_S));
        return ac.u < THRESHOLD_U && gap ? { action: "turn_base", text: "turn base" } : null;
      }
      return landingSoon(ac) ? landingOrder(w, ac) : null;

    case "airborne":
      return ac.pattern ? null : { action: "contact", text: "contact departure" };

    case "vacated": {
      if (ac.type === "C172") {
        if (!findRoute(ac.node, "FS", VIA_SCHOOL_FROM_RUNWAY)) return null;
        return { action: "school", text: `taxi to flight school via ${spokenVia(VIA_SCHOOL_FROM_RUNWAY)}` };
      }
      for (let g = 1; g <= GATE_COUNT; g++) {
        if (gateRefusal(w, g) !== null) continue;
        if (!findRoute(ac.node, `G${g}`, VIA_FREE_GATE)) continue;
        return { action: "gate", text: `taxi to gate ${g} via ${spokenVia(VIA_FREE_GATE)}` };
      }
      return null;
    }

    default:
      return null;
  }
}

// Gives each aircraft its instruction when it is due. Returns the world after the radio replies.
function answer(w: World, s: RobotState, rep: Robot): World {
  let world = w;
  const tick = world.tick;
  for (const id of Object.keys(w.aircraft)) {
    const ac = world.aircraft[id];
    if (!ac) continue;
    // the robot looks at each aircraft at most once per 5 s of sim time, and calls at most once per look
    const last = s.lastCall[id];
    if (last !== undefined && tick - last < CALL_SPACING_TICKS) continue;
    s.lastCall[id] = tick;
    const order = decide(world, ac, s, tick, rep);
    if (!order) continue;
    const key = `${id}|${ac.phase}|${s.phaseSince[id]}|${order.action}`;
    if (s.done.has(key)) continue; // a refused instruction is not repeated: the health checks report it
    s.done.add(key);
    const res = interpret(world, order.text, id);
    world = res.world;
    rep.instructions++;
    const unable = /Unable|Not understood/.test(res.message);
    if (!res.ok) rep.refused++;
    if (unable) rep.unableOrNotUnderstood++;
    if ((!res.ok || unable) && rep.samples.length < 20) rep.samples.push(`${id} (${ac.phase}, tick ${tick}): "${order.text}" -> ${res.message}`);
  }
  return world;
}

// Clears ground conflicts the way a player does: it types "#delete" for one aircraft of each new conflict.
function clearConflicts(w: World, seen: number, rep: Robot): World {
  let world = w;
  for (const inc of w.incidents.slice(seen)) {
    if (inc.kind !== "ground_conflict") continue;
    if (inc.aircraftIds.some((id) => GONE.includes(world.aircraft[id]?.phase ?? "gone"))) continue; // already cleared
    const id = inc.aircraftIds[inc.aircraftIds.length - 1];
    const res = interpret(world, `#delete ${id}`);
    if (!res.ok) rep.refused++;
    rep.deleted.push(id);
    world = res.world;
  }
  return world;
}

// Phase changes, as the robot sees them.
function track(w: World, s: RobotState): void {
  for (const a of Object.values(w.aircraft)) {
    if (s.phase[a.id] !== a.phase || s.node[a.id] !== a.node) {
      s.node[a.id] = a.node;
      s.movedAt[a.id] = w.tick;
      s.flagged.delete(a.id);
    }
    if (s.phase[a.id] !== a.phase) {
      s.phase[a.id] = a.phase;
      s.phaseSince[a.id] = w.tick;
    }
  }
}

interface Episode { a: string; b: string; atMinute: number; metres: number }

// Drives a world for `minutes` of simulated time and reports on it. Pure apart from the world it is given.
function drive(start: World, minutes: number, label: { scenario: string; seed: number }): RobotReport {
  const endTick = Math.round(minutes * TICKS_PER_MIN);
  const bucketCount = Math.max(1, Math.ceil(minutes));
  const s: RobotState = { phase: {}, phaseSince: {}, node: {}, movedAt: {}, lastCall: {}, done: new Set(), flagged: new Set() };
  const rep: Robot = { instructions: 0, deleted: [], refused: 0, unableOrNotUnderstood: 0, noRoute: [], samples: [] };
  const here = (x: World) => Object.values(x.aircraft).filter((a) => !GONE.includes(a.phase)).map((a) => a.id);
  let known = new Set(here(start));
  const spawnedIds: string[] = [];
  let maxActive = known.size;
  const callsByMinute = new Array<number>(bucketCount).fill(0);
  const stuck: RobotReport["stuck"] = [];
  const groundOpen = new Map<string, Episode>();
  const ground: Episode[] = [];
  const south = new Map<string, { atMinute: number; southNm: number }>();

  let w = start;
  let totalCalls = 0;
  let lastEvent = 0;
  let longestGap = 0;

  while (w.tick < endTick) {
    track(w, s);
    w = answer(w, s, rep);
    const before = w.radio.length;
    const incidentsBefore = w.incidents.length;
    w = clearConflicts(step(w), incidentsBefore, rep);
    const tick = w.tick;
    track(w, s);

    // pilot calls: the radio entries the sim itself logged this tick, excluding system messages
    let callsNow = 0;
    for (const r of w.radio.slice(before)) {
      if (r.from === "System") continue;
      callsNow++;
      const bucket = Math.min(bucketCount - 1, Math.floor(tick / TICKS_PER_MIN));
      callsByMinute[bucket]++;
    }
    totalCalls += callsNow;

    const present = here(w);
    const fresh = present.filter((id) => !known.has(id));
    known = new Set(present);
    spawnedIds.push(...fresh);
    maxActive = Math.max(maxActive, present.length);
    if (callsNow > 0 || fresh.length > 0) {
      longestGap = Math.max(longestGap, tick - lastEvent);
      lastEvent = tick;
    }

    const list = Object.values(w.aircraft);
    for (const a of list) {
      const since = s.movedAt[a.id] ?? tick;
      if (HOLDING.includes(a.phase) || GONE.includes(a.phase)) continue;
      if (tick - since > STUCK_TICKS && !s.flagged.has(a.id)) {
        s.flagged.add(a.id);
        stuck.push({ id: a.id, phase: a.phase, atMinute: round(tick / TICKS_PER_MIN) });
      }
    }

    // ground pairs closer than 40 m
    const onGround = list.filter((a) => GROUND.includes(a.phase));
    const closeNow = new Set<string>();
    for (let i = 0; i < onGround.length; i++) {
      for (let j = i + 1; j < onGround.length; j++) {
        const a = onGround[i];
        const b = onGround[j];
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
        if (d >= CLOSE_GROUND_M) continue;
        const key = [a.id, b.id].sort().join("|");
        closeNow.add(key);
        const open = groundOpen.get(key);
        if (!open) groundOpen.set(key, { a: a.id, b: b.id, atMinute: round(tick / TICKS_PER_MIN), metres: round(d) });
        else open.metres = Math.min(open.metres, round(d));
      }
    }
    for (const [key, ep] of groundOpen) {
      if (closeNow.has(key)) continue;
      ground.push(ep);
      groundOpen.delete(key);
    }

    // flying aircraft more than 5 NM south of the field
    for (const a of list) {
      if (!FLYING.includes(a.phase) || a.pos.y >= -BORDER_SOUTH_M) continue;
      const southNm = round(-a.pos.y / NM);
      const seen = south.get(a.id);
      if (!seen) south.set(a.id, { atMinute: round(tick / TICKS_PER_MIN), southNm });
      else seen.southNm = Math.max(seen.southNm, southNm);
    }
  }

  for (const ep of groundOpen.values()) ground.push(ep);
  longestGap = Math.max(longestGap, endTick - lastEvent);

  const incidents = Object.fromEntries(INCIDENT_KINDS.map((k) => [k, 0])) as Record<IncidentKind, number>;
  for (const inc of w.incidents) incidents[inc.kind]++;
  const lastPhases: Record<string, Phase> = {};
  for (const a of Object.values(w.aircraft)) lastPhases[a.id] = a.phase;

  return {
    scenario: label.scenario,
    seed: label.seed,
    minutes,
    calls: { total: totalCalls, perMinute: round(totalCalls / minutes), byMinute: callsByMinute },
    longestGapMinutes: round(longestGap / TICKS_PER_MIN),
    aircraftSpawned: spawnedIds.length,
    spawnedIds,
    maxActive,
    lastPhases,
    incidents,
    incidentList: w.incidents.map((inc) => ({ atMinute: round(inc.tick / TICKS_PER_MIN), kind: inc.kind, title: inc.title })),
    stuck,
    groundPairsCloser40m: ground,
    southOfField: [...south.entries()].map(([id, v]) => ({ id, ...v })),
    robot: { instructions: rep.instructions, deleted: rep.deleted, refused: rep.refused, unableOrNotUnderstood: rep.unableOrNotUnderstood, noRoute: rep.noRoute, samples: rep.samples },
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// A shift from the scenario and seed, driven by the robot.
export function runRobotShift(opts: { scenario: Scenario; seed: number; minutes: number }): RobotReport {
  return drive(createWorld(opts.scenario, opts.seed), opts.minutes, { scenario: opts.scenario, seed: opts.seed });
}

// The same robot on a world the caller built (used by the harness tests, e.g. to plant a stuck aircraft).
export function runRobotOnWorld(world: World, minutes: number, label = { scenario: "custom", seed: world.seed ?? 0 }): RobotReport {
  return drive(world, minutes, label);
}
