import { describe, it, expect } from "vitest";
import { createWorld, step, goAround, THRESHOLD_U, SHORT_FINAL_U, type World, type Aircraft, type PatternState } from "./world";
import { RUNWAY_DIR, RUNWAY_14_32, uvToXY } from "../airport/kmfe";
import { KT, NM, norm360 } from "./flight";
import { runwayOccupants } from "./safety";
import { patternCallsDue, TOUCH_AND_GO_MS } from "./pattern";
import { perfFor } from "./perf";

const TICK = 0.1;
const COURSE = norm360((Math.atan2(RUNWAY_DIR.x, RUNWAY_DIR.y) * 180) / Math.PI);

type Leg = NonNullable<PatternState>["leg"];
interface LegEvent { seconds: number; u: number; v: number; altFt: number; speedKt: number }
type Timeline = Partial<Record<Leg | "final", LegEvent>>;

const until = (w: World, pred: (w: World) => boolean, max = 6000): World => {
  let x = w;
  for (let i = 0; i < max && !pred(x); i++) x = step(x);
  return x;
};

// A Skyhawk on the runway 14 roll with closed traffic approved, on the given side.
function skyhawkRolling(side: "left" | "right", pattern: Partial<PatternState> = {}): World {
  const ac = createWorld("ga").aircraft.N123AB;
  const dep: Aircraft = {
    ...ac,
    phase: "rolling",
    node: "HOLD14",
    path: [],
    u: THRESHOLD_U,
    v: 0,
    pos: uvToXY(THRESHOLD_U, 0),
    headingDeg: COURSE,
    speedMs: 0,
    altFt: 107,
    wantsClosedTraffic: true,
    pattern: { side, leg: "upwind", remaining: 0, reported: [], ...pattern },
  };
  return { ...createWorld("ga"), aircraft: { N123AB: dep } };
}

// Runs one aircraft and records when each leg starts, with the state at that moment. The clock starts
// at liftoff, or at the go-around when the aircraft starts in phase go_around.
function timeline(w0: World, id: string, max = 6000): Timeline {
  const out: Timeline = {};
  let w = w0;
  let last: string | undefined;
  let t0: number | undefined;
  for (let i = 0; i < max; i++) {
    const ac = w.aircraft[id];
    if (t0 === undefined && (ac.phase === "pattern" || ac.phase === "go_around")) t0 = w.tick;
    const leg = ac.phase === "final" ? "final" : ac.pattern?.leg;
    if (t0 !== undefined && leg && leg !== last) {
      const k = leg as keyof Timeline;
      if (!out[k]) out[k] = { seconds: (w.tick - t0) * TICK, u: ac.u, v: ac.v, altFt: ac.altFt, speedKt: ac.speedMs / KT };
      last = leg;
    }
    if (ac.phase === "final") break;
    w = step(w);
  }
  return out;
}

// Checks one leg's start time against an expected value within 10 percent.
const near = (actual: number | undefined, expected: number) => {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / expected).toBeLessThanOrEqual(0.1);
};

// A Skyhawk circuit after liftoff: crosswind 58 s, downwind 81 s, base 175 s at 772 ft, final 220 s.
describe("traffic pattern timings (8.2)", () => {
  it("Skyhawk, left traffic, within 10 percent", () => {
    const t = timeline(skyhawkRolling("left"), "N123AB");
    near(t.crosswind?.seconds, 58);
    near(t.downwind?.seconds, 81);
    near(t.base?.seconds, 175);
    near(t.final?.seconds, 220);
    near(t.base?.altFt, 772);
    near(t.final?.altFt, 317);
    near(t.final?.speedKt, 65);
    expect(Math.abs(t.final!.u + 1085 + 1221)).toBeLessThan(100); // 1,221 m out
  });

  it("Skyhawk, extended 2 NM: base 255 s, final 300 s", () => {
    const t = timeline(skyhawkRolling("left", { extend: true }), "N123AB");
    near(t.base?.seconds, 255);
    near(t.final?.seconds, 300);
    near(t.final?.altFt, 954);
    expect(Math.abs(t.final!.u + 1085 + 4925)).toBeLessThan(400); // 4,925 m out
  });

  it("Skyhawk, short approach: base 166 s, final 212 s", () => {
    const t = timeline(skyhawkRolling("left", { short: true }), "N123AB");
    near(t.base?.seconds, 166);
    near(t.final?.seconds, 212);
  });

  it("jet go-around: crosswind 34 s, downwind 68 s, base 175 s, final 259 s", () => {
    let w = until(createWorld("arrival"), (x) => x.aircraft.AAL2448.phase === "go_around", 800);
    const t = timeline(w, "AAL2448");
    near(t.crosswind?.seconds, 34);
    near(t.downwind?.seconds, 68);
    near(t.base?.seconds, 175);
    near(t.final?.seconds, 259);
    near(t.final?.altFt, 764);
    near(t.final?.speedKt, 130);
  });
});

