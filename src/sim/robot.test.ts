import { describe, expect, it } from "vitest";
import { runRobotOnWorld, runRobotShift } from "./robot";
import { MAX_ACTIVE_SHIFT } from "./spawn";
import { createWorld, type Aircraft, type World } from "./world";

// A bare aircraft at a position, for the health-check tests. Every field the sim reads is set.
function aircraftAt(id: string, phase: Aircraft["phase"], pos: { x: number; y: number }, extra: Partial<Aircraft> = {}): Aircraft {
  return {
    id, callsign: id, spoken: id, type: "B737", phase, frequency: "ground",
    node: "", path: [], pos, u: 0, v: 0, headingDeg: 0, speedMs: 0, altFt: 107,
    authorizedCrossings: [], landingCleared: false, routeNames: [], ...extra,
  };
}

const REPORT_KEYS = [
  "scenario", "seed", "minutes", "calls", "longestGapMinutes", "aircraftSpawned", "spawnedIds", "maxActive", "lastPhases", "incidents",
  "incidentList", "stuck", "groundPairsCloser40m", "southOfField", "robot",
].sort();

describe("robot controller harness", () => {
  it("is deterministic: the same seed gives the same report", () => {
    const a = runRobotShift({ scenario: "shift", seed: 11, minutes: 15 });
    const b = runRobotShift({ scenario: "shift", seed: 11, minutes: 15 });
    expect(b).toEqual(a);
    const other = runRobotShift({ scenario: "shift", seed: 12, minutes: 15 });
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(a));
  });

  it("reports every field", () => {
    const r = runRobotShift({ scenario: "shift", seed: 1, minutes: 5 });
    expect(Object.keys(r).sort()).toEqual(REPORT_KEYS);
    expect(r.scenario).toBe("shift");
    expect(r.seed).toBe(1);
    expect(r.minutes).toBe(5);
    expect(r.calls.total).toBeGreaterThan(0);
    expect(r.calls.perMinute).toBeCloseTo(r.calls.total / 5, 1);
    expect(r.calls.byMinute).toHaveLength(5);
    expect(r.calls.byMinute.reduce((n, c) => n + c, 0)).toBe(r.calls.total);
    expect(r.longestGapMinutes).toBeGreaterThanOrEqual(0);
    expect(r.aircraftSpawned).toBeGreaterThan(0);
    expect(Object.keys(r.lastPhases)).toContain("UAL1234");
    expect(Object.keys(r.incidents).sort()).toEqual(
      ["collision", "go_around_traffic", "ground_conflict", "landing_occupied", "loss_of_separation", "mid_air", "takeoff_occupied"],
    );
    expect(Object.keys(r.robot).sort()).toEqual(["deleted", "instructions", "noRoute", "refused", "samples", "unableOrNotUnderstood"]);
    expect(r.robot.instructions).toBeGreaterThan(0);
  });

  it("flags an aircraft that cannot move", () => {
    // N123AB is held on the taxiway for the whole run. The robot never resumes a held aircraft, so it stays put.
    const w = createWorld("ga");
    const held: World = { ...w, aircraft: { N123AB: { ...w.aircraft.N123AB, phase: "taxiing", held: true, path: ["C2"] } } };
    const r = runRobotOnWorld(held, 22);
    expect(r.stuck).toHaveLength(1);
    expect(r.stuck[0]).toMatchObject({ id: "N123AB", phase: "taxiing" });
    expect(r.stuck[0].atMinute).toBeGreaterThanOrEqual(20);
    expect(r.lastPhases.N123AB).toBe("taxiing");
  });

  it("does not flag an aircraft parked at a gate for the same time", () => {
    const w = createWorld("ga");
    const parked: World = { ...w, aircraft: { N123AB: { ...w.aircraft.N123AB, phase: "parked", node: "G3" } } };
    expect(runRobotOnWorld(parked, 22).stuck).toEqual([]);
  });

  it("flags a flying aircraft more than 5 NM south of the field", () => {
    // Border proxy: the field is the map origin, and Mexico lies a few miles south of it.
    const NM = 1852;
    const w: World = {
      tick: 0,
      aircraft: { SOUTH1: aircraftAt("SOUTH1", "airborne", { x: 0, y: -10 * NM }, { type: "C172", speedMs: 50, headingDeg: 0, altFt: 2000 }) },
      radio: [],
      nextRadioId: 1,
      incidents: [],
    };
    const r = runRobotOnWorld(w, 0.2);
    expect(r.southOfField.map((s) => s.id)).toEqual(["SOUTH1"]);
    expect(r.southOfField[0].southNm).toBeGreaterThan(5);
  });

  it("flags two ground aircraft closer than 40 m", () => {
    const w: World = {
      tick: 0,
      aircraft: {
        AAA1: aircraftAt("AAA1", "holding_short", { x: 0, y: 0 }),
        AAA2: aircraftAt("AAA2", "holding_short", { x: 10, y: 0 }),
      },
      radio: [],
      nextRadioId: 1,
      incidents: [],
    };
    const r = runRobotOnWorld(w, 0.05);
    expect(r.groundPairsCloser40m.map((p) => [p.a, p.b])).toEqual([["AAA1", "AAA2"]]);
    expect(r.groundPairsCloser40m[0].metres).toBeLessThan(40);
  });

  it("the shift scenario has no collisions, no refused robot calls and no ground conflicts", () => {
    for (const seed of [1, 2, 3]) {
      const r = runRobotShift({ scenario: "shift", seed, minutes: 120 });
      expect(r.incidentList).toEqual([]);
      expect(r.groundPairsCloser40m).toEqual([]);
      expect(r.robot.refused).toBe(0);
      expect(r.robot.unableOrNotUnderstood).toBe(0);
      expect(r.robot.noRoute).toEqual([]);
    }
  });
});

// Shift health for the three planned shifts (plan section 7): seeds 1 to 10, two simulated hours each. Taxiing aircraft
// can deadlock; the robot clears each one by hand with "#delete", as a player does.
describe.each(["quiet", "training", "rush"] as const)("%s shift", (scenario) => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("seed %i stays healthy for 2 simulated hours", (seed) => {
    const r = runRobotShift({ scenario, seed, minutes: 120 });
    expect(r.longestGapMinutes).toBeLessThan(10);     // no 10-minute stretch without a call or a new aircraft
    expect(r.stuck).toEqual([]);                      // no aircraft without progress for 20 minutes
    expect(r.groundPairsCloser40m.filter((p) => p.metres < 10)).toEqual([]); // no ground pair closer than 10 m
    expect(r.southOfField).toEqual([]);               // nothing flying south of the field past 5 NM
    expect(r.incidents.collision).toBe(0);
    expect(r.incidents.mid_air).toBe(0);
    expect(r.robot.deleted.length).toBe(r.incidents.ground_conflict); // every deadlock was cleared, and nothing else was removed
    expect(r.robot.deleted.length).toBeLessThanOrEqual(6);            // and they stay occasional
    expect(r.robot.refused).toBe(0);
    expect(r.robot.unableOrNotUnderstood).toBe(0);
    expect(r.robot.noRoute).toEqual([]);
    expect(r.maxActive).toBeLessThanOrEqual(MAX_ACTIVE_SHIFT); // the most aircraft present at once
  });
});
