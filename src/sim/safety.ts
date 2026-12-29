// Runway occupancy and incidents. These are simplified game rules, not FAA separation minima.
// Nothing here blocks a clearance: the controller can create a conflict, and it is recorded
// when it actually happens (at the threshold, at brake release, or on contact).
import type { World, Aircraft, Incident, IncidentKind, Phase } from "./world";

const COLLISION_M = 40;
export const RECOVERY_TICKS = 1200; // disabled aircraft are removed after two minutes
const NM_M = 1852;
// Airborne separation (plan 11). Loss starts inside 3 NM and 1,000 ft; the pair clears only at 3.2 NM or 1,100 ft.
const SEP_NM = 3;
const SEP_CLEAR_NM = 3.2;
const SEP_FT = 1000;
const SEP_CLEAR_FT = 1100;
const MIDAIR_M = 150;
const MIDAIR_FT = 200;
const SEP_PHASES: Phase[] = ["inbound", "final"];
const FLYING: Phase[] = ["transit", "airborne", "inbound", "pattern", "final", "go_around"];
// Phases in which an aircraft still counts toward the traffic picture.
export const INACTIVE: Phase[] = ["gone", "removed"];

export const isFlying = (a: Aircraft): boolean => FLYING.includes(a.phase);
const horizM = (a: Aircraft, b: Aircraft): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
const pairKey = (a: string, b: string): string => [a, b].sort().join("|");
// Light aircraft and departures are not held to the 3 NM rule (plan 11).
const airline = (a: Aircraft): boolean => a.type !== "C172";

// On, or cleared past the hold line onto, runway 14/32.
export function onRunway(a: Aircraft): boolean {
  return ["lined_up", "rolling", "rejecting", "landing", "exiting", "disabled"].includes(a.phase);
}

export function runwayOccupants(aircraft: Record<string, Aircraft>, exceptId?: string): Aircraft[] {
  return Object.values(aircraft).filter((a) => a.id !== exceptId && onRunway(a));
}

const TITLES: Record<IncidentKind, string> = {
  go_around_traffic: "Go-around: runway occupied",
  landing_occupied: "Runway incursion: landing on an occupied runway",
  takeoff_occupied: "Runway incursion: takeoff on an occupied runway",
  collision: "Collision on runway 14/32",
  loss_of_separation: "Loss of separation: arrivals inside 3 NM and 1,000 ft",
  mid_air: "Mid-air collision",
  ground_conflict: "Ground conflict: aircraft cannot pass on the taxiway",
};

export function addIncident(w: World, kind: IncidentKind, aircraftIds: string[], detail: string): World {
  const incident: Incident = {
    id: w.incidents.length + 1,
    tick: w.tick,
    kind,
    title: TITLES[kind],
    aircraftIds,
    detail,
    radio: w.radio.filter((r) => r.aircraftId && aircraftIds.includes(r.aircraftId)).slice(-3),
  };
  return { ...w, incidents: [...w.incidents, incident] };
}

const describe = (list: Aircraft[]) => list.map((a) => `${a.id} (${a.phase.replace("_", " ")})`).join(", ");

// Threshold events, judged by comparing each aircraft before and after the tick.
export function checkRunwayEvents(before: World, after: World): World {
  let w = after;
  for (const a of Object.values(after.aircraft)) {
    const prev = before.aircraft[a.id];
    if (!prev) continue; // spawned this tick: no "before" entry
    const landed = prev.phase === "final" && a.phase === "landing";
    const startedRoll = a.phase === "rolling" && a.path.length === 0 && prev.speedMs === 0 && a.speedMs > 0;
    if (!landed && !startedRoll) continue;
    const others = runwayOccupants(after.aircraft, a.id);
    if (!others.length) continue;
    w = addIncident(
      w,
      landed ? "landing_occupied" : "takeoff_occupied",
      [a.id, ...others.map((o) => o.id)],
      `${a.id} ${landed ? "touched down" : "began its takeoff roll"} with ${describe(others)} on the runway.`,
    );
  }
  return w;
}

export function checkCollisions(w: World): World {
  let world = w;
  const list = runwayOccupants(w.aircraft);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = world.aircraft[list[i].id];
      const b = world.aircraft[list[j].id];
      if (a.phase === "disabled" && b.phase === "disabled") continue;
      if (a.speedMs === 0 && b.speedMs === 0) continue;
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) >= COLLISION_M) continue;
      const stop = (x: Aircraft): Aircraft => ({ ...x, phase: "disabled", speedMs: 0, path: [], disabledTick: x.disabledTick ?? w.tick });
      world = { ...world, aircraft: { ...world.aircraft, [a.id]: stop(a), [b.id]: stop(b) } };
      world = addIncident(world, "collision", [a.id, b.id], `${a.id} and ${b.id} made contact. The runway is blocked until they are removed.`);
    }
  }
  return world;
}

// Airborne separation (plan 11). Each pair is recorded once: it joins world.activePairs when it first loses
// separation, and leaves only when 3.2 NM or 1,100 ft is regained, or when one aircraft is gone or removed.
export function checkSeparation(w: World): World {
  let world = w;
  const ids = Object.keys(w.aircraft).sort();

  // Mid-air: two flying aircraft within 150 m and 200 ft. Both are removed.
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = world.aircraft[ids[i]];
      const b = world.aircraft[ids[j]];
      if (!isFlying(a) || !isFlying(b)) continue;
      if (horizM(a, b) >= MIDAIR_M || Math.abs(a.altFt - b.altFt) >= MIDAIR_FT) continue;
      const stop = (x: Aircraft): Aircraft => ({ ...x, phase: "removed", path: [], speedMs: 0 });
      world = { ...world, aircraft: { ...world.aircraft, [a.id]: stop(a), [b.id]: stop(b) } };
      world = addIncident(world, "mid_air", [a.id, b.id], `${a.id} and ${b.id} collided in the air. Both aircraft are removed.`);
    }
  }

  // Keep or clear the active pairs.
  const active = new Set<string>();
  for (const key of w.activePairs ?? []) {
    const [ia, ib] = key.split("|");
    const a = world.aircraft[ia];
    const b = world.aircraft[ib];
    if (!a || !b || INACTIVE.includes(a.phase) || INACTIVE.includes(b.phase)) continue;
    const regained = horizM(a, b) >= SEP_CLEAR_NM * NM_M || Math.abs(a.altFt - b.altFt) >= SEP_CLEAR_FT;
    if (!regained) active.add(key);
  }

  // New losses of separation between airline aircraft on the approach.
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = world.aircraft[ids[i]];
      const b = world.aircraft[ids[j]];
      if (!airline(a) || !airline(b)) continue;
      if (!SEP_PHASES.includes(a.phase) || !SEP_PHASES.includes(b.phase)) continue;
      const key = pairKey(a.id, b.id);
      if (active.has(key)) continue;
      const nm = horizM(a, b) / NM_M;
      const ft = Math.abs(a.altFt - b.altFt);
      if (nm >= SEP_NM || ft >= SEP_FT) continue;
      active.add(key);
      world = addIncident(
        world,
        "loss_of_separation",
        [a.id, b.id],
        `${a.id} and ${b.id} lost separation: ${nm.toFixed(1)} NM apart, ${Math.round(ft)} ft vertically.`,
      );
    }
  }
  return { ...world, activePairs: [...active].sort() };
}