describe("traffic pattern behaviour", () => {
  it("right traffic mirrors left traffic exactly", () => {
    const L = timeline(skyhawkRolling("left"), "N123AB");
    const R = timeline(skyhawkRolling("right"), "N123AB");
    for (const leg of ["crosswind", "downwind", "base", "final"] as const) {
      expect(R[leg]!.seconds).toBeCloseTo(L[leg]!.seconds, 6);
      expect(R[leg]!.altFt).toBeCloseTo(L[leg]!.altFt, 6);
      expect(R[leg]!.speedKt).toBeCloseTo(L[leg]!.speedKt, 6);
      expect(R[leg]!.v).toBeCloseTo(-L[leg]!.v, 3);
      expect(R[leg]!.u).toBeCloseTo(L[leg]!.u, 3);
    }
  });

  it("a Skyhawk with no landing clearance goes around on every circuit", () => {
    let w = until(createWorld("arrival"), (x) => x.aircraft.AAL2448.phase === "go_around", 800);
    let around = 1;
    for (let circuit = 0; circuit < 3; circuit++) {
      w = until(w, (x) => x.aircraft.AAL2448.phase === "final", 6000);
      expect(w.aircraft.AAL2448.phase).toBe("final");
      w = until(w, (x) => x.aircraft.AAL2448.phase === "go_around", 800);
      if (w.aircraft.AAL2448.phase === "go_around") around++;
    }
    expect(around).toBe(4);
    expect(w.incidents).toHaveLength(0);
  });

  it("touch-and-go occupies the runway until liftoff, and a jet arriving then goes around", () => {
    let w = createWorld("arrival");
    const sky: Aircraft = {
      ...w.aircraft.AAL2448,
      type: "C172",
      speedMs: 65 * KT,
      u: THRESHOLD_U - 300,
      pos: uvToXY(THRESHOLD_U - 300, 0),
      landingCleared: true,
      landingType: "touch_and_go",
      pattern: { side: "left", leg: "upwind", remaining: 1, reported: [] },
    };
    w = { ...w, aircraft: { N123AB: { ...sky, id: "N123AB", callsign: "N123AB" } } };
    w = until(w, (x) => x.aircraft.N123AB.phase === "landing", 800);
    // from touchdown until the aircraft lifts off again it is on the runway
    let sawRoll = false;
    for (let i = 0; i < 2000 && w.aircraft.N123AB.phase !== "pattern"; i++) {
      expect(runwayOccupants(w.aircraft).map((a) => a.id)).toContain("N123AB");
      if (w.aircraft.N123AB.phase === "rolling") sawRoll = true;
      w = step(w);
    }
    expect(sawRoll).toBe(true);
    expect(w.aircraft.N123AB.phase).toBe("pattern");
    expect(w.aircraft.N123AB.pattern!.remaining).toBe(0);

    // a jet on the approach while the Skyhawk is on the runway goes around
    const jet = createWorld("arrival").aircraft.AAL2448;
    const rolling = { ...w.aircraft.N123AB, phase: "rolling" as const, u: THRESHOLD_U + 100, pos: uvToXY(THRESHOLD_U + 100, 0), rollFromU: THRESHOLD_U + 50, pattern: { side: "left" as const, leg: "upwind" as const, remaining: 1, reported: [] } };
    const jetFinal = { ...jet, u: SHORT_FINAL_U - 3, pos: uvToXY(SHORT_FINAL_U - 3, 0), landingCleared: true, speedMs: 130 * KT };
    let t: World = { ...createWorld("arrival"), aircraft: { N123AB: rolling, AAL2448: jetFinal } };
    t = step(t);
    expect(t.aircraft.AAL2448.phase).toBe("go_around");
    expect(t.incidents.map((i) => i.kind)).toEqual(["go_around_traffic"]);
  });

  it("three touch-and-goes, then a full stop", () => {
    let w = createWorld("arrival");
    const sky: Aircraft = {
      ...w.aircraft.AAL2448,
      id: "N123AB",
      callsign: "N123AB",
      type: "C172",
      speedMs: 65 * KT,
      u: THRESHOLD_U - 300,
      pos: uvToXY(THRESHOLD_U - 300, 0),
      landingCleared: true,
      landingType: "touch_and_go",
      pattern: { side: "left", leg: "upwind", remaining: 3, reported: [] },
    };
    w = { ...w, aircraft: { N123AB: sky } };
    let landings = 0;
    let touchAndGos = 0;
    let prev = w.aircraft.N123AB.phase;
    for (let i = 0; i < 40000 && w.aircraft.N123AB.phase !== "vacated"; i++) {
      w = step(w);
      const ph = w.aircraft.N123AB.phase;
      if (ph === "landing" && prev !== "landing") landings++;
      if (ph === "pattern" && prev === "rolling") touchAndGos++;
      prev = ph;
    }
    expect(w.aircraft.N123AB.phase).toBe("vacated");
    expect(touchAndGos).toBe(3);
    expect(landings).toBe(4);
    expect(w.aircraft.N123AB.pattern!.remaining).toBe(0);
    expect(w.incidents).toHaveLength(0);
  });
});

