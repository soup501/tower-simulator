import { describe, it, expect } from "vitest";
import { createWorld, step, type World, type Aircraft } from "../sim/world";
import { interpret } from "./interpret";
import { KT, NM } from "../sim/flight";
import { uvToXY } from "../airport/kmfe";

// A light aircraft flying at (u, v) metres in the runway frame.
function flying(w: World, u: number, v: number, altFt = 2000, heading = 180): World {
  const p = uvToXY(u, v);
  const ac: Aircraft = { ...w.aircraft.N123AB, phase: "airborne", frequency: "tower", pos: p, u, v, altFt, headingDeg: heading, speedMs: 100 * KT, pattern: undefined, target: undefined };
  return { ...w, aircraft: { N123AB: ac } };
}

describe("step 1: wording and flying fixes", () => {
  it("'make left closed traffic' is understood and the aircraft joins the downwind", () => {
    const w = flying(createWorld("ga"), -7000, 7500);
    const r = interpret(w, "Skyhawk one two three alpha bravo, make left closed traffic", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.radio.some((m) => m.text.includes("Entering left downwind"))).toBe(true);
  });

  it("taxi to gate with no callsign spoken keeps the whole instruction, using the selected strip", () => {
    const w = createWorld("ga");
    const vacated = { ...w, aircraft: { N123AB: { ...w.aircraft.N123AB, phase: "vacated" as const, node: "A3J" as const } } };
    const r = interpret(vacated, "taxi to gate 2 via Alpha, Delta", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.phase).toBe("taxiing");
  });

  it("resume own navigation clears the controller's heading, and says so", () => {
    const w = flying(createWorld("ga"), -7000, 7500);
    const vectored = { ...w, aircraft: { N123AB: { ...w.aircraft.N123AB, target: { headingDeg: 90 } } } };
    const r = interpret(vectored, "Skyhawk one two three alpha bravo, resume own navigation", "N123AB");
    expect(r.world.aircraft.N123AB.target).toBeUndefined();
    expect(r.message).not.toContain("not simulated");
  });

  it("frequency change approved is read back, not reported as not simulated", () => {
    const w = flying(createWorld("ga"), -7000, 7500);
    const r = interpret(w, "Skyhawk one two three alpha bravo, frequency change approved", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Frequency change approved");
    expect(r.message).not.toContain("not simulated");
  });

  it("an airborne aircraft within 15 NM can enter a left base, and becomes an arrival", () => {
    const w = flying(createWorld("ga"), -14000, 8000);
    const r = interpret(w, "Skyhawk one two three alpha bravo, enter left base runway 14", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.phase).toBe("inbound");
    expect(r.world.aircraft.N123AB.flight?.base).toBe("left");
  });

  it("an airborne aircraft within 15 NM can make a straight-in approach, cleared for the approach", () => {
    const w = flying(createWorld("ga"), -14000, 8000);
    const r = interpret(w, "Skyhawk one two three alpha bravo, make straight in runway 14", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.phase).toBe("inbound");
    expect(r.world.aircraft.N123AB.approachCleared).toBe(true);
  });

  it("a base or straight-in beyond 15 NM is refused", () => {
    const w = flying(createWorld("ga"), -30000, 8000);
    expect(interpret(w, "Skyhawk one two three alpha bravo, enter left base runway 14", "N123AB").ok).toBe(false);
    expect(interpret(w, "Skyhawk one two three alpha bravo, make straight in runway 14", "N123AB").ok).toBe(false);
  });

  it("a departure with no instructions turns north-east after 3,000 ft and does not go south", () => {
    const w0 = createWorld("ga");
    let w: World = { ...w0, aircraft: { N123AB: { ...w0.aircraft.N123AB, phase: "airborne", pos: { x: 0, y: 0 }, u: 0, v: 0, headingDeg: 140, speedMs: 70, altFt: 107 } } };
    let lowest = 0;
    for (let t = 0; t < 20000 && w.aircraft.N123AB.phase === "airborne"; t++) {
      w = step(w);
      lowest = Math.min(lowest, w.aircraft.N123AB.pos.y);
    }
    expect(lowest).toBeGreaterThan(-2 * NM);
    expect(w.aircraft.N123AB.phase).toBe("gone");
  });
});
