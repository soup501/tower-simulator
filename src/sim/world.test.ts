import { describe, it, expect } from "vitest";
import { createWorld, step, THRESHOLD_U, type World } from "./world";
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
  it("holds on short final until the tower clears the landing", () => {
    let w = createWorld("arrival");
    w = until(w, () => false, 800);
    expect(w.aircraft.AAL2448.phase).toBe("final");
    expect(Math.abs(w.aircraft.AAL2448.u - (THRESHOLD_U - 315))).toBeLessThan(10);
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
});
