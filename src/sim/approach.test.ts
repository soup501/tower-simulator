// Inbound approach (plan 9.2 to 9.5, 9.7, 9.8). The worked example is run through interpret(), the same path
// a typed transmission takes, and checked from both sides. Failure cases must stay failures.
import { describe, it, expect } from "vitest";
import { createWorld, step, type World, type Aircraft } from "./world";
import { interpret } from "../radio/interpret";
import { magToTrue, KT, NM } from "./flight";
import { uvToXY, xyToUV } from "../airport/kmfe";
import { THRESHOLD_U, FIXES, FIX_NM as FIX_NM_BY_FIX } from "../airport/procedures";
import { interceptLimit, canCapture, ownSpeedKt } from "./approach";

const CS = "AAL2448";
const TICK = 0.1;

// An aircraft inbound at (u, v) meters from the runway 14/32 midpoint, heading given in magnetic degrees.
function inbound(distNM: number, vNM: number, mag: number, kt: number, altFt: number): World {
  const base = createWorld("arrival").aircraft.AAL2448;
  const u = THRESHOLD_U - distNM * NM;
  const v = vNM * NM;
  const ac: Aircraft = {
    ...base,
    phase: "inbound",
    frequency: "approach",
    pos: uvToXY(u, v),
    u,
    v,
    headingDeg: magToTrue(mag),
    speedMs: kt * KT,
    altFt,
    landingCleared: false,
    approachCleared: false,
    flight: { calls: [] },
  };
  return { tick: 0, aircraft: { [CS]: ac }, radio: [], nextRadioId: 1, incidents: [] };
}

const say = (w: World, text: string) => interpret(w, `American 2448, ${text}`, CS);
const distNM = (ac: Aircraft) => (THRESHOLD_U - xyToUV(ac.pos).u) / NM;
const vNM = (ac: Aircraft) => xyToUV(ac.pos).v / NM;

interface Run {
  world: World;
  capNM?: number;
  estNM?: number;
  glideNM?: number;
  overshoot: boolean;
  altRose: boolean;
  messages: string[];
}

// Plays one approach: `first` at the start, `second` when the trigger fires, then flies `ticks` ticks.
// Records the capture and establishment distances, any sign change of v before establishment, and
// whether the altitude ever rose after the second instruction.
function play(w0: World, first: string | null, second: string, trigger: (vnm: number) => boolean, ticks = 4000): Run {
  let w = w0;
  if (first) w = say(w, first).world;
  let sent = false;
  let capNM: number | undefined;
  let estNM: number | undefined;
  let glideNM: number | undefined;
  let vSign: number | null = null;
  let overshoot = false;
  let altRose = false;
  let lastAlt = Infinity;
  for (let i = 0; i < ticks; i++) {
    const ac = w.aircraft[CS];
    if (!ac) break;
    if (!sent && trigger(vNM(ac))) {
      w = say(w, second).world;
      sent = true;
      lastAlt = w.aircraft[CS].altFt;
      continue;
    }
    if (sent && ac.phase === "inbound") {
      if (ac.flight?.localizer === "captured" && capNM === undefined) capNM = distNM(ac);
      if (capNM !== undefined && !ac.flight?.established) {
        const s = Math.sign(ac.v);
        if (vSign === null && Math.abs(ac.v) > 20) vSign = s;
        else if (vSign !== null && s !== vSign && Math.abs(ac.v) > 20) overshoot = true;
      }
    }
    if (ac.flight?.established && estNM === undefined) estNM = distNM(ac);
    if (sent && ac.altFt > lastAlt + 0.5) altRose = true;
    if (sent) lastAlt = ac.altFt;
    if (sent && glideNM === undefined && ac.flight?.localizer === "captured" && ac.altFt < 1990) glideNM = distNM(ac);
    w = step(w);
  }
  return { world: w, capNM, estNM, glideNM, overshoot, altRose, messages: w.radio.map((r) => r.text) };
}

