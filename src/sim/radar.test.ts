import { describe, it, expect } from "vitest";
import { dangers } from "./radar";
import { createWorld } from "./world";
import { KT, NM } from "./flight";
import type { Aircraft } from "./world";

// A flying aircraft at (x, y) metres, with a heading and speed.
function plane(id: string, x: number, y: number, headingDeg: number, knots: number, altFt: number, type = "E175"): Aircraft {
  const base = createWorld("ga").aircraft.N123AB;
  return { ...base, id, callsign: id, spoken: id, type, phase: "airborne", pos: { x, y }, u: 0, v: 0, headingDeg, speedMs: knots * KT, altFt };
}
const world = (...list: Aircraft[]) => Object.fromEntries(list.map((a) => [a.id, a]));

describe("danger radar", () => {
  it("warns when two flying aircraft are inside 3 NM and 1,000 ft now", () => {
    const d = dangers(world(plane("A", 0, 0, 0, 100, 2000), plane("B", 2 * NM, 0, 0, 100, 2500)));
    expect(d).toHaveLength(1);
    expect(d[0].kind).toBe("too_close");
    expect(d[0].nm).toBeCloseTo(2, 5);
  });

  it("no warning when the pair is close horizontally but 1,000 ft or more apart", () => {
    expect(dangers(world(plane("A", 0, 0, 0, 100, 2000), plane("B", 1 * NM, 0, 0, 100, 3000)))).toEqual([]);
  });

  it("warns on a collision course: head-on at 8 NM, closing at 300 kt, meets inside the 90 s window", () => {
    // 150 kt each way: they meet in about 96 s, so at 90 s they are still 0.5 NM apart
    const d = dangers(world(plane("A", 0, 0, 0, 150, 3000), plane("B", 0, 8 * NM, 180, 150, 3000)));
    expect(d).toHaveLength(1);
    expect(d[0].kind).toBe("collision_course");
    expect(d[0].nm).toBeLessThan(1.5);
    expect(d[0].inSeconds).toBeGreaterThan(0);
    expect(d[0].inSeconds).toBeLessThanOrEqual(90);
  });

  it("no warning head-on at 16 NM: they are still 8.5 NM apart at the end of the 90 s window", () => {
    expect(dangers(world(plane("A", 0, 0, 0, 150, 3000), plane("B", 0, 16 * NM, 180, 150, 3000)))).toEqual([]);
  });

  it("no warning for a crossing pair that stays 3 NM apart within 90 s", () => {
    // A flies north at 120 kt. B, 3 NM east and 6 NM north, flies west at 120 kt: at 90 s they are 3 NM apart
    expect(dangers(world(plane("A", 0, 0, 0, 120, 3000), plane("B", 3 * NM, 6 * NM, 270, 120, 3000)))).toEqual([]);
  });

  it("no warning for aircraft on the ground, or a pair at different altitudes that converge", () => {
    const ground = { ...plane("G", 0, 0, 0, 0, 107), phase: "parked" as const };
    expect(dangers(world(ground, plane("A", 0, 1 * NM, 180, 100, 3000)))).toEqual([]);
    // head-on but 2,000 ft apart: the vertical test is current altitude, so it is not a warning
    expect(dangers(world(plane("A", 0, 0, 0, 120, 3000), plane("B", 0, 4 * NM, 180, 120, 5000)))).toEqual([]);
  });

  it("one entry per pair, sorted ids, and too close is not also a collision course", () => {
    const d = dangers(world(plane("Z", 0, 0, 0, 120, 3000), plane("B", 0, 2 * NM, 180, 120, 3000)));
    expect(d).toHaveLength(1);
    expect(d[0].a).toBe("B");
    expect(d[0].b).toBe("Z");
    expect(d[0].kind).toBe("too_close");
  });
});