// A Skyhawk taking off on the runway 14 roll with a second Skyhawk, LEAD, on final 8 NM out, so it stays
// more than 1.5 NM from the threshold for the length of each test.
function followWorld(): World {
  const w = skyhawkRolling("left");
  const ac = createWorld("ga").aircraft.N123AB;
  const lead: Aircraft = {
    ...ac,
    id: "LEAD",
    callsign: "LEAD",
    phase: "final",
    u: THRESHOLD_U - 15000,
    v: 0,
    pos: uvToXY(THRESHOLD_U - 15000, 0),
    headingDeg: COURSE,
    altFt: 3000,
    speedMs: 65 * KT,
  };
  return { ...w, aircraft: { ...w.aircraft, LEAD: lead } };
}

// Sets a field of the follower's pattern state.
function setPattern(w: World, id: string, patch: Partial<PatternState>): World {
  const ac = w.aircraft[id];
  return { ...w, aircraft: { ...w.aircraft, [id]: { ...ac, pattern: { ...ac.pattern!, ...patch } } } };
}

describe("following, extended downwind and touch-and-go options (8.5 to 8.7)", () => {
  it("a follower holds its base turn while the leader is still flying, and turns base once the leader has landed", () => {
    let w = until(followWorld(), (x) => x.aircraft.N123AB.pattern?.leg === "downwind");
    w = setPattern(w, "N123AB", { followId: "LEAD" });
    for (let i = 0; i < 2000; i++) {
      w = step(w);
      expect(w.aircraft.N123AB.pattern!.leg).not.toBe("base");
    }
    expect(w.aircraft.N123AB.pattern!.followId).toBe("LEAD");

    // the leader lands: the follower may turn base
    w = { ...w, aircraft: { ...w.aircraft, LEAD: { ...w.aircraft.LEAD, phase: "vacated" } } };
    w = until(w, (x) => x.aircraft.N123AB.pattern!.leg === "base", 400);
    expect(w.aircraft.N123AB.pattern!.leg).toBe("base");
    expect(w.aircraft.N123AB.pattern!.followId).toBeUndefined();
  });

  it("a leader that goes around ends the follow: the pilot extends downwind and calls it", () => {
    let w = until(followWorld(), (x) => x.aircraft.N123AB.pattern?.leg === "downwind");
    w = setPattern(w, "N123AB", { followId: "LEAD" });
    w = step(w);
    const lead = { ...w.aircraft.LEAD, phase: "go_around" as const, pattern: { side: "left" as const, leg: "upwind" as const, remaining: 0, reported: [] } };
    w = { ...w, aircraft: { ...w.aircraft, LEAD: lead } };
    w = step(w);
    const pat = w.aircraft.N123AB.pattern!;
    expect(pat.followId).toBeUndefined();
    expect(pat.extend).toBe(true);
    expect(pat.reported).toContain("traffic no longer in sight, continuing downwind");

    // and it stays on downwind until told to turn base
    for (let i = 0; i < 6000; i++) {
      w = step(w);
      expect(w.aircraft.N123AB.pattern!.leg).not.toBe("base");
    }
  });

  it("an extended downwind with the base turn held flies no base for 10 minutes, then turns when cleared", () => {
    // the flags are set once airborne, as the radio layer does: takeoff rebuilds the pattern state
    let w = until(skyhawkRolling("left"), (x) => x.aircraft.N123AB.phase === "pattern");
    w = setPattern(w, "N123AB", { extend: true, holdBase: true });
    for (let i = 0; i < 6000; i++) {
      w = step(w);
      expect(w.aircraft.N123AB.pattern!.leg).not.toBe("base");
    }
    // "turn base" clears the extension
    w = setPattern(w, "N123AB", { extend: false });
    w = until(w, (x) => x.aircraft.N123AB.pattern!.leg === "base", 400);
    expect(w.aircraft.N123AB.pattern!.leg).toBe("base");
  });

  it("an option clearance with one touch-and-go still wanted: one touch-and-go, then a full stop", () => {
    const w0 = createWorld("arrival");
    const sky: Aircraft = {
      ...w0.aircraft.AAL2448,
      id: "N123AB",
      callsign: "N123AB",
      type: "C172",
      speedMs: 65 * KT,
      u: THRESHOLD_U - 300,
      pos: uvToXY(THRESHOLD_U - 300, 0),
      landingCleared: true,
      landingType: "option",
      pattern: { side: "left", leg: "upwind", remaining: 1, reported: [] },
    };
    let w: World = { ...w0, aircraft: { N123AB: sky } };
    let landings = 0;
    let touchAndGos = 0;
    let prev = w.aircraft.N123AB.phase;
    for (let i = 0; i < 40000 && w.aircraft.N123AB.phase !== "vacated"; i++) {
      w = step(w);
      const ph = w.aircraft.N123AB.phase;
      if (ph === "landing" && prev !== "landing") landings++;
      if (ph === "pattern" && prev === "rolling") touchAndGos++;
      prev = ph;
    }
    expect(w.aircraft.N123AB.phase).toBe("vacated");
    expect(touchAndGos).toBe(1);
    expect(landings).toBe(2);
    expect(w.aircraft.N123AB.pattern!.remaining).toBe(0);
  });
});

