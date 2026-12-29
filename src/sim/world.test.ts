import { describe, it, expect } from "vitest";
import { createWorld, step, THRESHOLD_U, SHORT_FINAL_U, type World } from "./world";
import { handleTyped } from "../radio/commands";

// Advance until the predicate holds or the tick budget runs out.
function until(w: World, pred: (w: World) => boolean, max = 6000): World {
  let x = w;
  for (let i = 0; i < max && !pred(x); i++) x = step(x);
  return x;
}
const phaseOf = (w: World, id = "UAL1234") => w.aircraft[id].phase;
const say = (w: World, ch: "ground" | "tower", t: string) => handleTyped(w, ch, t);

function toHoldShort14(): World {
  let w = createWorld("departure");
  w = say(w, "ground", "push and start approved, expect runway 14").world;
  w = until(w, (x) => phaseOf(x) === "ready_to_taxi");
  w = say(w, "ground", "taxi to runway 14 via Alpha, hold short runway 14").world;
  return until(w, (x) => phaseOf(x) === "ready_for_departure");
}

describe("ground operations", () => {
  it("does not taxi before the pilot calls ready to taxi", () => {
    let w = say(createWorld(), "ground", "push and start approved, expect runway 14").world;
    expect(say(w, "ground", "taxi to runway 14 via Alpha, hold short runway 14").ok).toBe(false);
  });

  it("taxis a routed path to the runway 14 hold and waits for the ready-for-departure call", () => {
    const w = toHoldShort14();
    expect(phaseOf(w)).toBe("ready_for_departure");
    expect(w.aircraft.UAL1234.node).toBe("HOLD14");
    expect(w.radio.some((e) => e.text.includes("ready for departure"))).toBe(true);
  });

  it("refuses a route the taxiway graph cannot fly and says why", () => {
    let w = say(createWorld(), "ground", "push and start approved, expect runway 14").world;
    w = until(w, (x) => phaseOf(x) === "ready_to_taxi");
    const r = say(w, "ground", "taxi to runway 14 via Echo, hold short runway 14");
    expect(r.ok).toBe(false);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Unable");
    expect(phaseOf(r.world)).toBe("ready_to_taxi");
  });

  it("stops a GA aircraft short of runway 18 on C2 until it is cleared across", () => {
    let w = createWorld("ga");
    w = say(w, "ground", "taxi to runway 14 via Charlie two, Charlie, Alpha, hold short runway 14").world;
    w = until(w, (x) => phaseOf(x, "N123AB") === "crossing_hold");
    expect(w.radio.some((e) => e.text.includes("holding short runway one eight at Charlie two"))).toBe(true);
    expect(say(w, "ground", "cross runway 14 at Charlie two").ok).toBe(false);
    w = say(w, "ground", "cross runway 18 at Charlie two").world;
    w = until(w, (x) => phaseOf(x, "N123AB") === "ready_for_departure", 8000);
    expect(w.aircraft.N123AB.node).toBe("HOLD14");
  });

  it("accepts a crossing clearance inside the taxi instruction and reads it back", () => {
    const r = say(createWorld("ga"), "ground", "taxi to runway 14 via delta, alpha, cross runway 36, hold short runway 14");
    expect(r.ok).toBe(true);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("cross runway three six");
    const w = until(r.world, (x) => phaseOf(x, "N123AB") === "ready_for_departure", 8000);
    expect(w.aircraft.N123AB.node).toBe("HOLD14");
  });

  it("refuses runway 18 for the scheduled airline", () => {
    let w = say(createWorld(), "ground", "push and start approved").world;
    w = until(w, (x) => phaseOf(x) === "ready_to_taxi");
    expect(say(w, "ground", "taxi to runway 18 via Alpha, Charlie, hold short runway 18").ok).toBe(false);
  });
});

describe("takeoff", () => {
  it("does not roll without a takeoff clearance; line up and wait is optional", () => {
    let w = toHoldShort14();
    w = say(w, "tower", "line up and wait runway 14").world;
    expect(phaseOf(w)).toBe("lined_up");
    w = until(w, () => false, 2000);
    expect(phaseOf(w)).toBe("lined_up");
    expect(w.aircraft.UAL1234.speedMs).toBe(0);
    expect(w.aircraft.UAL1234.u).toBeCloseTo(THRESHOLD_U);
  });

  it("takes off from the holding point with a takeoff clearance and no line up", () => {
    let w = toHoldShort14();
    const r = say(w, "tower", "cleared for takeoff runway 14");
    expect(r.ok).toBe(true);
    w = until(r.world, (x) => phaseOf(x) === "airborne", 4000);
    expect(phaseOf(w)).toBe("airborne");
  });
});

