import { describe, it, expect } from "vitest";
import type { World, Aircraft } from "../sim/world";
import { activeAircraft, goneCount } from "./traffic";

function ac(id: string, phase: Aircraft["phase"]): Aircraft {
  return { id, phase, pendingRequest: false } as unknown as Aircraft;
}

function world(list: Aircraft[]): World {
  return {
    tick: 0,
    aircraft: Object.fromEntries(list.map((a) => [a.id, a])),
    radio: [],
    nextRadioId: 1,
    incidents: [],
  } as unknown as World;
}

describe("end-of-shift summary data", () => {
  it("lists only aircraft still on the field", () => {
    const w = world([ac("A", "parked"), ac("B", "gone"), ac("C", "airborne"), ac("D", "gone")]);
    expect(Object.keys(activeAircraft(w))).toEqual(["A", "C"]);
  });

  it("counts gone aircraft as left the area", () => {
    const w = world([ac("A", "parked"), ac("B", "gone"), ac("C", "airborne"), ac("D", "gone")]);
    expect(goneCount(w)).toBe(2);
  });

  it("counts zero when no aircraft have left", () => {
    expect(goneCount(world([ac("A", "parked")]))).toBe(0);
  });
});
