// Traffic director (scenario plan steps 3 to 5). Runs only in the three shift worlds. Every decision is a seeded draw,
// so the same seed repeats the same shift. It turns parked airliners around, starts airline departures from free
// gates, sends flight school Cessnas out from the ramp, brings in visitors that land or cross, and forgets flights that have left the record.
import { NODES, uvToXY, xyToUV } from "../airport/kmfe";
import { FIXES, THRESHOLD_U } from "../airport/procedures";
import { KT, NM, norm360 } from "./flight";
import { AIRLINE_FLIGHTS, AIRLINE_IDS, GA_FLIGHTS, GA_IDS, TRANSIT, VISITOR } from "./flights";
import { clearOfTraffic, gateOccupied, gatesTaken, GATE_COUNT, MAX_ACTIVE_SHIFT } from "./spawn";
import { transitEntry, TRANSIT_ALT_FT, TRANSIT_KT } from "./transit";
import { nextRandom } from "./rng";
import { INACTIVE } from "./safety";
import { DIRECTOR_CHECK_TICKS, FIRST_DIRECTOR_TICK, SHIFTS, type ShiftName } from "./shifts";
import type { Aircraft, Radio, RadioEntry, World } from "./world";

const TICKS_PER_MIN = 600;
const TURN_MIN_TICKS = 15 * TICKS_PER_MIN;  // a turnaround takes 15 to 25 minutes at the gate
const TURN_SPAN_TICKS = 10 * TICKS_PER_MIN;
const FORGET_TICKS = 5 * TICKS_PER_MIN;     // a flight that has left is forgotten after five minutes
const GATE_WORDS = ["one", "two", "three", "four", "five", "six"];
const SPAWN_CLEAR_M = 40;
const MAX_DEPARTURE_GATES = 4;
const VISITOR_ENTRY = { u: THRESHOLD_U - 11 * NM, v: 5 * NM };
const VISITOR_ALT_FT = 2500;

// The opening state of a shift: one airliner parked at gate three, asking for push and start.
export function openingShift(shift: ShiftName, seed: number): World {
  const first = AIRLINE_FLIGHTS[0];
  const pos = NODES.G3.pos;
  const { u, v } = xyToUV(pos);
  const ac: Aircraft = {
    id: first.callsign, callsign: first.callsign, spoken: first.spoken, type: first.type,
    frequency: "ground", phase: "parked", pendingRequest: true,
    node: "G3", path: [], pos, u, v, headingDeg: 0, speedMs: 0, altFt: 107,
    authorizedCrossings: [], landingCleared: false, routeNames: [],
  };
  return {
    tick: 0,
    aircraft: { [ac.id]: ac },
    radio: [{ id: 1, tick: 0, channel: "ground", from: ac.callsign, text: `McAllen Ground, ${ac.spoken}, gate three, request push and start.`, aircraftId: ac.id }],
    nextRadioId: 2,
    incidents: [],
    shift,
    seed,
    rng: seed,
    nextSpawnTick: 4 * TICKS_PER_MIN,
    nextDirectorTick: FIRST_DIRECTOR_TICK,
  };
}

// True when no surface aircraft is within 40 m of a node: a new flight is not put on top of one already there.
function nodeClear(aircraft: Record<string, Aircraft>, node: string): boolean {
  const p = NODES[node].pos;
  return !Object.values(aircraft).some(
    (a) => !INACTIVE.includes(a.phase) && a.altFt < 1000 && Math.hypot(a.pos.x - p.x, a.pos.y - p.y) < SPAWN_CLEAR_M,
  );
}

function baseAircraft(callsign: string, spoken: string, type: string, node: string, headingDeg: number): Aircraft {
  const pos = NODES[node].pos;
  const { u, v } = xyToUV(pos);
  return {
    id: callsign, callsign, spoken, type, frequency: "ground", phase: "parked", node, path: [], pos, u, v,
    headingDeg, speedMs: 0, altFt: 107, authorizedCrossings: [], landingCleared: false, routeNames: [],
  };
}