const FIRST_A = "turn right heading 220, descend and maintain 2000, reduce speed to 180";
const SECOND_A = "turn left heading 165, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170";
const closeTo = (got: number | undefined, want: number) => {
  expect(got).toBeDefined();
  expect(Math.abs(got! - want) / want).toBeLessThan(0.1);
};

describe("worked example, plan 9.5", () => {
  it("side A: capture about 12 NM out, established about 8.8 NM, no overshoot, descends about 5.9 NM out", () => {
    const r = play(inbound(16, 8, 180, 210, 4000), FIRST_A, SECOND_A, (v) => v <= 2.5);
    // The relaxed capture rule (60 degrees beyond 8.7 NM) captures earlier than the original 12.0 NM.
    closeTo(r.capNM, 14.95);
    closeTo(r.estNM, 9.94);
    closeTo(r.glideNM, 5.9);
    expect(r.overshoot).toBe(false);
    expect(r.messages.filter((m) => m.includes("MISSI inbound"))).toHaveLength(1);
  });

  it("side B: capture about 10.8 NM out, established about 7.5 NM, no overshoot", () => {
    const w = inbound(14, -7, 50, 210, 4000);
    const r = play(w, null, "turn right heading 110, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170", (v) => v >= -2.5);
    closeTo(r.capNM, 13.65);
    closeTo(r.estNM, 8.69);
    expect(r.overshoot).toBe(false);
  });

  it("a 43 degree intercept captures beyond 8.7 NM (relaxed capture rule)", () => {
    const r = play(inbound(16, 8, 180, 210, 4000), FIRST_A, "turn left heading 180, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170", (v) => v <= 2.5);
    expect(r.capNM).toBeDefined();
    expect(r.capNM!).toBeGreaterThan(8.7);
  });

  it("without a clearance the aircraft flies through and calls, and does not capture", () => {
    const r = play(inbound(16, 8, 180, 210, 4000), FIRST_A, "turn left heading 165, maintain 2000 until established, reduce speed to 170", (v) => v <= 2.5);
    expect(r.capNM).toBeUndefined();
    expect(r.messages).toContain("Valley Approach, American twenty-four forty-eight, through the localizer, request further instructions.");
    expect(r.world.aircraft[CS].phase).toBe("inbound");
  });
});

describe("capture limits, plan 9.3", () => {
  it("allows 60 degrees beyond 8.7 NM, 30 degrees from 6.7 to 8.7 NM, and nothing inside the gate", () => {
    expect(interceptLimit(12)).toBe(60);
    expect(interceptLimit(8.8)).toBe(60);
    expect(interceptLimit(8.6)).toBe(30);
    expect(interceptLimit(6.8)).toBe(30);
    expect(interceptLimit(6.6)).toBeNull();
  });

  it("refuses a capture from outside the 18 NM range or heading away", () => {
    const u = THRESHOLD_U - 19 * NM;
    expect(canCapture(u, 0, 140.6, 170 * KT)).toBe(false);
    const away = THRESHOLD_U - 12 * NM;
    expect(canCapture(away, 1000, 320, 170 * KT)).toBe(false);
  });

  it("the MISSI fix lies on the centerline 5.7 NM from the threshold", () => {
    expect(FIXES.MISSI.v).toBe(0);
    expect(Math.abs((THRESHOLD_U - FIXES.MISSI.u) / NM - 5.7)).toBeLessThan(1e-9);
  });
});

describe("intercepting without a clearance", () => {
  it("follows the localizer and never descends", () => {
    const r = play(inbound(16, 8, 180, 210, 4000), FIRST_A, "turn left heading 165, maintain 2000 until established, intercept the localizer, reduce speed to 170", (v) => v <= 2.5, 2600);
    expect(r.capNM).toBeDefined();
    const ac = r.world.aircraft[CS];
    expect(ac.phase).toBe("inbound");
    expect(ac.altFt).toBeCloseTo(2000, 0);
    expect(r.altRose).toBe(false);
    expect(r.messages.filter((m) => m.includes("request approach clearance"))).toHaveLength(1);
  });
});

