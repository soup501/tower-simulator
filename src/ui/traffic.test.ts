import { describe, it, expect } from "vitest";
import type { World, Aircraft } from "../sim/world";
import { activeAircraft, nextActiveAircraft, isGone, waitingCalls, statusText, sampleInstruction, FLIGHT_INFO, UNKNOWN_FLIGHT_INFO } from "./traffic";
import { FLIGHT_COLOR, AIRCRAFT_PALETTE } from "./theme";
import { createWorld } from "../sim/world";
import { interpret } from "../radio/interpret";
import { normalize, parseStandard } from "../radio/rules";
import { parseAir } from "../radio/air";
import { uvToXY } from "../airport/kmfe";
import { THRESHOLD_U } from "../airport/procedures";
import { NM, KT } from "../sim/flight";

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

describe("gone aircraft helpers", () => {
  it("isGone is true only for the gone phase", () => {
    expect(isGone(ac("A", "gone"))).toBe(true);
    expect(isGone(ac("A", "airborne"))).toBe(false);
  });

  it("activeAircraft drops gone aircraft and keeps the rest in order", () => {
    const w = world([ac("A", "parked"), ac("B", "gone"), ac("C", "airborne")]);
    expect(Object.keys(activeAircraft(w))).toEqual(["A", "C"]);
  });

  it("nextActiveAircraft returns the next aircraft still in the area, wrapping", () => {
    const w = world([ac("A", "gone"), ac("B", "gone"), ac("C", "parked"), ac("D", "gone")]);
    expect(nextActiveAircraft(w, "B")).toBe("C");
    expect(nextActiveAircraft(w, "D")).toBe("C");
    expect(nextActiveAircraft(w, "C")).toBe("");
  });

  it("nextActiveAircraft returns empty when no aircraft is left", () => {
    const w = world([ac("A", "gone"), ac("B", "gone")]);
    expect(nextActiveAircraft(w, "A")).toBe("");
  });

  it("waitingCalls ignores gone aircraft", () => {
    const w = world([
      { ...ac("A", "ready_to_taxi") },
      { ...ac("B", "ready_to_taxi") },
    ]);
    w.aircraft.B = { ...w.aircraft.B, phase: "gone" };
    expect(waitingCalls(w).map((c) => c.id)).toEqual(["A"]);
  });
});

