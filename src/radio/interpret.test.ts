import { describe, it, expect } from "vitest";
import { createWorld, step, type World } from "../sim/world";
import { interpret } from "./interpret";

const phase = (w: World, id = "UAL1234") => w.aircraft[id].phase;

describe("interpret", () => {
  it("applies a standard pushback clearance with a callsign spoken as digits", () => {
    const r = interpret(createWorld("departure"), "ground", "United 1234, pushback approved, expect runway 14");
    expect(r.ok).toBe(true);
    expect(phase(r.world)).toBe("pushing");
  });

  it("changes nothing when the instruction is reversed", () => {
    const w = createWorld("ga");
    const r = interpret(w, "ground", "Skyhawk one two three alpha bravo, do not cross runway 18", "N123AB");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Not understood");
  });

  it("does not approve pushback that was denied", () => {
    const w = createWorld("departure");
    const r = interpret(w, "ground", "United 1234, pushback not approved, stand by");
    expect(r.ok).toBe(false);
    expect(phase(r.world)).toBe("parked");
  });

  it("does not start a takeoff from an expectation", () => {
    let w = createWorld("departure");
    w = interpret(w, "ground", "pushback approved, expect runway 14").world;
    for (let i = 0; i < 400; i++) w = step(w);
    const r = interpret(w, "tower", "expect takeoff clearance runway 14 in two minutes", "UAL1234");
    expect(r.ok).toBe(false);
    expect(phase(r.world)).not.toBe("rolling");
  });
});