// A Skyhawk on final-approach-free arrival setup: low on the runway with a landing clearance of the given type.
function skyhawkLanding(landingType: Aircraft["landingType"], remaining: number): World {
  const w = createWorld("arrival");
  const sky: Aircraft = {
    ...w.aircraft.AAL2448,
    id: "N123AB",
    callsign: "N123AB",
    type: "C172",
    speedMs: 65 * KT,
    u: THRESHOLD_U - 300,
    pos: uvToXY(THRESHOLD_U - 300, 0),
    landingCleared: true,
    landingType,
    pattern: { side: "left", leg: "upwind", remaining, reported: [] },
  };
  return { ...w, aircraft: { N123AB: sky } };
}

describe("touch-and-go countdown and landing type (8.7)", () => {
  it("remaining counts down one per circuit, and the last touch-and-go makes the next landing a full stop", () => {
    let w = skyhawkLanding("touch_and_go", 2);
    const remainingAtPattern: number[] = [];
    const typeAtLanding: string[] = [];
    let prev = w.aircraft.N123AB.phase;
    for (let i = 0; i < 40000 && w.aircraft.N123AB.phase !== "vacated"; i++) {
      w = step(w);
      const ac = w.aircraft.N123AB;
      if (ac.phase === "pattern" && prev === "rolling") remainingAtPattern.push(ac.pattern!.remaining);
      if (ac.phase === "landing" && prev !== "landing") typeAtLanding.push(ac.landingType ?? "none");
      prev = ac.phase;
    }
    expect(remainingAtPattern).toEqual([1, 0]);
    // two touch-and-goes, then the third landing is a full stop
    expect(typeAtLanding).toEqual(["touch_and_go", "touch_and_go", "land"]);
    expect(w.aircraft.N123AB.phase).toBe("vacated");
  });

  it("a touch-and-go powers up at 45 kt, within 8 seconds of touchdown", () => {
    let w = skyhawkLanding("touch_and_go", 1);
    w = until(w, (x) => x.aircraft.N123AB.phase === "landing", 800);
    const touchdown = w.tick;
    w = until(w, (x) => x.aircraft.N123AB.phase === "rolling", 2000);
    expect(w.aircraft.N123AB.phase).toBe("rolling");
    expect((w.tick - touchdown) * TICK).toBeLessThanOrEqual(8);
    w = until(w, (x) => x.aircraft.N123AB.phase === "pattern", 2000);
    expect(w.aircraft.N123AB.phase).toBe("pattern");
  });

  it("an option clearance with nothing left after the touch-and-go lands as a full stop", () => {
    let w = skyhawkLanding("option", 1);
    w = until(w, (x) => x.aircraft.N123AB.phase === "vacated", 40000);
    expect(w.aircraft.N123AB.landingType).toBe("land");
    expect(w.aircraft.N123AB.pattern!.remaining).toBe(0);
  });
});

