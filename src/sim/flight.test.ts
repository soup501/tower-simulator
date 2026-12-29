import { describe, it, expect } from "vitest";
import { fly, angleDiff, norm360, magToTrue, trueToMag, glideFt, KT, type FlightState, type Targets } from "./flight";
import { perfFor } from "./perf";
import { uvToXY, xyToUV } from "../airport/kmfe";

const DT = 0.1;
const start = (headingDeg = 0, speedKt = 100, altFt = 1000): FlightState => ({ x: 0, y: 0, headingDeg, speedKt, altFt });

// Runs the model for n ticks and returns every intermediate state.
function run(s0: FlightState, t: Targets, type: string, n: number): FlightState[] {
  const p = perfFor(type);
  const out: FlightState[] = [];
  let s = s0;
  for (let i = 0; i < n; i++) {
    s = fly(s, t, p, DT);
    out.push(s);
  }
  return out;
}

describe("flight limits", () => {
  for (const type of ["B737", "C172"]) {
    it(`${type}: turn rate, climb rate and speed change never exceed the limits`, () => {
      const p = perfFor(type);
      const states = run(start(0, 60, 500), { headingDeg: 180, speedKt: 250, altFt: 9000 }, type, 600);
      let prev = start(0, 60, 500);
      for (const s of states) {
        expect(Math.abs(angleDiff(s.headingDeg, prev.headingDeg))).toBeLessThanOrEqual(p.turnDps * DT + 1e-9);
        expect(s.altFt - prev.altFt).toBeLessThanOrEqual((p.climbFpm * DT) / 60 + 1e-9);
        expect(Math.abs(s.speedKt - prev.speedKt)).toBeLessThanOrEqual(p.accelKts * DT + 1e-9);
        prev = s;
      }
    });

    it(`${type}: descent rate never exceeds the limit`, () => {
      const p = perfFor(type);
      const states = run(start(0, 100, 5000), { headingDeg: 0, speedKt: 100, altFt: 0 }, type, 600);
      let prev = start(0, 100, 5000);
      for (const s of states) {
        expect(prev.altFt - s.altFt).toBeLessThanOrEqual((p.descentFpm * DT) / 60 + 1e-9);
        prev = s;
      }
    });
  }
});

describe("turning", () => {
  it("'turn left' from 180 to 220 goes the long way round", () => {
    const states = run(start(180, 100), { headingDeg: 220, speedKt: 100, altFt: 1000, turn: "left" }, "B737", 1500);
    const headings = states.map((s) => s.headingDeg);
    // passes 90 on the way round: a left turn from 180 decreases through 90 and 0
    expect(headings.some((h) => Math.abs(h - 90) < 3)).toBe(true);
    expect(headings.some((h) => h > 200 && h < 300)).toBe(true);
    expect(Math.abs(angleDiff(220, headings[headings.length - 1]))).toBeLessThan(1);
  });

  it("turning through north works in both directions", () => {
    const right = run(start(350, 100), { headingDeg: 10, speedKt: 100, altFt: 1000 }, "B737", 400);
    expect(right.map((s) => s.headingDeg).some((h) => h < 2 || h > 358)).toBe(true);
    expect(Math.abs(angleDiff(10, right[right.length - 1].headingDeg))).toBeLessThan(1);

    const left = run(start(10, 100), { headingDeg: 350, speedKt: 100, altFt: 1000 }, "B737", 400);
    expect(left.map((s) => s.headingDeg).some((h) => h < 2 || h > 358)).toBe(true);
    expect(Math.abs(angleDiff(350, left[left.length - 1].headingDeg))).toBeLessThan(1);
  });

  it("norm360 and angleDiff give the shortest signed turn", () => {
    expect(norm360(-10)).toBe(350);
    expect(angleDiff(350, 10)).toBe(-20);
    expect(angleDiff(10, 350)).toBe(20);
  });
});

describe("magnetic and true headings", () => {
  it("magnetic and true conversions reverse each other", () => {
    for (const h of [0, 1, 90, 137, 179.5, 270, 359.9]) {
      expect(trueToMag(magToTrue(h))).toBeCloseTo(h, 9);
      expect(magToTrue(trueToMag(h))).toBeCloseTo(h, 9);
    }
    expect(magToTrue(137)).toBeCloseTo(140.6, 9);
  });
});

describe("runway frame", () => {
  it("xyToUV(uvToXY(u, v)) returns the input", () => {
    for (const [u, v] of [[-1085, 0], [0, 500], [1200, -300], [-3700, 2200]]) {
      const back = xyToUV(uvToXY(u, v));
      expect(back.u).toBeCloseTo(u, 6);
      expect(back.v).toBeCloseTo(v, 6);
    }
  });
});

describe("glide path", () => {
  it("is field elevation at the threshold and about 3 degrees above it", () => {
    expect(glideFt(0)).toBeCloseTo(107, 6);
    // 3 degrees over 1 NM is about 318 ft
    expect(glideFt(1852) - 107).toBeCloseTo(318, -1);
  });
});

describe("speed constant", () => {
  it("knots convert to meters per second", () => {
    expect(100 * KT).toBeCloseTo(51.44, 1);
  });
});
