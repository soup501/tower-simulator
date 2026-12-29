// Inbound arrivals on the runway 14 approach (plan 9.2 to 9.4, 9.7 and 9.8). Each tick: capture the
// localizer, choose heading, altitude and speed, fly, then check crossings, establishment, the MISSI
// handoff and leaving the area. Positions are runway-frame meters (u along runway 14, v to the NE).
//
// Game values, not certified procedure: the 2,000 ft floor is the published segment altitude. Speeds are
// jet values, or light values for a C172 (plan 9.2, 6.2). The intercept limits come from FAA JO 7110.65CC 5-9-2, with 1 degree
// of tolerance (plan 9.3).
import { KT, NM, fly, trackLine, glideFt, angleDiff, norm360, turnRadiusM } from "./flight";
import { perfFor, LIGHT_PERF } from "./perf";
import { RUNWAY_DIR, RUNWAY_NORMAL, uvToXY, xyToUV } from "../airport/kmfe";
import { THRESHOLD_U, COURSE_TRUE, FIXES, FIX_NM } from "../airport/procedures";
import type { Aircraft, InboundFlight, Radio, World } from "./world";

const DT = 0.1;                       // seconds per tick, as TICK_SECONDS in world.ts
const RAD = Math.PI / 180;
const CAPTURE_RANGE_M = 18 * NM;      // capture only within this distance of the threshold
const CAPTURE_TOL_M = 60;             // within this offset the track no longer matters
const LOC_LOOKAHEAD_M = 1500;         // lookahead for tracking the localizer (plan 9.3)
const ESTABLISHED_OFFSET_M = 15;
const ESTABLISHED_DEG = 1;
const TOLERANCE_DEG = 1;
const TOO_HIGH_FT = 500;
const GONE_NM = 25;
const MIN_VECTOR_FT = 2000;           // game floor for vectors, see the note above
const FIX_REACHED_NM = 1;

// The entry point for "enter left base" or "enter right base" (plan 8.3): 3 NM to that side, at the type's base-turn distance.
export function baseLegPoint(side: "left" | "right", type: string): { u: number; v: number } {
  return { u: THRESHOLD_U - perfFor(type).baseAftM, v: (side === "left" ? 1 : -1) * 3 * NM };
}
const SPEED_KT = { beyond15: 210, inside15: 180, established: 160, fromFiveNM: 130 };
// Light aircraft (plan 6.2): 90 kt inside 15 NM, 65 kt once established and inside 5 NM.
const LIGHT_SPEED_KT = { beyond15: 90, inside15: 90, established: 65, fromFiveNM: 65 };
const CONTACT_CALL_TICKS = 30;        // 3 seconds after "contact tower" (plan 9.4)
const REPEAT_CALL_TICKS = 600;        // 60 seconds without instructions (plan 9.8)

// Pilot's own approach speed, knots, by aircraft type and distance from the threshold.
export function ownSpeedKt(type: string, distNM: number, established: boolean): number {
  const t = perfFor(type) === LIGHT_PERF ? LIGHT_SPEED_KT : SPEED_KT;
  if (distNM <= 5) return t.fromFiveNM;
  if (established) return t.established;
  return distNM <= 15 ? t.inside15 : t.beyond15;
}

// A short signature of the instruction state, so the sim can tell when a new instruction arrived.
function instructionSig(ac: Aircraft, f: InboundFlight): string {
  return JSON.stringify([f.assigned ?? null, f.directTo ?? null, ac.approachCleared ?? false, ac.frequency, f.localizer !== undefined]);
}

// Largest intercept angle, degrees, for a track that meets the centerline `meetNM` from the threshold.
// Null inside the approach gate: no capture there.
export function interceptLimit(meetNM: number): number | null {
  if (meetNM > 8.7) return 60;
  if (meetNM >= 6.7) return 30;
  return null;
}

// Rate of change of v, m/s, for a heading (true) and a speed in m/s.
function vRate(headingDeg: number, speedMs: number): number {
  return speedMs * (Math.sin(headingDeg * RAD) * RUNWAY_NORMAL.x + Math.cos(headingDeg * RAD) * RUNWAY_NORMAL.y);
}