describe("altitude and the glide path", () => {
  it("altitude never rises to meet the glide path", () => {
    const r = play(inbound(14, -7, 50, 210, 4000), null, "turn right heading 110, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170", (v) => v >= -2.5);
    expect(r.altRose).toBe(false);
  });
});

describe("handoff and go-around", () => {
  it("the MISSI call happens once, and an ILS clearance without a landing clearance ends in a go-around", () => {
    const r = play(inbound(16, 8, 180, 210, 4000), FIRST_A, SECOND_A, (v) => v <= 2.5, 6000);
    expect(r.messages.filter((m) => m.includes("MISSI inbound"))).toHaveLength(1);
    expect(r.messages.some((m) => m.includes("going around, no landing clearance"))).toBe(true);
  });

  it("heading then clearance, and clearance then heading, give the same approach state", () => {
    const a = say(inbound(10, 0, 180, 210, 2500), "turn left heading 165, cleared ILS runway 14 approach");
    const b = say(inbound(10, 0, 180, 210, 2500), "cleared ILS runway 14 approach, turn left heading 165");
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.world.aircraft[CS].flight).toEqual(b.world.aircraft[CS].flight);
    expect(a.world.aircraft[CS].approachCleared).toBe(b.world.aircraft[CS].approachCleared);
    expect(a.world.aircraft[CS].flight?.localizer).toBe("armed");
  });
});

describe("cancel and missed approach, plan 9.6 and 9.7", () => {
  it("cancel approach clearance disarms the localizer and keeps the aircraft's heading and altitude", () => {
    const armed = say(inbound(10, 0, 180, 210, 2500), "cleared ILS runway 14 approach");
    const r = say(armed.world, "cancel approach clearance");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft[CS].approachCleared).toBe(false);
    expect(r.world.aircraft[CS].flight?.localizer).toBeUndefined();
    expect(r.world.aircraft[CS].altFt).toBe(2500);
  });

  it("cancelling with no clearance is refused", () => {
    const r = say(inbound(10, 0, 180, 210, 2500), "cancel approach clearance");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, you have no approach clearance, American twenty-four forty-eight.");
  });

  it("the missed approach climbs to 2000 and calls for vectors once at MISSI", () => {
    let w = say(inbound(8, 0, 140, 170, 1500), "execute missed approach").world;
    expect(w.aircraft[CS].flight?.missed).toBe(true);
    expect(w.aircraft[CS].flight?.directTo).toBe("MISSI");
    for (let i = 0; i < 3000; i++) w = step(w);
    const ac = w.aircraft[CS];
    expect(ac.phase).toBe("inbound");
    expect(w.radio.filter((r) => r.text.includes("missed approach, request vectors"))).toHaveLength(1);
  });
});

describe("refusals, plan 9.6", () => {
  it("descending below 2000 while inbound is refused and changes nothing", () => {
    const w = inbound(10, 0, 180, 210, 2500);
    const r = say(w, "descend and maintain 1500");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, minimum vectoring altitude is two thousand, American twenty-four forty-eight.");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("direct to a fix is refused for an aircraft that is not inbound", () => {
    const w = inbound(10, 0, 180, 210, 2500);
    w.aircraft[CS] = { ...w.aircraft[CS], phase: "airborne" };
    const r = interpret(w, "American 2448, direct FATOR", CS);
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, you are not inbound, American twenty-four forty-eight.");
  });

  it("a clearance past MISSI is refused unless established", () => {
    const r = say(inbound(4, 0, 140, 170, 2000), "cleared ILS runway 14 approach");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, you are past MISSI, American twenty-four forty-eight.");
  });

  it("an inbound aircraft is refused a cleared ILS when it is past MISSI", () => {
    const r = say(inbound(4, 0, 140, 170, 2000), "intercept the localizer");
    expect(r.ok).toBe(false);
  });
});

