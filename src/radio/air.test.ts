import { HOLD_FOR_RUNWAY } from "../airport/kmfe";
// Typed airborne instructions (plan 15.2, "Instructions"): headings, altitudes, speeds, values, all-or-nothing,
// and the go-around exception. Pattern legs, ILS and missed approach are covered by later stages.
import { describe, it, expect } from "vitest";
import { createWorld, step, RUNWAY_HEADING, THRESHOLD_U, type World, type Aircraft } from "../sim/world";
import { uvToXY } from "../airport/kmfe";
import { NM } from "../sim/flight";
import { handleTyped } from "./commands";
import { interpret } from "./interpret";
import { normalize, parseStandard } from "./rules";
import { parseAir, refusal, applyAir, type AirInstruction } from "./air";
import { readbackOf } from "./readback";

const parts = (t: string) => parseAir(normalize(t).body);
const bare = (xs: AirInstruction[] | null) => xs?.map(({ source, ...rest }) => rest);

function until(w: World, pred: (w: World) => boolean, max = 6000): World {
  let x = w;
  for (let i = 0; i < max && !pred(x); i++) x = step(x);
  return x;
}

// A departure that has taken off and is climbing on runway heading.
function airborne(): World {
  let w = createWorld("departure");
  w = handleTyped(w, "ground", "push and start approved, expect runway 14").world;
  w = until(w, (x) => x.aircraft.UAL1234.phase === "ready_to_taxi");
  w = handleTyped(w, "ground", "taxi to runway 14 via Alpha, hold short runway 14").world;
  w = until(w, (x) => x.aircraft.UAL1234.phase === "ready_for_departure");
  w = handleTyped(w, "tower", "cleared for takeoff runway 14").world;
  return until(w, (x) => x.aircraft.UAL1234.phase === "airborne", 4000);
}

const UAL = "United 1234";
const AAL = "American 2448";