describe("aircraft colours and details", () => {
  it("every aircraft in the busy scenario has a colour and flight info", () => {
    const w = createWorld("busy");
    for (const id of Object.keys(w.aircraft)) {
      expect(FLIGHT_COLOR[id]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(FLIGHT_INFO[id]).toBeDefined();
      expect(FLIGHT_INFO[id].route).not.toBe(UNKNOWN_FLIGHT_INFO.route);
    }
  });

  it("the original three keep their colours", () => {
    expect(FLIGHT_COLOR.UAL1234).toBe("#135895");
    expect(FLIGHT_COLOR.AAL2448).toBe("#963e59");
    expect(FLIGHT_COLOR.N123AB).toBe("#5b4b9c");
  });

  it("an unknown id gets the fallback info and a palette colour without throwing", () => {
    expect(FLIGHT_INFO["ZZZ999"]).toEqual(UNKNOWN_FLIGHT_INFO);
    expect(() => FLIGHT_INFO["AAL1522-2"].route).not.toThrow();
    expect(AIRCRAFT_PALETTE).toContain(FLIGHT_COLOR["ZZZ999"]);
    expect(FLIGHT_COLOR["ZZZ999"]).toBe(FLIGHT_COLOR["ZZZ999"]);
  });
});

// A flying aircraft in the given state, placed in a valid world. Keyed by its id (default N123AB).
function flying(patch: Partial<Aircraft>): { w: World; id: string } {
  const base = createWorld("ga");
  const id = patch.id ?? "N123AB";
  const a = { ...base.aircraft.N123AB, id, callsign: id, type: "C172", ...patch } as Aircraft;
  return { w: { ...base, aircraft: { [id]: a } }, id };
}

describe("status text for the approach and pattern phases", () => {
  it("inbound shows heading and altitude", () => {
    const { w } = flying({ phase: "inbound", headingDeg: 220, altFt: 2000 });
    expect(statusText(w.aircraft.N123AB)).toBe("Inbound · heading 220 · 2,000 ft");
  });

  it("an established inbound or final reads ILS 14 established", () => {
    const inbound = flying({ phase: "inbound", flight: { calls: [], established: true } }).w.aircraft.N123AB;
    expect(statusText(inbound)).toBe("ILS 14 · established");
    const final = flying({ phase: "final", landingCleared: false, flight: { calls: [], established: true } }).w.aircraft.N123AB;
    expect(statusText(final)).toBe("ILS 14 · established");
  });

  it("pattern legs name the side", () => {
    const pattern = (leg: "downwind" | "base") => flying({ phase: "pattern", pattern: { side: "left", leg, remaining: 0, reported: [] } }).w.aircraft.N123AB;
    expect(statusText(pattern("downwind"))).toBe("Left downwind");
    expect(statusText(pattern("base"))).toBe("Left base");
  });

  it("a cleared touch-and-go is shown on the leg", () => {
    const a = flying({
      phase: "pattern",
      landingCleared: true,
      landingType: "touch_and_go",
      pattern: { side: "left", leg: "base", remaining: 0, reported: [] },
    }).w.aircraft.N123AB;
    expect(statusText(a)).toBe("Left base · cleared touch-and-go");
  });
});

// Placements for the sample tests: an arrival on the approach and an aircraft on the left pattern.
const inboundAt = {
  pos: uvToXY(THRESHOLD_U - 10 * NM, 2.5 * NM), u: THRESHOLD_U - 10 * NM, v: 2.5 * NM,
  headingDeg: 220, speedMs: 210 * KT, altFt: 2500, id: "UAL1234", type: "B737", spoken: "United twelve thirty-four",
};
const circuitAt = {
  pos: uvToXY(-300, 1000), u: -300, v: 1000, headingDeg: 180, speedMs: 70 * KT, altFt: 1200,
};

const REFUSAL = /^(Unable|Not understood|Which aircraft)|not an aircraft you are controlling|does not apply/;

describe("sample instructions for the new phases", () => {
  const cases: [string, Partial<Aircraft>][] = [
    // inbound 10 NM out, 2.5 NM northeast of the centerline (plan 9.5 at 110 s)
    ["inbound, not yet cleared", { ...inboundAt, phase: "inbound", approachCleared: false }],
    ["inbound, cleared for the approach", { ...inboundAt, phase: "inbound", approachCleared: true }],
    ["pattern, not cleared to land", { ...circuitAt, phase: "pattern", landingCleared: false, pattern: { side: "left", leg: "downwind", remaining: 0, reported: [] } }],
    ["pattern, cleared to land", { ...circuitAt, phase: "pattern", landingCleared: true, landingType: "touch_and_go", pattern: { side: "left", leg: "base", remaining: 0, reported: [] } }],
  ];
  for (const [name, patch] of cases) {
    it(`${name}: the sample is accepted by interpret`, () => {
      const { w, id } = flying(patch);
      const sample = sampleInstruction(w, id);
      expect(sample).not.toBe("");
      // Standard phrases parse as ok, airborne and approach phrases as air (see interpret).
      const parsed = parseStandard(sample);
      const airborne = parseAir(normalize(sample).body, true) !== null;
      expect(parsed.status === "ok" || parsed.status === "air" || airborne).toBe(true);
      // An accepted instruction reads back; a refusal starts with "Unable", "Not understood" or names the wrong aircraft.
      const r = interpret(w, sample, id);
      expect({ sample, refused: REFUSAL.test(r.message) ? r.message : "" }).toEqual({ sample, refused: "" });
    });
  }
});