describe("pilot calls (8.8)", () => {
  it("calls midfield downwind once per circuit, with the side and the touch-and-go", () => {
    let w = until(skyhawkRolling("left"), (x) => x.aircraft.N123AB.pattern?.leg === "downwind" && x.aircraft.N123AB.u <= 0, 6000);
    const pat = w.aircraft.N123AB.pattern!;
    expect(pat.reported).toContain("midfield left downwind runway one four, touch and go");
    expect(patternCallsDue(w.aircraft.N123AB)).toEqual([]);
    const count = (x: World) => x.aircraft.N123AB.pattern!.reported.filter((c) => c.startsWith("midfield")).length;
    expect(count(w)).toBe(1);
    // This aircraft has no landing clearance, so it goes around and starts a new circuit: the calls reset.
    // The rule is no duplicate call within a circuit.
    for (let i = 0; i < 1000; i++) { w = step(w); expect(count(w)).toBeLessThanOrEqual(1); }
  });

  it("the midfield call uses the right side when flying right traffic", () => {
    const w = until(skyhawkRolling("right"), (x) => x.aircraft.N123AB.pattern?.leg === "downwind" && x.aircraft.N123AB.u <= 0, 6000);
    expect(w.aircraft.N123AB.pattern!.reported).toContain("midfield right downwind runway one four, touch and go");
  });

  it("an extended downwind with no base call requests base 3 NM past the usual turn", () => {
    // roll() keeps extend but not holdBase, so the hold is set once airborne
    let w = until(skyhawkRolling("left"), (x) => x.aircraft.N123AB.phase === "pattern", 2000);
    w = setPattern(w, "N123AB", { extend: true, holdBase: true });
    w = until(w, (x) => x.aircraft.N123AB.pattern?.reported.includes("still on downwind, request base") === true, 9000);
    expect(w.aircraft.N123AB.pattern!.reported).toContain("still on downwind, request base");
    expect(w.aircraft.N123AB.pattern!.leg).toBe("downwind");
    for (let i = 0; i < 500; i++) w = step(w);
    expect(w.aircraft.N123AB.pattern!.reported.filter((c) => c === "still on downwind, request base")).toHaveLength(1);
  });

  it("turning final without a clearance calls the touch-and-go, once", () => {
    let w = until(skyhawkRolling("left"), (x) => x.aircraft.N123AB.pattern?.leg === "final_turn", 6000);
    expect(w.aircraft.N123AB.pattern!.reported).toContain("final runway one four, touch and go");
    for (let i = 0; i < 200; i++) w = step(w);
    expect(w.aircraft.N123AB.pattern!.reported.filter((c) => c.startsWith("final runway")).length).toBeLessThanOrEqual(1);
  });

  it("no final call when the aircraft is cleared to land", () => {
    const w0 = skyhawkRolling("left");
    const cleared = { ...w0, aircraft: { N123AB: { ...w0.aircraft.N123AB, landingCleared: true, landingType: "land" as const } } };
    const w = until(cleared, (x) => x.aircraft.N123AB.pattern?.leg === "final_turn", 6000);
    expect(w.aircraft.N123AB.pattern!.reported.some((c) => c.startsWith("final runway"))).toBe(false);
  });

  it("patternCallsDue reports a call that is due but not yet made, and nothing for a call already made", () => {
    const ac = { ...skyhawkRolling("left").aircraft.N123AB, u: -100, phase: "pattern" as const, pattern: { side: "left" as const, leg: "downwind" as const, remaining: 0, reported: [] } };
    expect(patternCallsDue(ac)).toEqual(["midfield left downwind runway one four, touch and go"]);
    const made = { ...ac, pattern: { ...ac.pattern, reported: ["midfield left downwind runway one four, touch and go"] } };
    expect(patternCallsDue(made)).toEqual([]);
  });
});