describe("headings", () => {
  it("reads turn, heading and the three digit value", () => {
    expect(bare(parts("turn left heading 180"))).toEqual([{ kind: "heading", mag: 180, turn: "left" }]);
    expect(bare(parts("fly heading 090"))).toEqual([{ kind: "heading", mag: 90, turn: undefined }]);
    expect(bare(parts("right heading 110"))).toEqual([{ kind: "heading", mag: 110, turn: "right" }]);
  });

  it.each([
    ["turn left heading 370", "that heading is not valid"],
    ["turn left heading 90", "that heading is not valid"],
    ["turn left 20", null],
  ])("refuses %s", (t, reason) => {
    const p = parts(t);
    if (reason === null) {
      expect(p).toBeNull();
    } else {
      expect(refusal(p![0], createWorld("departure").aircraft.UAL1234)).toBe(reason);
    }
  });

  it.each([
    ["000", true], ["001", true], ["360", true], ["370", false], ["90", false],
  ])("heading %s accepted: %s", (digits, ok) => {
    const ins = parts(`turn left heading ${digits}`)![0];
    expect(refusal(ins, createWorld("departure").aircraft.UAL1234) === null).toBe(ok);
  });

  it("turns toward the new heading and reads it back", () => {
    let w = airborne();
    const before = w.aircraft.UAL1234.headingDeg;
    const r = interpret(w, `${UAL}, turn right heading 180`, "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Right heading one eight zero, United twelve thirty-four.");
    w = until(r.world, (x) => Math.abs(x.aircraft.UAL1234.headingDeg - 180) < 2, 3000);
    expect(Math.abs(w.aircraft.UAL1234.headingDeg - 180)).toBeLessThan(2);
    expect(w.aircraft.UAL1234.headingDeg).toBeGreaterThan(before);
  });

  it("flies runway heading", () => {
    const r = interpret(airborne(), `${UAL}, fly runway heading`, "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.UAL1234.target?.headingDeg).toBeCloseTo(RUNWAY_HEADING, 5);
  });
});

describe("altitudes", () => {
  it.each([
    ["descend and maintain 2500", 2500],
    ["climb and maintain 4000", 4000],
    ["maintain 3000", 3000],
    ["descend and maintain 1500", 1500],
    ["climb and maintain 17000", 17000],
  ])("accepts %s", (t, feet) => {
    const p = parts(t);
    expect(bare(p)).toEqual([expect.objectContaining({ kind: "altitude", feet })]);
    expect(refusal(p![0], createWorld("departure").aircraft.UAL1234)).toBeNull();
  });

  it.each([
    "maintain 180", "descend and maintain 2050", "climb and maintain 20000", "climb and maintain 1400", "climb and maintain 17100",
  ])("refuses %s", (t) => {
    const p = parts(t);
    expect(p).not.toBeNull();
    expect(refusal(p![0], createWorld("departure").aircraft.UAL1234)).toBe("that altitude is not available");
  });

  it("sets the altitude and reads it back in groups", () => {
    // Changed from "descend": the aircraft is below 2,500, and a descent to a higher altitude is refused (plan 9.6).
    const r = interpret(airborne(), `${UAL}, climb and maintain 2500`, "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Climb and maintain two thousand five hundred, United twelve thirty-four.");
    expect(r.world.aircraft.UAL1234.target?.altFt).toBe(2500);
  });

  it("maintain 180 is refused and changes nothing", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, maintain 180`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, that altitude is not available, United twelve thirty-four.");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });
});

describe("speeds", () => {
  it("accepts jet speeds between 130 and 250 knots and refuses the rest", () => {
    const jet = createWorld("departure").aircraft.UAL1234;
    const ok = parts("reduce speed to 170")![0];
    expect(refusal(ok, jet)).toBeNull();
    expect(refusal(parts("reduce speed to 130")![0], jet)).toBeNull();
    expect(refusal(parts("maintain 250 knots")![0], jet)).toBeNull();
    expect(refusal(parts("reduce speed to 129")![0], jet)).not.toBeNull();
    expect(refusal(parts("increase speed to 251")![0], jet)).not.toBeNull();
  });

  it("accepts Skyhawk speeds between 60 and 110 knots only", () => {
    const sky = createWorld("ga").aircraft.N123AB;
    expect(sky.type).toBe("C172");
    expect(refusal(parts("reduce speed to 90")![0], sky)).toBeNull();
    expect(refusal(parts("reduce speed to 60")![0], sky)).toBeNull();
    expect(refusal(parts("reduce speed to 170")![0], sky)).not.toBeNull();
  });

  it("maintain 170 knots is a speed, not an altitude", () => {
    expect(bare(parts("maintain 170 knots"))).toEqual([{ kind: "speed", value: 170, verb: "maintain" }]);
  });

  it("sets the speed and reads it back digit by digit", () => {
    const r = interpret(airborne(), `${UAL}, reduce speed to 170`, "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Reduce speed to one seven zero, United twelve thirty-four.");
    expect(r.world.aircraft.UAL1234.target?.speedKt).toBe(170);
  });
});

describe("combined transmissions", () => {
  it("commas, then, and no separator give the same instructions", () => {
    const a = bare(parts("turn left heading 180, descend and maintain 2000"));
    expect(bare(parts("turn left heading 180 then descend and maintain 2000"))).toEqual(a);
    expect(bare(parts("turn left heading 180 descend and maintain 2000"))).toEqual(a);
    expect(a).toEqual([
      { kind: "heading", mag: 180, turn: "left" },
      { kind: "altitude", feet: 2000, verb: "descend" },
    ]);
  });

  it("reordered clauses give the same set of instructions", () => {
    const a = bare(parts("turn left heading 180, descend and maintain 2000"))!;
    const b = bare(parts("descend and maintain 2000, turn left heading 180"))!;
    expect([...b].sort((x, y) => x.kind.localeCompare(y.kind))).toEqual([...a].sort((x, y) => x.kind.localeCompare(y.kind)));
  });

  it("a descend and climb word is not split from its maintain", () => {
    expect(parts("descend and maintain 2000")).toHaveLength(1);
    expect(parts("climb and maintain 3000")).toHaveLength(1);
  });

  it("two headings, or a heading and a runway heading, conflict and parse to nothing", () => {
    expect(parts("turn left heading 180, turn right heading 090")).toBeNull();
    expect(parts("turn left heading 180, fly runway heading")).toBeNull();
  });

  it("a part that is not understood refuses the whole transmission", () => {
    expect(parts("turn left heading 180, cleared for")).toBeNull();
    expect(parts("turn left heading 180, sanca")).toBeNull();
  });

  it("pattern, ILS and missed approach phrases stay on the existing path", () => {
    expect(bare(parts("turn base"))).toEqual([{ kind: "turn_base" }]);
    expect(bare(parts("go around, make left traffic"))).toEqual([{ kind: "go_around" }, { kind: "traffic_side", side: "left" }]);
    expect(parts("turn left heading 180, cleared ILS runway 14 approach")).toBeNull();
  });

  it("nothing in a transmission with a conflict or an unknown part changes the aircraft", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, turn left heading 180, turn right heading 090`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("all or nothing: one impossible clause leaves the aircraft deeply equal to before", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, turn left heading 180, climb and maintain 20000`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, that altitude is not available, United twelve thirty-four.");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("all or nothing: a good heading is applied only when every part is", () => {
    const w = airborne();
    // "climb" rather than "descend": the aircraft is below 2,000 ft and a descent to a higher altitude is refused.
    const r = interpret(w, `${UAL}, turn left heading 180, climb and maintain 2000`, "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Left heading one eight zero, climb and maintain two thousand, United twelve thirty-four.");
    expect(r.world.aircraft.UAL1234.target).toEqual(expect.objectContaining({ altFt: 2000 }));
  });

  it("the readback of one part is plain text", () => {
    expect(readbackOf({ kind: "speed", value: 170, verb: "maintain" })).toBe("maintain one seven zero knots");
  });
});

describe("go-around exception (plan 7.6 and problem 3)", () => {
  const finalWorld = () => createWorld("arrival");

  it("'go around, fly runway heading' goes around and flies runway heading", () => {
    const r = interpret(finalWorld(), `${AAL}, go around, fly runway heading`, "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Going around, fly runway heading, American twenty-four forty-eight.");
    const ac = r.world.aircraft.AAL2448;
    expect(ac.phase).toBe("go_around");
    expect(ac.landingCleared).toBe(false);
    let w = r.world;
    const alt = ac.altFt;
    w = until(w, () => false, 1200);
    expect(w.aircraft.AAL2448.phase).toBe("go_around");
    expect(w.aircraft.AAL2448.altFt).toBeGreaterThan(alt);
    expect(Math.abs(w.aircraft.AAL2448.headingDeg - RUNWAY_HEADING)).toBeLessThan(2);
  });

  it("an extra part that is not understood is reported and the go-around still happens", () => {
    const r = interpret(finalWorld(), `${AAL}, go around, fly direct sanca`, "AAL2448");
    expect(r.world.aircraft.AAL2448.phase).toBe("go_around");
    expect(r.message).toBe("Going around, unable fly direct sanca, American twenty-four forty-eight.");
  });

  it("an extra part that is impossible is reported and the go-around still happens", () => {
    const r = interpret(finalWorld(), `${AAL}, go around, climb and maintain 20000`, "AAL2448");
    expect(r.world.aircraft.AAL2448.phase).toBe("go_around");
    expect(r.message).toBe("Going around, unable climb and maintain 20000, American twenty-four forty-eight.");
  });

  it("a contradiction refuses everything, and the aircraft keeps its approach", () => {
    const w = finalWorld();
    const r = interpret(w, `${AAL}, go around due to traffic, disregard, cleared to land runway 14`, "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("'do not go around' never goes around", () => {
    const w = finalWorld();
    const r = interpret(w, `${AAL}, do not go around`, "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("a go-around with a heading is refused when the aircraft is not on final", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, go around, fly runway heading`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft.UAL1234.phase).toBe("airborne");
  });
});

