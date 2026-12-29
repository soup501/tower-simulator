// "Enter left/right base" is a visual entry to the pattern's base leg (plan 8.3), not an ILS intercept.
import { describe, it, expect } from "vitest";
import { createWorld, step, type World, type Aircraft } from "./world";
import { interpret } from "../radio/interpret";
import { uvToXY } from "../airport/kmfe";
import { THRESHOLD_U } from "../airport/procedures";
import { NM } from "./flight";

// Inbound jet at (u, v) in NM from the runway midpoint frame, with the given heading and speed.
function inbound(uNM: number, vNM: number, headingDeg: number, altFt: number, speedKt: number, landingCleared = false): World {
  const w0 = createWorld("arrival");
  const u = THRESHOLD_U + uNM * NM;
  const v = vNM * NM;
  const ac: Aircraft = {
    ...w0.aircraft.AAL2448,
    phase: "inbound",
    altFt,
    pos: uvToXY(u, v),
    u,
    v,
    headingDeg,
    speedMs: speedKt * 0.514444,
    landingCleared,
    approachCleared: false,
    flight: { calls: [] },
  };
  return { ...w0, aircraft: { AAL2448: ac } };
}

// Runs the aircraft until it leaves the pattern and approach, or the step limit; returns its final phase.
function run(w0: World, steps: number): { phase: string; w: World } {
  let w = w0;
  for (let t = 0; t < steps; t++) {
    w = step(w);
    const a = w.aircraft.AAL2448;
    if (a.phase === "landing" || a.phase === "go_around" || a.phase === "gone") break;
  }
  return { phase: w.aircraft.AAL2448.phase, w };
}

describe("enter base entry", () => {
  const cases: [string, number, number, number, number, number, "left" | "right"][] = [
    // name, u NM, v NM, heading, altitude, knots, side
    ["12 NM straight out, left", -12, 0, 140, 4000, 180, "left"],
    ["8 NM straight out, left", -8, 0, 140, 3000, 180, "left"],
    ["5 NM, left", -5, 0, 140, 2000, 130, "left"],
    ["north at 8 NM, left", -8, 9, 200, 4000, 210, "left"],
    ["abeam left, close", 0, 6, 320, 2000, 180, "left"],
    ["12 NM straight out, right", -12, 0, 140, 4000, 180, "right"],
  ];
  for (const [name, un, vn, hdg, alt, kt, side] of cases) {
    it(`${name} lands after entering base`, () => {
      let w = inbound(un, vn, hdg, alt, kt);
      w = interpret(w, `American 2448, enter ${side} base runway 14`, "AAL2448").world;
      w = interpret(w, "American 2448, cleared to land runway 14", "AAL2448").world;
      expect(run(w, 9000).phase).toBe("landing");
    });
  }

  it("an aircraft not cleared to land goes around, not onto the runway", () => {
    let w = inbound(-8, 9, 200, 4000, 210);
    w = interpret(w, "American 2448, enter left base runway 14", "AAL2448").world;
    expect(run(w, 9000).phase).toBe("go_around");
  });

  it("a new heading instruction cancels the base entry", () => {
    let w = inbound(-12, 0, 140, 4000, 180);
    w = interpret(w, "American 2448, enter left base runway 14", "AAL2448").world;
    w = interpret(w, "American 2448, turn right heading 090", "AAL2448").world;
    expect(w.aircraft.AAL2448.flight?.baseTo).toBeUndefined();
  });
});

describe("no vectors call after an ILS clearance", () => {
  it("an aircraft cleared for the ILS does not ask for vectors during the quiet period", () => {
    let w = inbound(-22, 0, 140, 4000, 180);
    w = interpret(w, "American 2448, cleared ILS runway 14", "AAL2448").world;
    for (let t = 0; t < 1000; t++) w = step(w);
    expect(w.radio.some((r) => r.text.includes("ready for vectors"))).toBe(false);
  });
});