describe("closed traffic departure (8.3)", () => {
  it("an aircraft approved for closed traffic joins the pattern on upwind with its side at liftoff", () => {
    const w = until(skyhawkRolling("right"), (x) => x.aircraft.N123AB.phase === "pattern", 2000);
    expect(w.aircraft.N123AB.pattern!.leg).toBe("upwind");
    expect(w.aircraft.N123AB.pattern!.side).toBe("right");
  });

  it("without approval an aircraft departs as airborne", () => {
    const w0 = skyhawkRolling("left");
    const plain = { ...w0, aircraft: { N123AB: { ...w0.aircraft.N123AB, wantsClosedTraffic: false, pattern: undefined } } };
    const w = until(plain, (x) => x.aircraft.N123AB.phase === "airborne", 2000);
    expect(w.aircraft.N123AB.phase).toBe("airborne");
  });
});

describe("touch-and-go relaunch timer and circuit settings (8.7)", () => {
  // A Skyhawk on the runway after touchdown at the given speed, wanting one more touch-and-go.
  function landingAt(speedMs: number, pattern: Partial<PatternState> = {}): World {
    const w = createWorld("arrival");
    const sky: Aircraft = {
      ...w.aircraft.AAL2448,
      id: "N123AB",
      callsign: "N123AB",
      type: "C172",
      phase: "landing",
      landingCleared: true,
      landingType: "touch_and_go",
      speedMs,
      u: THRESHOLD_U + 100,
      pos: uvToXY(THRESHOLD_U + 100, 0),
      altFt: 107,
      pattern: { side: "left", leg: "upwind", remaining: 1, reported: [], ...pattern },
    };
    return { ...w, aircraft: { N123AB: sky } };
  }

  it("a slow touch-and-go (under 45 kt) relaunches within 8 seconds of touchdown", () => {
    let w = landingAt(20);
    let ticks = 0;
    while (w.aircraft.N123AB.phase !== "rolling" && ticks < 200) {
      w = step(w);
      ticks++;
    }
    expect(w.aircraft.N123AB.phase).toBe("rolling");
    expect(ticks * TICK).toBeLessThanOrEqual(8);
  });

  it("a touch-and-go still above 45 kt relaunches at 8 seconds, not later", () => {
    let w = landingAt(60);
    let ticks = 0;
    while (w.aircraft.N123AB.phase !== "rolling" && ticks < 200) {
      w = step(w);
      ticks++;
    }
    expect(w.aircraft.N123AB.phase).toBe("rolling");
    expect(ticks).toBeLessThanOrEqual(80);
    // the 8 second timer, not the 45 kt speed, caused the relaunch
    expect(w.aircraft.N123AB.speedMs).toBeGreaterThan(TOUCH_AND_GO_MS);
  });

  it("a touch-and-go keeps extend and holdBase through the relaunch and liftoff", () => {
    let w = until(landingAt(20, { extend: true, holdBase: true }), (x) => x.aircraft.N123AB.phase === "pattern", 2000);
    expect(w.aircraft.N123AB.phase).toBe("pattern");
    expect(w.aircraft.N123AB.pattern!.extend).toBe(true);
    expect(w.aircraft.N123AB.pattern!.holdBase).toBe(true);
  });

  it("a closed-traffic departure keeps extend and holdBase at liftoff", () => {
    const w = until(skyhawkRolling("left", { extend: true, holdBase: true }), (x) => x.aircraft.N123AB.phase === "pattern", 2000);
    expect(w.aircraft.N123AB.pattern!.leg).toBe("upwind");
    expect(w.aircraft.N123AB.pattern!.extend).toBe(true);
    expect(w.aircraft.N123AB.pattern!.holdBase).toBe(true);
  });
});