// Meters from the threshold where the current track meets the centerline, or null when it never does.
function meetDistanceM(u: number, v: number, headingDeg: number, speedMs: number): number | null {
  if (Math.abs(v) <= CAPTURE_TOL_M) return THRESHOLD_U - u;
  const r = vRate(headingDeg, speedMs);
  if (r * v >= 0) return null; // not heading toward the centerline
  const t = -v / r;
  const uRate = speedMs * (Math.sin(headingDeg * RAD) * RUNWAY_DIR.x + Math.cos(headingDeg * RAD) * RUNWAY_DIR.y);
  return THRESHOLD_U - (u + t * uRate);
}

// Plan 9.3 capture test, evaluated on the state at the start of the tick.
export function canCapture(u: number, v: number, headingDeg: number, speedMs: number): boolean {
  if (u >= THRESHOLD_U || THRESHOLD_U - u > CAPTURE_RANGE_M) return false;
  const meet = meetDistanceM(u, v, headingDeg, speedMs);
  if (meet === null) return false;
  const limit = interceptLimit(meet / NM);
  if (limit === null) return false;
  const angle = Math.abs(angleDiff(COURSE_TRUE, headingDeg));
  // A track that meets the centerline outside the gate, within the angle limit, captures. The offset does not matter:
  // the track itself is what converges.
  return angle <= limit + TOLERANCE_DEG;
}

// The heading a pilot cleared for the approach picks to join the localizer from here: the one nearest a 30 degree
// intercept that captures. Null when none does.
export function interceptHeading(u: number, v: number, speedMs: number): number | null {
  let best: number | null = null;
  const miss = (h: number) => Math.abs(Math.abs(angleDiff(COURSE_TRUE, h)) - 30);
  for (let h = 0; h < 360; h += 5) {
    if (canCapture(u, v, h, speedMs) && (best === null || miss(h) < miss(best))) best = h;
  }
  return best;
}

function say(out: Radio[], ac: Aircraft, channel: Radio["channel"], text: string): void {
  out.push({ channel, from: ac.callsign, text, aircraftId: ac.id });
}

// Heading (true) from the aircraft's position to a point on the runway frame.
function bearingTo(u: number, v: number, tu: number, tv: number): number {
  const a = uvToXY(u, v);
  const b = uvToXY(tu, tv);
  return norm360((Math.atan2(b.x - a.x, b.y - a.y) / RAD));
}

// Handoff at MISSI (plan 9.4). An established, cleared aircraft that reaches MISSI calls the tower once.
// Too high at MISSI (more than 500 ft above the glide path) calls it and flies the missed approach.
// After "contact tower" (towerCallDue, set by advanceInbound), the call is made when it falls due, if established
// and cleared, instead of at MISSI. `tick` is the world tick; without it the pending call is not used.
export function missiHandoff(ac0: Aircraft, out: Radio[] = [], tick?: number): Aircraft {
  let ac = ac0;
  // "Contact tower" before MISSI: the handoff call falls due 30 ticks after the instruction (plan 9.4).
  const f0 = ac.flight;
  if (f0 && tick !== undefined && ac.frequency === "tower" && f0.towerCallDue === undefined && !f0.calls.includes("missi")) {
    ac = { ...ac, flight: { ...f0, towerCallDue: tick + CONTACT_CALL_TICKS } };
  }
  const f = ac.flight;
  if (!f || f.localizer !== "captured" || !f.established || !ac.approachCleared || f.calls.includes("missi")) return ac;
  const distM = THRESHOLD_U - xyToUV(ac.pos).u;
  const early = tick !== undefined && f.towerCallDue !== undefined && tick >= f.towerCallDue;
  if (!early && distM > FIX_NM.MISSI * NM) return ac;
  const calls = [...f.calls, "missi"];
  const tooHigh = ac.altFt - glideFt(Math.max(0, distM)) > TOO_HIGH_FT;
  if (early && tooHigh && distM > FIX_NM.MISSI * NM) return ac; // the high check waits for MISSI
  if (tooHigh) {
    say(out, ac, "approach", `Valley Approach, ${ac.spoken}, too high for the approach.`);
    const flight: InboundFlight = {
      ...f,
      calls,
      localizer: undefined,
      missed: true,
      directTo: "MISSI",
      assigned: { ...f.assigned, altFt: 2000 },
    };
    return { ...ac, phase: "inbound", approachCleared: false, flight };
  }
  say(out, ac, "tower", `McAllen Tower, ${ac.spoken}, MISSI inbound, ILS runway one four.`);
  return { ...ac, frequency: "tower", flight: { ...f, calls } };
}

