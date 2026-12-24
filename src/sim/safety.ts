// Runway occupancy and incidents. These are simplified game rules, not FAA separation minima.
// Nothing here blocks a clearance: the controller can create a conflict, and it is recorded
// when it actually happens (at the threshold, at brake release, or on contact).
import type { World, Aircraft, Incident, IncidentKind } from "./world";

const COLLISION_M = 40;
export const RECOVERY_TICKS = 1200; // disabled aircraft are removed after two minutes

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