describe("flight school Cessna", () => {
  it("starts at the flight school and takes off slower and shorter than the jet", () => {
    let w = createWorld("ga");
    expect(w.aircraft.N123AB.node).toBe("FS");
    w = say(w, "ground", "taxi to runway 14 via delta, alpha, cross runway 18, hold short runway 14").world;
    w = until(w, (x) => phaseOf(x, "N123AB") === "ready_for_departure", 8000);
    w = say(w, "tower", "runway 14 cleared for takeoff").world;
    w = until(w, (x) => phaseOf(x, "N123AB") === "airborne", 4000);
    expect(phaseOf(w, "N123AB")).toBe("airborne");
    expect(w.aircraft.N123AB.speedMs).toBeLessThan(40);
    expect(w.aircraft.N123AB.u - THRESHOLD_U).toBeLessThan(420);
  });
});

describe("arrival demo", () => {
  it("goes around at the decision point without a landing clearance, then comes back", () => {
    let w = createWorld("arrival");
    w = until(w, (x) => x.aircraft.AAL2448.phase === "go_around", 800);
    expect(w.aircraft.AAL2448.phase).toBe("go_around");
    expect(w.incidents).toHaveLength(0);
    w = until(w, (x) => x.aircraft.AAL2448.phase === "final", 6000);
    expect(say(w, "tower", "cleared to land runway 14").ok).toBe(true);
  });

  it("lands on the cleared runway, exits to taxiway A and reports clear", () => {
    let w = createWorld("arrival");
    w = say(w, "tower", "cleared to land runway 14").world;
    expect(w.aircraft.AAL2448.landingCleared).toBe(true);
    w = until(w, (x) => x.aircraft.AAL2448.phase === "vacated", 6000);
    expect(w.aircraft.AAL2448.phase).toBe("vacated");
    expect(w.radio.some((e) => e.text.includes("clear of runway one four"))).toBe(true);
  });

  it("rejects a landing clearance for a departure", () => {
    const r = say(createWorld("departure"), "tower", "cleared to land runway 14");
    expect(r.ok).toBe(false);
  });
});

describe("shared desk", () => {
  it("does not guess between two aircraft on a frequency; a selection or callsign resolves it", () => {
    const w = createWorld("shift");
    const cmd = "push and start approved";
    expect(handleTyped(w, "ground", cmd).ok).toBe(false);
    expect(handleTyped(w, "ground", cmd, "UAL1234").ok).toBe(true);
    expect(handleTyped(w, "ground", "United 1234, " + cmd, "N123AB").ok).toBe(true);
  });

  it("accepts pushback approved as well as push and start approved", () => {
    const w = createWorld("departure");
    expect(say(w, "ground", "united 1234 pushback approved, expect runway 14").ok).toBe(true);
  });
});

// Arrival cleared to land with the airline already holding short of the same runway.
function bothInPlay(): World {
  const dep = toHoldShort14();
  const arr = createWorld("arrival");
  const w = { ...dep, aircraft: { ...dep.aircraft, ...arr.aircraft } };
  return say(w, "tower", "American 2448, cleared to land runway 14").world;
}
const arrivalAt = (u: number) => (w: World) => w.aircraft.AAL2448.u >= u;

