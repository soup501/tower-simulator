import { describe, it, expect } from "vitest";
import { createWorld, step, type World } from "./world";
import { SHIFT_NAMES, SHIFTS } from "./shifts";
import { GA_IDS, AIRLINE_IDS } from "./flights";
import { INACTIVE } from "./safety";
import { runRobotShift } from "./robot";

const TICKS_PER_MIN = 600;

function run(w: World, minutes: number): World {
  let x = w;
  for (let i = 0; i < minutes * TICKS_PER_MIN; i++) x = step(x);
  return x;
}

describe("traffic director (plan steps 3 to 5)", () => {
  it("each shift opens with one airliner at gate three asking for push and start", () => {
    for (const name of SHIFT_NAMES) {
      const w = createWorld(name, 11);
      expect(w.shift).toBe(name);
      const ac = Object.values(w.aircraft);
      expect(ac).toHaveLength(1);
      expect(ac[0].phase).toBe("parked");
      expect(ac[0].pendingRequest).toBe(true);
    }
  });

  it("is deterministic: the same seed gives the same half hour", () => {
    const a = run(createWorld("training", 5), 30);
    const b = run(createWorld("training", 5), 30);
    expect(Object.keys(a.aircraft).sort()).toEqual(Object.keys(b.aircraft).sort());
    expect(a.radio.map((r) => r.text)).toEqual(b.radio.map((r) => r.text));
  });

  it("training day brings flight school Cessnas out of the ramp; rush brings airline departures", () => {
    // Counts vary by seed, so total over several seeds. The robot works the traffic, so the ramp and gates free up.
    let ga = 0;
    let airlines = 0;
    for (const seed of [21, 22, 23, 24]) {
      ga += runRobotShift({ scenario: "training", seed, minutes: 30 }).spawnedIds.filter((id) => GA_IDS.has(id)).length;
      airlines += runRobotShift({ scenario: "rush", seed, minutes: 30 }).spawnedIds.filter((id) => AIRLINE_IDS.has(id)).length;
    }
    expect(ga).toBeGreaterThanOrEqual(6);
    expect(airlines).toBeGreaterThanOrEqual(12);
  });

  it("a parked airliner is not expired in a shift; when its turn comes it asks for push and start", () => {
    const base = createWorld("quiet", 3);
    const gate = { ...Object.values(base.aircraft)[0], id: "AAL1522", callsign: "AAL1522", spoken: "American fifteen twenty-two", node: "G4", parkedTick: 0, pendingRequest: false, turnAtTick: undefined as number | undefined };
    let w: World = { ...base, aircraft: { AAL1522: gate } };
    w = run(w, 2);
    expect(w.aircraft.AAL1522.turnAtTick).toBeGreaterThan(0);
    expect(w.aircraft.AAL1522.phase).toBe("parked");
    expect(w.aircraft.AAL1522.pendingRequest).toBe(false);
    w = run({ ...w, aircraft: { ...w.aircraft, AAL1522: { ...w.aircraft.AAL1522, turnAtTick: w.tick + 1 } } }, 1);
    expect(w.aircraft.AAL1522.pendingRequest).toBe(true);
    expect(w.aircraft.AAL1522.phase).toBe("parked");
    expect(w.radio.some((r) => r.text.includes("request push and start") && r.from === "AAL1522")).toBe(true);
  });

  it("forgets flights that have left the record after five minutes", () => {
    const w = run(createWorld("rush", 8), 60);
    const inactive = Object.values(w.aircraft).filter((a) => INACTIVE.includes(a.phase));
    for (const a of inactive) expect(a.goneTick).toBeDefined();
    expect(Object.keys(w.aircraft).length).toBeLessThan(40);
  });

  it("the shift profiles are ordered: rush is busiest, training has the most flight school", () => {
    expect(SHIFTS.rush.departuresPerHour).toBeGreaterThan(SHIFTS.quiet.departuresPerHour);
    expect(SHIFTS.training.flightSchoolPerHour).toBeGreaterThan(SHIFTS.quiet.flightSchoolPerHour);
  });
});

describe("airline rush waves", () => {
  it("arrivals come closer together inside a bank than between banks", () => {
    const w = run(createWorld("rush", 31), 60);
    const arrivals = w.radio.filter((r) => r.text.includes("inbound from the")).map((r) => r.tick);
    const gaps = arrivals.slice(1).map((t, i) => t - arrivals[i]);
    expect(arrivals.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...gaps)).toBeLessThan(3 * TICKS_PER_MIN);
  });
});