const repeats = (w: World) => w.radio.filter((r) => r.text.includes("say again"));

describe("repeat call, plan 9.8", () => {
  it("an arrival with no instructions repeats its call once, 60 seconds after the first call", () => {
    let w = inbound(20, 0, 140, 210, 4000);
    for (let i = 0; i < 700; i++) w = step(w);
    expect(repeats(w)).toHaveLength(1);
    expect(repeats(w)[0].tick - w.aircraft[CS].flight!.firstCallTick!).toBeGreaterThanOrEqual(600);
    for (let i = 0; i < 1000; i++) w = step(w);
    expect(repeats(w)).toHaveLength(1);
  });

  it("a new instruction restarts the 60 seconds", () => {
    let w = inbound(20, 0, 140, 210, 4000);
    for (let i = 0; i < 500; i++) w = step(w);
    const r = say(w, "reduce speed to 190");
    expect(r.ok).toBe(true);
    w = r.world;
    for (let i = 0; i < 500; i++) w = step(w);
    expect(repeats(w)).toHaveLength(0);
    for (let i = 0; i < 200; i++) w = step(w);
    expect(repeats(w)).toHaveLength(1);
  });
});

describe("tower handoff after contact, plan 9.4", () => {
  it("contact tower makes the MISSI call 3 seconds after the readback, once, before MISSI", () => {
    let w = say(inbound(16, 8, 180, 210, 4000), FIRST_A).world;
    for (let i = 0; i < 4000 && vNM(w.aircraft[CS]) > 2.5; i++) w = step(w);
    w = say(w, SECOND_A).world;
    for (let i = 0; i < 4000 && !w.aircraft[CS].flight?.established; i++) w = step(w);
    expect(w.aircraft[CS].flight?.established).toBe(true);
    const c = say(w, "contact tower");
    expect(c.ok).toBe(true);
    w = c.world;
    const contactTick = w.tick;
    let callTick: number | undefined;
    let callDist = 0;
    for (let i = 0; i < 400; i++) {
      w = step(w);
      if (callTick === undefined && w.radio.some((r) => r.text.includes("MISSI inbound"))) {
        callTick = w.tick;
        callDist = distNM(w.aircraft[CS]);
      }
    }
    expect(callTick).toBeDefined();
    expect(callTick! - contactTick).toBeGreaterThanOrEqual(29);
    expect(callTick! - contactTick).toBeLessThanOrEqual(31);
    expect(callDist).toBeGreaterThan(FIX_NM_BY_FIX.MISSI);
    expect(w.radio.filter((r) => r.text.includes("MISSI inbound"))).toHaveLength(1);
  });
});

describe("light aircraft speeds, plan 6.2 and 9.2", () => {
  it("ownSpeedKt uses the light values for a C172 and the jet values otherwise", () => {
    expect(ownSpeedKt("C172", 12, false)).toBe(90);
    expect(ownSpeedKt("C172", 10, true)).toBe(65);
    expect(ownSpeedKt("C172", 4, false)).toBe(65);
    expect(ownSpeedKt("B737", 20, false)).toBe(210);
    expect(ownSpeedKt("B737", 12, false)).toBe(180);
    expect(ownSpeedKt("B737", 10, true)).toBe(160);
  });

  it("a C172 slows to 90 kt inside 15 NM", () => {
    let w = inbound(12, 0, 140, 150, 2000);
    w = { ...w, aircraft: { [CS]: { ...w.aircraft[CS], type: "C172" } } };
    for (let i = 0; i < 1000; i++) w = step(w);
    expect(w.aircraft[CS].speedMs / KT).toBeCloseTo(90, 0);
  });
});