// One tick of an inbound aircraft (phase "inbound"). Returns the new aircraft; calls go to `out`.
export function advanceInbound(ac: Aircraft, world: World, out: Radio[] = []): Aircraft {
  const p = perfFor(ac.type);
  const f: InboundFlight = { ...(ac.flight ?? { calls: [] }), calls: [...(ac.flight?.calls ?? [])] };
  const tick = world.tick;
  const { u, v } = xyToUV(ac.pos);
  const distM = THRESHOLD_U - u;
  const distNM = distM / NM;
  const speedKt0 = ac.speedMs / KT;

  // Plan 9.8: the arrival's first call is the first tick it is seen inbound; any new instruction restarts the quiet time.
  if (f.firstCallTick === undefined) f.firstCallTick = tick;
  const sig = instructionSig(ac, f);
  if (sig !== f.instructionSig) {
    f.instructionSig = sig;
    f.lastInstructionTick = tick;
  }

  // A visual base entry (plan 8.3): fly to the entry point, then hand over to the pattern on the base leg. No ILS involved.
  if (f.baseTo && f.base) {
    const side = f.base;
    const bt = f.baseTo;
    const p0 = perfFor(ac.type);
    const baseHdg = norm360(COURSE_TRUE + (side === "left" ? 90 : -90));
    const toEntry = bearingTo(u, v, bt.u, bt.v);
    // Start the base turn early enough to meet the base leg: the lead distance for the turn onto it.
    const lead = turnRadiusM(speedKt0, p0.turnDps) * Math.tan(Math.min(80, Math.abs(angleDiff(baseHdg, toEntry)) / 2) * RAD);
    if (Math.hypot(u - bt.u, v - bt.v) <= Math.max(300, lead)) {
      return { ...ac, phase: "pattern", frequency: "tower", flight: undefined, approachCleared: false, pattern: { side, leg: "base", remaining: 0, reported: [] } };
    }
    const s = fly(
      { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: speedKt0, altFt: ac.altFt },
      { headingDeg: toEntry, speedKt: p0.downwindKt, altFt: Math.min(ac.altFt, p0.patternAltFt) },
      p0,
      DT,
    );
    const af = xyToUV(s);
    return { ...ac, u: af.u, v: af.v, pos: { x: s.x, y: s.y }, headingDeg: s.headingDeg, speedMs: s.speedKt * KT, altFt: s.altFt, flight: f };
  }

  if (f.localizer === "armed" && canCapture(u, v, ac.headingDeg, ac.speedMs)) f.localizer = "captured";
  // Cleared for the approach, but the heading being flown never meets the localizer: the pilot turns to intercept it.
  if (f.localizer === "armed" && ac.approachCleared && !f.directTo && Math.abs(angleDiff(f.assigned?.headingDeg ?? ac.headingDeg, ac.headingDeg)) < 1) {
    const own = interceptHeading(u, v, ac.speedMs);
    if (own !== null) f.assigned = { ...f.assigned, headingDeg: own, turn: undefined };
  }
  const captured = f.localizer === "captured";
  const cleared = ac.approachCleared === true;
  let approachCleared = cleared;

  // Heading: captured localizer, then missed-approach orbit, then direct to a fix, then assigned, then present.
  const missiDistM = Math.hypot(u - FIXES.MISSI.u, v - FIXES.MISSI.v);
  let headingDeg = ac.headingDeg;
  let turn: "left" | "right" | undefined = f.assigned?.turn;
  if (captured) {
    headingDeg = trackLine(v, COURSE_TRUE, LOC_LOOKAHEAD_M);
    turn = undefined;
  } else if (f.missed && missiDistM < FIX_REACHED_NM * NM) {
    // Circle left at MISSI until given vectors (simplified hold, plan 9.7).
    headingDeg = norm360(ac.headingDeg - 90);
    turn = "left";
    if (!f.calls.includes("missed_vectors")) {
      f.calls.push("missed_vectors");
      say(out, ac, "approach", `Valley Approach, ${ac.spoken}, missed approach, request vectors.`);
    }
  } else if (f.directTo) {
    const fix = FIXES[f.directTo];
    if (!f.missed && Math.hypot(u - fix.u, v - fix.v) < FIX_REACHED_NM * NM) {
      f.directTo = undefined;
    } else {
      headingDeg = bearingTo(u, v, fix.u, fix.v);
      turn = f.missed ? "left" : turn;
    }
  } else if (f.assigned?.headingDeg !== undefined) {
    headingDeg = f.assigned.headingDeg;
  }

  // Altitude: the assigned altitude, or on a captured and cleared approach the lower of it and the glide path.
  const assignedAlt = f.assigned?.altFt;
  const altFt = captured && cleared
    ? Math.min(assignedAlt ?? ac.altFt, glideFt(Math.max(0, distM)))
    : assignedAlt ?? ac.altFt;

  // Speed (plan 9.2): an assigned speed until 5 NM, otherwise the pilot's own schedule for the aircraft type.
  const own = ownSpeedKt(ac.type, distNM, f.established === true);
  const speedKt = f.assigned?.speedKt !== undefined && distNM > 5 ? f.assigned.speedKt : own;

  const s = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: speedKt0, altFt: ac.altFt },
    { headingDeg, turn, speedKt, altFt },
    p,
    DT,
  );
  const after = xyToUV(s);

  // Crossing the centerline without a capture (plan 9.3, 9.8). Each call is made once.
  if (!captured && v * after.v < 0 && !f.calls.includes("through_localizer")) {
    f.calls.push("through_localizer");
    if (f.localizer === "armed") {
      say(out, ac, "approach", `Valley Approach, ${ac.spoken}, unable to intercept, through the localizer.`);
      f.localizer = undefined;
      approachCleared = false;
    } else {
      say(out, ac, "approach", `Valley Approach, ${ac.spoken}, through the localizer, request further instructions.`);
    }
  }

  let phase = ac.phase;
  if (captured && Math.abs(after.v) <= ESTABLISHED_OFFSET_M && Math.abs(angleDiff(COURSE_TRUE, s.headingDeg)) <= ESTABLISHED_DEG) {
    if (!f.established) {
      f.established = true;
      if (!approachCleared && !f.calls.includes("established")) {
        f.calls.push("established");
        say(out, ac, "approach", `Valley Approach, ${ac.spoken}, established on the localizer, request approach clearance.`);
      }
    }
    if (approachCleared) phase = "final";
  }

  // Leaving the area: outbound more than 25 NM out (plan 9.8). The aircraft is then gone from the picture.
  const outbound = s.x * Math.sin(s.headingDeg * RAD) + s.y * Math.cos(s.headingDeg * RAD) > 0;
  if (Math.hypot(s.x, s.y) > GONE_NM * NM && outbound && !f.calls.includes("left_area")) {
    f.calls.push("left_area");
    say(out, ac, "approach", `Valley Approach, ${ac.spoken}, leaving your area.`);
    phase = "gone";
  }

  // Plan 9.8: nobody has instructed the arrival for 60 seconds after its first call. It repeats the call once.
  const quietSince = Math.max(f.firstCallTick ?? tick, f.lastInstructionTick ?? tick);
  // Only an aircraft without an approach instruction asks for vectors again: once it is armed or captured it is flying the approach.
  if (!f.repeated && f.localizer === undefined && tick - quietSince >= REPEAT_CALL_TICKS) {
    f.repeated = true;
    say(out, ac, "approach", `Valley Approach, ${ac.spoken}, ready for vectors, say again.`);
  }

  const next: Aircraft = {
    ...ac,
    phase,
    u: after.u,
    v: after.v,
    pos: { x: s.x, y: s.y },
    headingDeg: s.headingDeg,
    speedMs: s.speedKt * KT,
    altFt: s.altFt,
    approachCleared,
    flight: f,
  };
  return missiHandoff(next, out, tick);
}