// Flights that have left the record for five minutes are forgotten; each is stamped the first tick it is seen gone.
function forgetGone(w: World): World {
  let aircraft: Record<string, Aircraft> | undefined;
  for (const a of Object.values(w.aircraft)) {
    if (!INACTIVE.includes(a.phase)) continue;
    if (!aircraft) aircraft = { ...w.aircraft };
    if (a.goneTick === undefined) {
      aircraft[a.id] = { ...a, goneTick: w.tick };
    } else if (w.tick - a.goneTick >= FORGET_TICKS) {
      delete aircraft[a.id];
    }
  }
  return aircraft ? { ...w, aircraft } : w;
}

export function directorStep(w: World): World {
  const shift = w.shift;
  if (!shift || w.rng === undefined || w.nextDirectorTick === undefined) return w;
  const world = forgetGone(w);
  if (world.tick < w.nextDirectorTick) return world;

  const profile = SHIFTS[shift];
  const tick = world.tick;
  let rng = world.rng!;
  const roll = (): number => {
    const r = nextRandom(rng);
    rng = r.state;
    return r.value;
  };
  // the chance of an event in one 30-second check, from its rate per hour
  const chance = (perHour: number) => (perHour * DIRECTOR_CHECK_TICKS) / (3600 * 10);

  const aircraft: Record<string, Aircraft> = { ...world.aircraft };
  const radio: Array<Omit<RadioEntry, "id">> = [];
  const say = (r: Radio) => radio.push({ tick, ...r });

  // Turnarounds: a parked airliner is given a turn time, and when it comes it asks for push and start.
  for (const a of Object.values(world.aircraft)) {
    if (a.phase !== "parked" || !AIRLINE_IDS.has(a.callsign) || a.parkedTick === undefined) continue;
    if (a.turnAtTick === undefined) {
      aircraft[a.id] = { ...aircraft[a.id], turnAtTick: tick + TURN_MIN_TICKS + Math.floor(roll() * TURN_SPAN_TICKS) };
    } else if (tick >= a.turnAtTick && !a.pendingRequest) {
      // a new flight: nothing the last one was told or cleared for carries over
      aircraft[a.id] = { ...baseAircraft(a.callsign, a.spoken, a.type, a.node, a.headingDeg), pendingRequest: true };
      say({ channel: "ground", from: a.callsign, text: `McAllen Ground, ${a.spoken}, gate ${GATE_WORDS[gateIndex(a.node)]}, request push and start.`, aircraftId: a.id });
    }
  }

  const full = () => Object.values(aircraft).filter((a) => !INACTIVE.includes(a.phase)).length >= MAX_ACTIVE_SHIFT;

  // Airline departures: an airliner starts its day at a free gate and asks for push and start. Some gates are left
  // for arrivals.
  if (roll() < chance(profile.departuresPerHour)) {
    const free = [1, 2, 3, 4, 5, 6].find((g) => !gateOccupied({ ...world, aircraft }, g));
    const template = AIRLINE_FLIGHTS.find((f) => !Object.values(aircraft).some((a) => a.callsign === f.callsign && !INACTIVE.includes(a.phase)));
    if (!full() && gatesTaken({ ...world, aircraft }) < MAX_DEPARTURE_GATES && free !== undefined && template && nodeClear(aircraft, `G${free}`)) {
      const id = template.callsign;
      const ac = { ...baseAircraft(template.callsign, template.spoken, template.type, `G${free}`, 0), id, pendingRequest: true };
      aircraft[id] = ac;
      say({ channel: "ground", from: ac.callsign, text: `McAllen Ground, ${ac.spoken}, gate ${GATE_WORDS[free - 1]}, request push and start.`, aircraftId: id });
    }
  }

  // Flight school: a Cessna at the flight school ramp calls for taxi, for closed traffic or a departure.
  const gaLive = Object.values(aircraft).filter((a) => GA_IDS.has(a.callsign) && !INACTIVE.includes(a.phase)).length;
  if (roll() < chance(profile.flightSchoolPerHour) && gaLive < profile.maxFlightSchool) {
    const template = GA_FLIGHTS.find((f) => !Object.values(aircraft).some((a) => a.callsign === f.callsign && !INACTIVE.includes(a.phase)));
    // the ramp must be empty, with nobody on the way in to it
    const inbound = Object.values(aircraft).some((a) => a.phase === "taxiing" && a.path[a.path.length - 1] === "FS");
    if (!full() && template && !inbound && nodeClear(aircraft, "FS")) {
      const id = template.callsign;
      const purpose = roll() < 0.5 ? "closed traffic" : "VFR departure";
      const ac: Aircraft = { ...baseAircraft(template.callsign, template.spoken, template.type, "FS", 270), id, phase: "ready_to_taxi" };
      aircraft[id] = ac;
      say({ channel: "ground", from: ac.callsign, text: `McAllen Ground, ${ac.spoken}, at the flight school by Charlie two, ready to taxi, request ${purpose}.`, aircraftId: id });
    }
  }

  // Visitors: a light aircraft from outside calls ten miles out, lands and parks at the flight school ramp.
  if (roll() < chance(profile.visitorsPerHour) && !full()) {
    const here = aircraft[VISITOR.callsign];
    const pos = uvToXY(VISITOR_ENTRY.u, VISITOR_ENTRY.v);
    if ((!here || INACTIVE.includes(here.phase)) && clearOfTraffic(pos, VISITOR_ALT_FT, Object.values(aircraft))) {
      const fix = uvToXY(FIXES.FATOR.u, FIXES.FATOR.v);
      const ac: Aircraft = {
        ...baseAircraft(VISITOR.callsign, VISITOR.spoken, VISITOR.type, "FS", norm360((Math.atan2(fix.x - pos.x, fix.y - pos.y) * 180) / Math.PI)),
        node: "", phase: "inbound", frequency: "approach", pos, ...VISITOR_ENTRY, altFt: VISITOR_ALT_FT, speedMs: 90 * KT, approachCleared: false, flight: { calls: [] },
      };
      aircraft[ac.id] = ac;
      say({ channel: "approach", from: ac.callsign, text: `Valley Approach, ${ac.spoken}, one zero miles north, two thousand five hundred, inbound for landing.`, aircraftId: ac.id });
    }
  }

  // Crossings: a light aircraft ten miles out asks to cross the Class D without landing.
  // These draws come from the seed and the tick, not the shared stream, so crossings never reshuffle the other traffic.
  const crossing = nextRandom((Math.imul(world.seed ?? 1, 2654435761) + tick) >>> 0);
  if (crossing.value < chance(profile.transitsPerHour) && !full()) {
    const here = aircraft[TRANSIT.callsign];
    const to = nextRandom(crossing.state).value < 0.5 ? "east" : "west";
    const { pos, headingDeg } = transitEntry(to);
    if ((!here || INACTIVE.includes(here.phase)) && clearOfTraffic(pos, TRANSIT_ALT_FT, Object.values(aircraft))) {
      const ac: Aircraft = {
        ...baseAircraft(TRANSIT.callsign, TRANSIT.spoken, TRANSIT.type, "FS", headingDeg),
        node: "", phase: "transit", frequency: "tower", pos, ...xyToUV(pos), altFt: TRANSIT_ALT_FT, speedMs: TRANSIT_KT * KT, transit: { to },
      };
      aircraft[ac.id] = ac;
      say({ channel: "tower", from: ac.callsign, text: `McAllen Tower, ${ac.spoken}, one zero miles ${to === "east" ? "west" : "east"}, two thousand, request transition ${to}bound through the class delta.`, aircraftId: ac.id });
    }
  }

  let nextRadioId = world.nextRadioId;
  const entries: RadioEntry[] = radio.map((r) => ({ id: nextRadioId++, ...r }));
  return {
    ...world,
    aircraft,
    radio: entries.length ? [...world.radio, ...entries] : world.radio,
    nextRadioId,
    rng,
    nextDirectorTick: tick + DIRECTOR_CHECK_TICKS,
  };
}

function gateIndex(node: string): number {
  const n = Number(node.replace("G", ""));
  return Number.isInteger(n) && n >= 1 && n <= GATE_COUNT ? n - 1 : 0;
}