describe("airborne closed-traffic entry (8.3)", () => {
  // A Skyhawk airborne at runway-frame u (meters, east of the field is positive), on the left downwind side.
  function airborneOn(leg: PatternState["leg"], u: number): World {
    const w = createWorld("ga");
    const ac: Aircraft = {
      ...w.aircraft.N123AB,
      phase: "airborne",
      u,
      v: 1000,
      pos: uvToXY(u, 1000),
      headingDeg: norm360(COURSE + 180),
      speedMs: 80 * KT,
      altFt: 1000,
      wantsClosedTraffic: true,
      pattern: { side: "left", leg, remaining: 0, reported: [] },
    };
    return { ...w, aircraft: { N123AB: ac } };
  }

  it("an airborne aircraft within 6 NM with pattern.leg downwind becomes phase pattern and flies on", () => {
    // about 3.3 NM from the field, upwind of the base turn
    let w = step(airborneOn("downwind", 6000));
    expect(w.aircraft.N123AB.phase).toBe("pattern");
    expect(w.aircraft.N123AB.pattern!.leg).toBe("downwind");
    w = until(w, (x) => x.aircraft.N123AB.pattern?.leg === "base", 4000);
    expect(w.aircraft.N123AB.phase).toBe("pattern");
    expect(w.aircraft.N123AB.pattern!.leg).toBe("base");
  });

  it("an airborne aircraft 12 NM out with leg downwind flies to the entry point, then becomes pattern", () => {
    const entry = uvToXY(0, perfFor("C172").patternWidthM + 1500);
    const dist = (w: World) => Math.hypot(w.aircraft.N123AB.pos.x - entry.x, w.aircraft.N123AB.pos.y - entry.y);
    let w = airborneOn("downwind", 12 * NM);
    const d0 = dist(w);
    w = until(w, (x) => x.aircraft.N123AB.phase === "pattern", 3000);
    expect(w.aircraft.N123AB.phase).toBe("pattern");
    expect(w.aircraft.N123AB.pattern!.leg).toBe("downwind");
    expect(Math.hypot(w.aircraft.N123AB.pos.x, w.aircraft.N123AB.pos.y)).toBeLessThanOrEqual(6 * NM + 50);
    expect(dist(w)).toBeLessThan(d0);
  });

  it("an airborne aircraft more than 6 NM out stays airborne until it comes within range", () => {
    // about 6.5 NM from the field
    const w = step(airborneOn("downwind", 12000));
    expect(w.aircraft.N123AB.phase).toBe("airborne");
    expect(w.aircraft.N123AB.pattern!.leg).toBe("downwind");
  });
});

describe("closed traffic pending past the departure (8.3)", () => {
  // An airborne Skyhawk at the given distance past the runway 14/32 departure end, still waiting on the tower.
  const pendingAt = (pastM: number, patch: Partial<Aircraft> = {}): World => {
    const ac = createWorld("ga").aircraft.N123AB;
    const u = RUNWAY_14_32.lengthM / 2 + pastM;
    const dep: Aircraft = { ...ac, phase: "airborne", node: "HOLD14", path: [], u, v: 0, pos: uvToXY(u, 0), headingDeg: COURSE, speedMs: 40, altFt: 1000, closedTrafficRequested: "left", ...patch };
    return { ...createWorld("ga"), aircraft: { N123AB: dep } };
  };
  const timeoutLines = (w: World) => w.radio.filter((r) => r.text.includes("no closed traffic, continuing departure"));

  it("a pending aircraft past 2 NM is cleared and logged exactly once", () => {
    let w = pendingAt(2 * NM + 10);
    w = step(w);
    expect(w.aircraft.N123AB.closedTrafficRequested).toBeUndefined();
    expect(timeoutLines(w)).toHaveLength(1);
    expect(timeoutLines(w)[0]).toMatchObject({ channel: "tower", aircraftId: "N123AB" });
    expect(timeoutLines(w)[0].text).toContain("no closed traffic, continuing departure.");
    for (let i = 0; i < 20; i++) w = step(w);
    expect(timeoutLines(w)).toHaveLength(1);
  });

  it("a pending aircraft under 2 NM keeps the pending flag", () => {
    let w = pendingAt(2 * NM - 500);
    for (let i = 0; i < 5; i++) w = step(w);
    expect(w.aircraft.N123AB.closedTrafficRequested).toBe("left");
    expect(timeoutLines(w)).toHaveLength(0);
  });

  it("an aircraft with closed traffic approved is not logged", () => {
    let w = pendingAt(2 * NM + 10, { wantsClosedTraffic: true, pattern: { side: "left", leg: "upwind", remaining: 0, reported: [] } });
    for (let i = 0; i < 5; i++) w = step(w);
    expect(timeoutLines(w)).toHaveLength(0);
  });
});