describe("approach phrases (plan 7.2, 7.7, 9.6)", () => {
  const approach = (t: string) => bare(parseAir(normalize(t).body, true)) ?? null;

  it("reads each approach phrase only in approach mode", () => {
    expect(approach("cleared ILS runway 14 approach")).toEqual([{ kind: "cleared_ils" }]);
    expect(approach("intercept the localizer")).toEqual([{ kind: "intercept_localizer" }]);
    expect(approach("cancel approach clearance")).toEqual([{ kind: "cancel_approach" }]);
    expect(approach("execute missed approach")).toEqual([{ kind: "missed_approach" }]);
    expect(approach("direct FATOR")).toEqual([{ kind: "direct", fix: "FATOR" }]);
    expect(approach("cleared direct missi")).toEqual([{ kind: "direct", fix: "MISSI" }]);
    expect(approach("direct lobic")).toEqual([{ kind: "direct", fix: "LOBIC" }]);
    expect(parseAir(normalize("cleared ILS runway 14 approach").body)).toBeNull();
    expect(parseAir(normalize("direct FATOR").body)).toBeNull();
  });

  it("reads a mixed transmission and keeps the order", () => {
    expect(approach("turn left heading 165, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170")).toEqual([
      { kind: "heading", mag: 165, turn: "left" },
      { kind: "altitude", feet: 2000, verb: "maintain", untilEstablished: true },
      { kind: "cleared_ils" },
      { kind: "speed", value: 170, verb: "reduce" },
    ]);
  });

  it("refuses an unknown fix, another runway, and a negated clearance", () => {
    expect(approach("direct gashs")).toBeNull();
    expect(approach("cleared ILS runway 32 approach")).toBeNull();
    expect(approach("turn left heading 165, not cleared ILS runway 14 approach")).toBeNull();
    expect(approach("do not execute missed approach")).toBeNull();
  });

  it("a go-around with a contradiction is still refused in approach mode", () => {
    expect(approach("go around, cleared ILS runway 14 approach")).toBeNull();
  });

  it("the readbacks of the approach phrases", () => {
    expect(readbackOf({ kind: "cleared_ils" })).toBe("cleared ILS runway one four approach");
    expect(readbackOf({ kind: "intercept_localizer" })).toBe("intercept the localizer");
    expect(readbackOf({ kind: "cancel_approach" })).toBe("cancel approach clearance");
    expect(readbackOf({ kind: "missed_approach" })).toBe("execute missed approach");
    expect(readbackOf({ kind: "direct", fix: "FATOR" })).toBe("direct FATOR");
    expect(readbackOf({ kind: "altitude", feet: 2000, verb: "maintain", untilEstablished: true })).toBe("maintain two thousand until established");
  });

  it("the minimum vectoring altitude is refused only while inbound", () => {
    // Above 2,000 ft, so that a descent to 2,000 is not a climb (plan 9.6).
    const inbound = { ...createWorld("arrival").aircraft.AAL2448, phase: "inbound" as const, altFt: 3000 };
    const ins = { kind: "altitude" as const, feet: 1500, verb: "descend" as const };
    expect(refusal(ins, inbound)).toBe("minimum vectoring altitude is two thousand");
    expect(refusal({ ...ins, feet: 2000 }, inbound)).toBeNull();
    expect(refusal(ins, createWorld("departure").aircraft.UAL1234)).toBeNull();
  });

  it("an approach phrase is refused for an aircraft that is not inbound", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, cleared ILS runway 14 approach`, "UAL1234");
    expect(r.ok).toBe(false);
    const d = interpret(w, `${UAL}, direct FATOR`, "UAL1234");
    expect(d.ok).toBe(false);
    expect(d.message).toBe("Unable, you are not inbound, United twelve thirty-four.");
    expect(d.world.aircraft).toEqual(w.aircraft);
  });
});

// ---- Traffic pattern, landing types, following traffic, approach gaps (plan 8.5 to 8.7, 9.6) ----

const SKY = "Skyhawk one two three alpha bravo";
const sky = (w: World, text: string) => interpret(w, `${SKY}, ${text}`, "N123AB");
// followId is stored on the pattern by air.ts; the sim's PatternState type does not declare it yet.
const followOf = (w: World) => (w.aircraft.N123AB.pattern as { followId?: string } | undefined)?.followId;
type Leg = NonNullable<Aircraft["pattern"]>["leg"];

// A Skyhawk flying the left circuit on the given leg, at runway-frame position (u, v).
function skyPattern(leg: Leg, u: number, v: number, pat: Partial<NonNullable<Aircraft["pattern"]>> = {}): World {
  const w = createWorld("ga"); // the Skyhawk is in the general aviation scenario
  const ac: Aircraft = { ...w.aircraft.N123AB, phase: "pattern", pattern: { side: "left", leg, remaining: 0, reported: [], ...pat }, pos: uvToXY(u, v), u, v, altFt: 1200 };
  return { ...w, aircraft: { ...w.aircraft, N123AB: ac } };
}

// A jet on final, as the United arrival would be.
function jetOnFinal(): World {
  const w = createWorld("departure");
  return { ...w, aircraft: { ...w.aircraft, UAL1234: { ...w.aircraft.UAL1234, phase: "final", altFt: 1500 } } };
}

describe("pattern instructions (plan 8.5)", () => {
  it("extend downwind is accepted on downwind and sets extend", () => {
    const r = sky(skyPattern("downwind", 500, 1000), "extend downwind");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.pattern?.extend).toBe(true);
    expect(r.message).toContain("Extending downwind");
  });

  it("extend downwind is refused on base and changes nothing", () => {
    const w = skyPattern("base", -2000, 1000);
    const r = sky(w, "extend downwind");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("too late to extend");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("turn base before abeam the numbers is refused and changes nothing", () => {
    const w = skyPattern("downwind", THRESHOLD_U + 500, 1000);
    const r = sky(w, "turn base");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("not yet abeam the numbers");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("turn base at abeam the numbers clears extend and starts the base leg", () => {
    const w = skyPattern("downwind", THRESHOLD_U - 100, 1000, { extend: true });
    const r = sky(w, "turn base");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.pattern?.leg).toBe("base");
    expect(r.world.aircraft.N123AB.pattern?.extend).toBe(false);
  });

  it("short approach sets short on downwind and is refused on base", () => {
    const ok = sky(skyPattern("downwind", 500, 1000), "make short approach");
    expect(ok.ok).toBe(true);
    expect(ok.world.aircraft.N123AB.pattern?.short).toBe(true);
    const late = sky(skyPattern("base", -2000, 1000), "make short approach");
    expect(late.ok).toBe(false);
    expect(late.message).toContain("too late for a short approach");
  });

  it("a 360 or 270 orbit is refused as not simulated, and changes nothing", () => {
    const w = skyPattern("downwind", 500, 1000);
    for (const t of ["make left 360", "make right 270"]) {
      const r = sky(w, t);
      expect(r.ok).toBe(false);
      expect(r.message).toContain("orbits are not simulated yet");
      expect(r.world.aircraft).toEqual(w.aircraft);
    }
  });

  it("make right traffic sets the side on upwind, and is refused later in the circuit", () => {
    const up = sky(skyPattern("upwind", 0, 0), "make right traffic");
    expect(up.ok).toBe(true);
    expect(up.world.aircraft.N123AB.pattern?.side).toBe("right");
    const w = skyPattern("downwind", 500, 1000);
    const late = sky(w, "make right traffic");
    expect(late.ok).toBe(false);
    expect(late.message).toContain("too late in the circuit");
    expect(late.world.aircraft).toEqual(w.aircraft);
  });

  it("right closed traffic before takeoff sets wantsClosedTraffic and the right side", () => {
    const w = createWorld("ga");
    const ready = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "holding_short" as const } } };
    const r = interpret(ready, `${SKY}, right closed traffic approved`, "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.wantsClosedTraffic).toBe(true);
    expect(r.world.aircraft.N123AB.pattern?.side).toBe("right");
  });

  it("closed traffic is refused once airborne, and changes nothing", () => {
    const w = skyPattern("downwind", 500, 1000);
    const r = sky(w, "left closed traffic");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("closed traffic with the takeoff clearance is carried by the string path (plan 8.3)", () => {
    const r = parseStandard(`${SKY}, runway 14, cleared for takeoff, left closed traffic approved`);
    expect(r.status).toBe("ok");
    expect(r).toMatchObject({ closed: "left", command: "N123AB, cleared for takeoff runway 14" });
  });

  it("runway 14 continue is acknowledged and never a landing clearance", () => {
    const w = skyPattern("downwind", 500, 1000);
    const r = sky(w, "runway 14, continue");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Continue");
    expect(r.world.aircraft.N123AB.landingCleared).toBe(false);
    expect(r.world.aircraft.N123AB.landingType).toBeUndefined();
  });

  it("report position is information only", () => {
    const w = skyPattern("downwind", 500, 1000);
    const r = sky(w, "report midfield");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Report midfield");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });
});

describe("landing types (plan 8.7)", () => {
  it("touch and go on base sets the landing type and wants one more circuit", () => {
    const r = sky(skyPattern("base", -2000, 1000), "runway 14, cleared touch and go");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB).toMatchObject({ landingCleared: true, landingType: "touch_and_go" });
    expect(r.world.aircraft.N123AB.pattern?.remaining).toBe(1);
  });

  it("full stop after a touch and go clearance turns it into a landing and sets remaining to 0", () => {
    const first = sky(skyPattern("base", -2000, 1000), "cleared touch and go runway 14");
    const r = sky(first.world, "make this a full stop");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.landingType).toBe("land");
    expect(r.world.aircraft.N123AB.pattern?.remaining).toBe(0);
  });

  it("the option is accepted for a light aircraft", () => {
    const r = sky(skyPattern("final_turn", -3000, 200), "cleared for the option runway 14");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.landingType).toBe("option");
  });

  it("a jet is unable for touch and go, and the option: full stop", () => {
    const w = jetOnFinal();
    for (const t of ["cleared touch and go runway 14", "cleared for the option runway 14"]) {
      const r = interpret(w, `United 1234, ${t}`, "UAL1234");
      expect(r.ok).toBe(false);
      expect(r.message).toBe("Unable, full stop, United twelve thirty-four.");
      expect(r.world.aircraft).toEqual(w.aircraft);
    }
  });

  it("stop and go and low approach are refused as not simulated", () => {
    for (const t of ["cleared stop and go runway 14", "cleared low approach runway 14"]) {
      const w = skyPattern("base", -2000, 1000);
      const r = sky(w, t);
      expect(r.ok).toBe(false);
      expect(r.message).toContain("not simulated");
      expect(r.world.aircraft).toEqual(w.aircraft);
    }
  });

  it("touch and go is refused for a straight-in final with no pattern", () => {
    const w = createWorld("ga");
    const finalSky = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "final" as const, altFt: 1500 } } };
    const r = sky(finalSky, "cleared touch and go runway 14");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("traffic pattern");
  });
});

describe("following traffic (plan 8.6)", () => {
  // A Skyhawk on downwind, and a 737 airborne to follow.
  function withJetAirborne(extra: Partial<Aircraft> = {}): World {
    const w = skyPattern("downwind", 500, 1000);
    const jet = createWorld("departure").aircraft.UAL1234;
    return { ...w, aircraft: { ...w.aircraft, UAL1234: { ...jet, phase: "airborne" as const, ...extra } } };
  }

  it("one match stores followId", () => {
    const r = sky(withJetAirborne(), "number two, follow the 737");
    expect(r.ok).toBe(true);
    expect(followOf(r.world)).toBe("UAL1234");
    expect(r.message).toContain("Number two, traffic in sight");
  });

  it("no match is negative contact, with no followId", () => {
    const r = sky(withJetAirborne(), "number two, follow the E175");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("negative contact");
    expect(followOf(r.world)).toBeUndefined();
  });

  it("two matches is negative contact, with no followId", () => {
    const w0 = withJetAirborne();
    const second = createWorld("arrival").aircraft.AAL2448;
    const w = { ...w0, aircraft: { ...w0.aircraft, AAL2448: { ...second, phase: "airborne" as const, type: "B737" } } };
    const r = sky(w, "number two, follow the 737");
    expect(r.message).toContain("negative contact");
    expect(followOf(r.world)).toBeUndefined();
  });

  it("plain number two is information only", () => {
    const r = sky(withJetAirborne(), "number two");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Number two");
    expect(followOf(r.world)).toBeUndefined();
  });

  it("parses the traffic description", () => {
    expect(bare(parts("number two, follow the 737"))).toEqual([{ kind: "sequence", number: 2, follow: { text: "the 737" } }]);
  });
});

describe("approach gaps (plan 9.6)", () => {
  it("a climb to a lower altitude is refused, naming the current altitude", () => {
    const w = airborne();
    const low = { ...w, aircraft: { ...w.aircraft, UAL1234: { ...w.aircraft.UAL1234, altFt: 2500 } } };
    const r = interpret(low, `${UAL}, climb and maintain 2000`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, that altitude is below you, you are at two thousand five hundred, United twelve thirty-four.");
    expect(r.world.aircraft).toEqual(low.aircraft);
  });

  it("a descent to a higher altitude is refused, naming the current altitude", () => {
    const w = airborne();
    const low = { ...w, aircraft: { ...w.aircraft, UAL1234: { ...w.aircraft.UAL1234, altFt: 2500 } } };
    const r = interpret(low, `${UAL}, descend and maintain 3000`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("that altitude is above you, you are at two thousand five hundred");
  });

  it("a heading to an established aircraft cancels its approach clearance and returns it to inbound", () => {
    const w = createWorld("arrival");
    const cleared = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, altFt: 2000, approachCleared: true } } };
    const r = interpret(cleared, "American 2448, turn left heading 180", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("approach clearance cancelled");
    expect(r.world.aircraft.AAL2448).toMatchObject({ phase: "inbound", approachCleared: false });
  });

  it("a speed until a fix is refused, as the sim does not hold it yet", () => {
    const w = airborne();
    const r = interpret(w, `${UAL}, reduce speed to 170 until LOBIC`, "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("not simulated");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("speed until a fix or a mile final gives the named refusal and changes nothing", () => {
    const w = airborne();
    const fix = interpret(w, `${UAL}, reduce speed to 170 until LOBIC`, "UAL1234");
    expect(fix.message).toMatch(/^Unable, speed until fix is not simulated, /);
    const mile = interpret(w, `${UAL}, reduce speed to 170 until 5 mile final`, "UAL1234");
    expect(mile.message).toMatch(/^Unable, speed until mile final is not simulated, /);
    expect(mile.world.aircraft).toEqual(w.aircraft);
  });

  it("resume normal speed clears the assigned speed", () => {
    const w = createWorld("arrival");
    const inbound = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, phase: "inbound" as const, altFt: 3000, flight: { calls: [], assigned: { speedKt: 170 } } } } };
    const r = interpret(inbound, "American 2448, resume normal speed", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Resume normal speed");
    expect(r.world.aircraft.AAL2448.flight?.assigned?.speedKt).toBeUndefined();
  });

  it("parses the pattern and landing phrases", () => {
    expect(bare(parts("extend downwind"))).toEqual([{ kind: "extend_downwind" }]);
    expect(bare(parts("make left traffic"))).toEqual([{ kind: "traffic_side", side: "left" }]);
    expect(bare(parts("make left 360"))).toEqual([{ kind: "orbit", turn: "left", degrees: 360 }]);
    expect(bare(parts("runway 14, cleared touch and go"))).toEqual([{ kind: "landing", type: "touch_and_go", runway: "14" }]);
    expect(bare(parts("runway 14, continue"))).toEqual([{ kind: "continue" }]);
  });
});

// ---- Items for touch-and-go, full stop, closed traffic, cleared ILS on final, missed approach ----

// Applies a typed transmission straight to the air path, without the string path in rules.ts.
const airOn = (w: World, id: string, text: string, approach = true) =>
  applyAir(w, id, parseAir(normalize(text).body, approach)!, text, "tower");

describe("touch-and-go and option (plan 8.7)", () => {
  it.each([
    ["cleared touch and go runway 14", "touch_and_go"],
    ["cleared touch-and-go runway 14", "touch_and_go"],
    ["runway 14, cleared for option", "option"],
    ["runway 14, cleared for the option", "option"],
  ])("accepts %s on downwind and sets landingType %s", (t, type) => {
    const w = skyPattern("downwind", 500, 1000);
    const r = airOn(w, "N123AB", t);
    expect(r.ok).toBe(true);
    expect(r.message).toContain("cleared");
    expect(r.world.aircraft.N123AB).toMatchObject({ landingCleared: true, landingType: type });
  });

  it("accepts touch-and-go on base, final turn and final", () => {
    const base = airOn(skyPattern("base", -2000, 1000), "N123AB", "cleared touch-and-go runway 14");
    expect(base.ok).toBe(true);
    const turn = airOn(skyPattern("final_turn", -3000, 200), "N123AB", "cleared touch and go runway 14");
    expect(turn.ok).toBe(true);
    const w = createWorld("ga");
    const onFinal = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "final" as const, altFt: 1500, pattern: { side: "left" as const, leg: "final_turn" as const, remaining: 0, reported: [] } } } };
    const r = airOn(onFinal, "N123AB", "cleared touch and go runway 14");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.landingType).toBe("touch_and_go");
  });

  it("refuses a jet for touch-and-go and for the option as full stop, and changes nothing", () => {
    const w = jetOnFinal();
    for (const t of ["cleared touch-and-go runway 14", "runway 14, cleared for option"]) {
      const r = airOn(w, "UAL1234", t);
      expect(r.ok).toBe(false);
      expect(r.message).toBe("Unable, full stop, United twelve thirty-four.");
      expect(r.world.aircraft).toEqual(w.aircraft);
    }
  });

  it("refuses touch-and-go on the ground or on the runway, and changes nothing", () => {
    const w = createWorld("ga");
    const ready = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "holding_short" as const } } };
    const r = airOn(ready, "N123AB", "cleared touch and go runway 14");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(ready.aircraft);
  });
});

describe("full stop after touch-and-go (plan 8.7)", () => {
  it("make this a full stop turns a cleared touch-and-go into a landing and sets remaining to 0", () => {
    const first = airOn(skyPattern("base", -2000, 1000), "N123AB", "cleared touch-and-go runway 14");
    const r = airOn(first.world, "N123AB", "make this a full stop");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB).toMatchObject({ landingCleared: true, landingType: "land" });
    expect(r.world.aircraft.N123AB.pattern?.remaining).toBe(0);
  });

  it("make this a full stop without a touch-and-go creates no clearance", () => {
    const w = skyPattern("downwind", 500, 1000, { remaining: 2 });
    const r = airOn(w, "N123AB", "make this a full stop");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.landingCleared).toBeFalsy();
    expect(r.world.aircraft.N123AB.landingType).toBeUndefined();
    expect(r.world.aircraft.N123AB.pattern?.remaining).toBe(0);
  });
});

describe("closed traffic before takeoff (plan 8.3)", () => {
  it("takeoff clearance with closed traffic still pending: the pilot reads back requesting closed traffic and departs without it", () => {
    const w = createWorld("ga");
    const hold = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "ready_for_departure" as const, node: HOLD_FOR_RUNWAY["14"], closedTrafficRequested: "left" as const } } };
    const r = interpret(hold, "Skyhawk 3AB, runway 14, cleared for takeoff", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.wantsClosedTraffic).toBeFalsy();
    expect(r.world.radio.some((m) => m.text.includes("requesting closed traffic"))).toBe(true);
  });

  it("closed traffic asked for while taxiing is pending, not approved, and read back as a request", () => {
    const w = createWorld("ga");
    const taxi = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "taxiing" as const } } };
    const r = airOn(taxi, "N123AB", "left closed traffic", false);
    expect(r.message).toContain("Left closed traffic, requesting takeoff");
    expect(r.world.aircraft.N123AB).toMatchObject({ closedTrafficRequested: "left" });
    expect(r.world.aircraft.N123AB.wantsClosedTraffic).toBeFalsy();
  });

  it("a pending closed-traffic request is approved when the tower approves it while holding short", () => {
    const w = createWorld("ga");
    const taxi = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "taxiing" as const, closedTrafficRequested: "left" as const } } };
    const ready = { ...taxi, aircraft: { ...taxi.aircraft, N123AB: { ...taxi.aircraft.N123AB, phase: "holding_short" as const } } };
    const r = airOn(ready, "N123AB", "left closed traffic approved", false);
    expect(r.world.aircraft.N123AB).toMatchObject({ wantsClosedTraffic: true, closedTrafficRequested: undefined });
  });

  it("closed traffic alone while holding short sets wantsClosedTraffic on the left side", () => {
    const w = createWorld("ga");
    const ready = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "holding_short" as const } } };
    const r = airOn(ready, "N123AB", "closed traffic", false);
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Left closed traffic approved");
    expect(r.world.aircraft.N123AB).toMatchObject({ wantsClosedTraffic: true });
    expect(r.world.aircraft.N123AB.pattern?.side).toBe("left");
  });

  it("closed traffic while lined up sets the named side", () => {
    const w = createWorld("ga");
    const lined = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "lined_up" as const } } };
    const r = airOn(lined, "N123AB", "right closed traffic approved", false);
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.pattern?.side).toBe("right");
    expect(r.message).toContain("Right closed traffic approved");
  });

  it("closed traffic is refused once airborne, and changes nothing", () => {
    const w = skyPattern("downwind", 500, 1000);
    const r = airOn(w, "N123AB", "closed traffic", false);
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("airborne within 6 NM accepts closed traffic: downwind pattern, wantsClosedTraffic, phase unchanged", () => {
    const w = createWorld("ga");
    const near = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "airborne" as const, pos: { x: 3000, y: 0 }, altFt: 1500 } } };
    const r = airOn(near, "N123AB", "enter left downwind runway 14", false);
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Entering left downwind runway one four");
    expect(r.world.aircraft.N123AB).toMatchObject({ phase: "airborne", wantsClosedTraffic: true });
    expect(r.world.aircraft.N123AB.pattern).toEqual({ side: "left", leg: "downwind", remaining: 0, reported: [] });
  });

  it("airborne beyond 15 NM refuses closed traffic and changes nothing", () => {
    const w = createWorld("ga");
    const far = { ...w, aircraft: { ...w.aircraft, N123AB: { ...w.aircraft.N123AB, phase: "airborne" as const, pos: { x: 28000, y: 0 }, altFt: 3000 } } };
    const r = airOn(far, "N123AB", "left closed traffic approved", false);
    expect(r.ok).toBe(false);
    expect(r.message).toContain("Unable, you are too far from the airport for closed traffic");
    expect(r.world.aircraft).toEqual(far.aircraft);
  });

  it("takeoff and closed traffic in one transmission keep the approved readback, with no requesting text", () => {
    let w = createWorld("departure");
    w = handleTyped(w, "ground", "push and start approved, expect runway 14").world;
    w = until(w, (x) => x.aircraft.UAL1234.phase === "ready_to_taxi");
    w = handleTyped(w, "ground", "taxi to runway 14 via Alpha, hold short runway 14").world;
    w = until(w, (x) => x.aircraft.UAL1234.phase === "ready_for_departure");
    const r = interpret(w, "United 1234, runway 14, cleared for takeoff, left closed traffic approved", "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.UAL1234.wantsClosedTraffic).toBe(true);
    expect(r.message).not.toContain("requesting");
  });

  it("the takeoff with closed traffic in either order stays on the string path", () => {
    for (const t of [
      `${SKY}, runway 14, cleared for takeoff, left closed traffic approved`,
      `${SKY}, left closed traffic approved, runway 14, cleared for takeoff`,
    ]) {
      const r = parseStandard(t);
      expect(r.status).toBe("ok");
      expect(r).toMatchObject({ closed: "left", command: "N123AB, cleared for takeoff runway 14" });
    }
  });
});

describe("cleared ILS on final (plan 8.5, 9.6)", () => {
  it("cleared ILS runway 14 approach on final is acknowledged and changes no landing clearance", () => {
    const w = jetOnFinal();
    const r = airOn(w, "UAL1234", "cleared ILS runway 14 approach");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Cleared ILS runway one four approach, United twelve thirty-four.");
    expect(r.world.aircraft.UAL1234.landingCleared).toBeFalsy();
    expect(r.world.aircraft.UAL1234.landingType).toBeUndefined();
    // The approach clearance is recorded (state_small "clears an approach on final" expects this too).
    expect(r.world.aircraft.UAL1234.approachCleared).toBe(true);
  });

  it("cleared ILS on final does not change an existing touch-and-go clearance", () => {
    const first = airOn(skyPattern("base", -2000, 1000), "N123AB", "cleared touch and go runway 14");
    const r = airOn(first.world, "N123AB", "cleared ILS runway 14 approach");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft.N123AB.landingType).toBe("touch_and_go");
  });

  it("cleared ILS is still refused for an aircraft that is airborne and not inbound", () => {
    const w = airborne();
    const r = airOn(w, "UAL1234", "cleared ILS runway 14 approach");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, you are not inbound, United twelve thirty-four.");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });
});

describe("missed approach and go-around (plan 8.4, 9.6)", () => {
  it("execute missed approach on final goes around", () => {
    const r = airOn(jetOnFinal(), "UAL1234", "execute missed approach");
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/^Going around, /);
    expect(r.world.aircraft.UAL1234.phase).toBe("go_around");
  });

  it("go around on final goes around, and both phrases give the same result", () => {
    const a = airOn(jetOnFinal(), "UAL1234", "go around");
    const b = airOn(jetOnFinal(), "UAL1234", "execute missed approach");
    expect(a.ok).toBe(true);
    expect(a.world.aircraft.UAL1234.phase).toBe(b.world.aircraft.UAL1234.phase);
    expect(a.message).toBe(b.message);
  });

  it("execute missed approach on an airborne aircraft is refused and changes nothing", () => {
    const w = airborne();
    const r = airOn(w, "UAL1234", "execute missed approach");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });
});

describe("readbacks for items in this stage (plan 7.7)", () => {
  it("touch and go, the option, closed traffic and cleared ILS", () => {
    expect(readbackOf({ kind: "landing", type: "touch_and_go", runway: "14" })).toBe("runway one four, cleared touch and go");
    expect(readbackOf({ kind: "landing", type: "option", runway: "14" })).toBe("runway one four, cleared the option");
    expect(readbackOf({ kind: "closed_traffic", side: "left" })).toBe("left closed traffic approved");
    expect(readbackOf({ kind: "cleared_ils" })).toBe("cleared ILS runway one four approach");
  });
});

describe("enter base phrasing", () => {
  it("'enter left base' on approach sets the left base point, like 'make left base'", () => {
    const w0 = createWorld("shift");
    const ac = w0.aircraft.AAL2448;
    const w: World = { ...w0, aircraft: { ...w0.aircraft, AAL2448: { ...ac, phase: "inbound", altFt: 2000, pos: uvToXY(-9000, 0), approachCleared: false, flight: { calls: [] } } } };
    const r = interpret(w, "American 2448, enter left base runway 14", "AAL2448");
    expect(r.message).not.toMatch(/not simulated/);
    expect(r.world.aircraft.AAL2448.flight?.baseTo).toEqual({ u: THRESHOLD_U - 4630, v: 3 * NM });
  });
});

describe("clear to land from base", () => {
  it("an inbound aircraft told to enter left base can be cleared to land from base", () => {
    const w0 = createWorld("shift");
    const ac = w0.aircraft.AAL2448;
    const w: World = { ...w0, aircraft: { ...w0.aircraft, AAL2448: { ...ac, phase: "inbound", altFt: 2000, pos: uvToXY(-9000, 0), approachCleared: false, flight: { calls: [] } } } };
    const based = interpret(w, "American 2448, enter left base runway 14", "AAL2448").world;
    expect(based.aircraft.AAL2448.flight?.base).toBe("left");
    const cleared = interpret(based, "American 2448, cleared to land runway 14", "AAL2448");
    expect(cleared.ok).toBe(true);
    expect(cleared.world.aircraft.AAL2448.landingCleared).toBe(true);
  });
});

describe("descend and maintain until established, with a cleared ILS", () => {
  it("'descend and maintain 2000 until established on the localizer, cleared ILS runway 14' is understood", () => {
    const w0 = createWorld("shift");
    const w: World = { ...w0, aircraft: { ...w0.aircraft, AAL2448: { ...w0.aircraft.AAL2448, phase: "inbound", altFt: 4000, pos: uvToXY(-22000, 0), approachCleared: false, flight: { calls: [] } } } };
    const r = interpret(w, "American 2448, descend and maintain 2000 until established on the localizer, cleared ILS runway 14", "AAL2448");
    expect(r.message).not.toMatch(/Not understood/);
    expect(r.world.aircraft.AAL2448.flight?.assigned?.altFt).toBe(2000);
    expect(r.world.aircraft.AAL2448.flight?.localizer).toBe("armed");
  });
});