describe("runway safety", () => {
  it("sends the arrival around when the runway is occupied at the decision point, and records it", () => {
    let w = say(bothInPlay(), "tower", "United 1234, line up and wait runway 14").world;
    w = until(w, (x) => x.aircraft.AAL2448.phase !== "final", 800);
    expect(w.aircraft.AAL2448.phase).toBe("go_around");
    expect(w.incidents.map((i) => i.kind)).toEqual(["go_around_traffic"]);
  });

  it("records an incursion when a late clearance puts traffic on the runway", () => {
    let w = until(bothInPlay(), arrivalAt(SHORT_FINAL_U + 20));
    w = say(w, "tower", "United 1234, line up and wait runway 14").world;
    w = until(w, (x) => x.aircraft.AAL2448.phase !== "final", 200);
    expect(w.incidents[0].kind).toBe("landing_occupied");
  });

  it("records nothing when the departure is gone before the arrival gets there", () => {
    let w = say(bothInPlay(), "tower", "United 1234, cleared for takeoff runway 14").world;
    // a departure holds the runway for about 76 s, so give the arrival a longer final
    w = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, u: THRESHOLD_U - 8000 } } };
    w = until(w, (x) => x.aircraft.AAL2448.phase === "vacated", 3000);
    expect(w.aircraft.UAL1234.phase).toBe("airborne");
    expect(w.incidents).toHaveLength(0);
  });

  it("records a collision, then removes the aircraft and reopens the runway", () => {
    let w = toHoldShort14();
    const ga = createWorld("ga").aircraft.N123AB;
    const UAL = w.aircraft.UAL1234;
    w = { ...w, aircraft: { ...w.aircraft, N123AB: { ...ga, phase: "ready_for_departure", frequency: "tower", node: UAL.node, pos: UAL.pos } } };
    w = say(w, "tower", "United 1234, line up and wait runway 14").world;
    w = say(w, "tower", "Skyhawk, line up and wait runway 14").world;
    w = until(w, (x) => x.incidents.length > 0, 600);
    expect(w.incidents[0].kind).toBe("collision");
    w = until(w, (x) => x.aircraft.UAL1234.phase === "removed", 1500);
    expect(w.aircraft.N123AB.phase).toBe("removed");
  });

  it("rejects a takeoff at low speed and lets the aircraft taxi back", () => {
    let w = say(toHoldShort14(), "tower", "cleared for takeoff runway 14").world;
    w = until(w, (x) => x.aircraft.UAL1234.speedMs > 20 && x.aircraft.UAL1234.path.length === 0);
    const r = say(w, "tower", "cancel takeoff clearance");
    expect(r.ok).toBe(true);
    w = until(r.world, (x) => phaseOf(x) === "ready_to_taxi", 3000);
    expect(say(w, "ground", "taxi to runway 14 via Alpha, hold short runway 14").ok).toBe(true);
  });

  it("will not stop a jet that is already too fast", () => {
    let w = say(toHoldShort14(), "tower", "cleared for takeoff runway 14").world;
    w = until(w, (x) => x.aircraft.UAL1234.speedMs > 60 && x.aircraft.UAL1234.path.length === 0);
    expect(say(w, "tower", "cancel takeoff clearance").ok).toBe(false);
  });

  it("obeys a controller go around", () => {
    const r = say(createWorld("arrival"), "tower", "go around");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.phase).toBe("go_around");
  });
});

describe("flight model", () => {
  it("a departure climbs on runway heading and is gone once it is more than 20 NM out", () => {
    let w = toHoldShort14();
    w = say(w, "tower", "cleared for takeoff runway 14").world;
    w = until(w, (x) => phaseOf(x) === "airborne", 4000);
    w = until(w, (x) => phaseOf(x) === "gone", 30000);
    expect(phaseOf(w)).toBe("gone");
    expect(Math.hypot(w.aircraft.UAL1234.pos.x, w.aircraft.UAL1234.pos.y)).toBeGreaterThan(20 * 1852);
    expect(w.aircraft.UAL1234.altFt).toBeGreaterThan(2900);
  });

  it("a Skyhawk eases to about 65 kt on final and holds it", () => {
    let w = createWorld("arrival");
    const ac = { ...w.aircraft.AAL2448, type: "C172", speedMs: 90 * 0.514444 };
    w = { ...w, aircraft: { AAL2448: ac } };
    w = until(w, (x) => Math.abs(x.aircraft.AAL2448.speedMs / 0.514444 - 65) < 0.5, 600);
    expect(w.aircraft.AAL2448.phase).toBe("final");
    expect(w.aircraft.AAL2448.speedMs / 0.514444).toBeCloseTo(65, 0);
    for (let i = 0; i < 200; i++) w = step(w);
    expect(w.aircraft.AAL2448.phase).toBe("final");
    expect(w.aircraft.AAL2448.speedMs / 0.514444).toBeCloseTo(65, 0);
  });
});
