// Traffic pattern on runway 14: upwind, crosswind, downwind, base, final turn, then hand over to `final`.
// Geometry is in runway coordinates (u along runway 14, v to the left of it, meters). Left traffic is
// s = +1 (downwind at v = +W); right traffic mirrors it with s = -1.
import { RUNWAY_14_32, RUNWAY_DIR, uvToXY, xyToUV } from "../airport/kmfe";
import { KT, NM, fly, trackLine, turnRadiusM, glideFt, norm360, angleDiff } from "./flight";
import { perfFor, LIGHT_PERF } from "./perf";
import type { Aircraft, World } from "./world";

const DT = 0.1; // seconds per tick, as TICK_SECONDS in world.ts
const HALF_LEN = RUNWAY_14_32.lengthM / 2;
const THRESH_U = -HALF_LEN;                     // runway 14 threshold
const COURSE = norm360((Math.atan2(RUNWAY_DIR.x, RUNWAY_DIR.y) * 180) / Math.PI); // runway 14 true course
const SHORT_BASE_AFT_M = 900;                   // short approach: base turn closer to the threshold
const EXTENSION_M = 2 * NM;                     // extended downwind
const CAPTURE_DEG = 6;                          // heading tolerance for handing over to final
const TOUCH_AND_GO_ROLL_M = 200;                // roll needed before lifting off after a touch-and-go
const TOUCH_AND_GO_KT = 45;                     // touch-and-go relaunch speed

export type PatternLeg = NonNullable<Aircraft["pattern"]>["leg"];

const FOLLOW_CLOSE_M = 1.5 * NM;                // a leader on final this close releases the follower's base turn
const FOLLOW_LOST_CALL = "traffic no longer in sight, continuing downwind";
const LEADER_LANDED = new Set<string>(["landing", "exiting", "vacated", "ready_to_taxi", "taxiing", "parked"]);
const LEADER_LOST = new Set<string>(["gone", "disabled", "go_around"]);

// Pilot calls (plan 8.8). Each is made once per circuit: pattern.reported holds the calls already made.
const MIDFIELD_NM = 0;                          // u at the midfield point
const REQUEST_BASE_AFT_NM = 3;                  // extended this far past the usual base turn with no base call
// The pilot's choice on this circuit: a light aircraft varies between touch and go and full stop, a jet always full stops.
// A fixed pseudo-random choice from the callsign and the circuit number, so runs repeat exactly.
export function pilotIntent(ac: Aircraft): "touch_and_go" | "full_stop" {
  if (perfFor(ac.type) !== LIGHT_PERF) return "full_stop";
  let h = 0;
  for (const c of ac.id) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  h = (h ^ Math.imul(ac.pattern?.circuit ?? 0, 0x9e3779b1)) | 0;
  // murmur3 finaliser, so neighbouring circuits do not line up
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h & 1) === 0 ? "touch_and_go" : "full_stop";
}

function dueCalls(ac: Aircraft): string[] {
  const pat = ac.pattern;
  if (!pat) return [];
  const p = perfFor(ac.type);
  const baseAft = pat.short ? SHORT_BASE_AFT_M : p.baseAftM;
  const due: string[] = [];
  const midfieldEnd = pilotIntent(ac) === "touch_and_go" ? "touch and go" : "full stop";
  if (pat.leg === "downwind" && ac.u <= MIDFIELD_NM) due.push(`midfield ${pat.side} downwind runway one four, ${midfieldEnd}`);
  if (pat.leg === "downwind" && pat.extend && ac.u <= THRESH_U - baseAft - REQUEST_BASE_AFT_NM * NM) due.push("still on downwind, request base");
  if (pat.leg === "final_turn" && !ac.landingCleared) due.push(`final runway one four, ${midfieldEnd}`);
  return due.filter((c) => !pat.reported.includes(c));
}

// Pilot calls this aircraft would make now and has not yet made this circuit (plan 8.8). Pure: the world posts
// them, and advancePattern records each one in pattern.reported when it becomes due.
export function patternCallsDue(ac: Aircraft): string[] {
  return dueCalls(ac);
}

// Entry point for a downwind or base entry (plan 8.3): abeam midfield, ENTRY_OFFSET_M outside the downwind line.
const ENTRY_OFFSET_M = 1500;

// Flies an airborne aircraft with a pattern toward its entry point at pattern altitude, one tick. The aircraft
// stays airborne; within the join distance it is handed to advancePattern in world.ts.
export function flyToEntry(ac: Aircraft): Aircraft {
  const pat = ac.pattern!;
  const p = perfFor(ac.type);
  const s = pat.side === "left" ? 1 : -1;
  const entry = uvToXY(0, s * (p.patternWidthM + ENTRY_OFFSET_M));
  const headingDeg = norm360((Math.atan2(entry.x - ac.pos.x, entry.y - ac.pos.y) * 180) / Math.PI);
  const s2 = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: ac.speedMs / KT, altFt: ac.altFt },
    { headingDeg, speedKt: p.downwindKt, altFt: p.patternAltFt },
    p,
    DT,
  );
  const after = xyToUV(s2);
  return { ...ac, pos: { x: s2.x, y: s2.y }, u: after.u, v: after.v, headingDeg: s2.headingDeg, speedMs: s2.speedKt * KT, altFt: s2.altFt };
}

// True when the landing roll should become a touch-and-go: the pilot still wants more circuits.
export function wantsTouchAndGo(ac: Aircraft): boolean {
  const pat = ac.pattern;
  if (!pat || pat.remaining <= 0) return false;
  return ac.landingType === "touch_and_go" || ac.landingType === "option";
}

// Speed at which a touch-and-go relaunches, in m/s.
export const TOUCH_AND_GO_MS = TOUCH_AND_GO_KT * KT;
export const TOUCH_AND_GO_ROLL = TOUCH_AND_GO_ROLL_M;
// A touch-and-go relaunches at 45 kt or after this many ticks (8 s) on the runway, whichever comes first (plan 8.7).
export const TOUCH_AND_GO_TICKS = 80;

// Moves a pattern aircraft one tick. Returns the new aircraft; hands over to phase `final` when established.
export function advancePattern(ac: Aircraft, world: World): Aircraft {
  let pat = ac.pattern!;
  const p = perfFor(ac.type);
  const s = pat.side === "left" ? 1 : -1;
  const W = p.patternWidthM;
  const L = p.lineTrackM;
  const patAlt = p.patternAltFt;
  const { u, v } = xyToUV(ac.pos);
  const speedKt = ac.speedMs / KT;
  const turnR = turnRadiusM(speedKt, p.turnDps);

  // Following (plan 8.6): the leader's state decides whether the base turn waits. A leader that goes around or
  // leaves ends the follow and the pilot extends downwind until told.
  let followHold = false;
  if (pat.followId !== undefined && (pat.leg === "crosswind" || pat.leg === "downwind")) {
    const lead = world.aircraft[pat.followId];
    if (!lead || LEADER_LOST.has(lead.phase)) {
      pat = { ...pat, followId: undefined, extend: true, holdBase: true, reported: [...pat.reported, FOLLOW_LOST_CALL] };
    } else if (LEADER_LANDED.has(lead.phase) || (lead.phase === "final" && THRESH_U - lead.u <= FOLLOW_CLOSE_M)) {
      pat = { ...pat, followId: undefined };
    } else {
      followHold = true;
    }
  }

  const baseAft = pat.short ? SHORT_BASE_AFT_M : p.baseAftM;
  const baseTurnU = THRESH_U - baseAft - (pat.extend ? EXTENSION_M : 0);
  // no base turn while following, or while an extended downwind is held until "turn base"
  const baseHeld = followHold || (pat.extend === true && pat.holdBase === true);

  // Leg changes use the state at the start of the tick.
  let leg: PatternLeg = pat.leg;
  if (leg === "upwind" && u > HALF_LEN && ac.altFt >= patAlt - 300) leg = "crosswind";
  if (leg === "crosswind" && v * s >= W - turnR) leg = "downwind";
  if (leg === "downwind" && u <= baseTurnU && !baseHeld) leg = "base";
  if (leg === "base" && v * s <= 1.1 * turnR) leg = "final_turn";

  let heading: number;
  let kt: number;
  let altFt: number;
  switch (leg) {
    case "upwind":
      heading = trackLine(v, COURSE, L);
      kt = p.climbKt;
      altFt = patAlt;
      break;
    case "crosswind":
      heading = norm360(COURSE - 90 * s);
      kt = p.climbKt;
      altFt = patAlt;
      break;
    case "downwind": {
      heading = trackLine(-(v - s * W), norm360(COURSE + 180), L);
      kt = p.downwindKt;
      // level until abeam the threshold, then down the glide path
      const distLeftM = (u - baseTurnU) + W + baseAft;
      altFt = u > THRESH_U ? patAlt : Math.min(patAlt, glideFt(distLeftM));
      break;
    }
    case "base": {
      heading = norm360(COURSE + 90 * s);
      kt = p.baseKt;
      altFt = Math.min(patAlt, glideFt(Math.max(0, v * s) + Math.max(0, THRESH_U - u)));
      break;
    }
    case "final_turn":
      heading = trackLine(v, COURSE, L);
      kt = p.finalKt;
      altFt = Math.min(patAlt, glideFt(Math.max(0, THRESH_U - u)));
      break;
  }

  const s2 = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt, altFt: ac.altFt },
    { headingDeg: heading, speedKt: kt, altFt },
    p,
    DT,
  );
  const after = xyToUV(s2);

  // Pilot calls due at the new position are recorded once per circuit.
  const calls = dueCalls({ ...ac, u: after.u, pattern: { ...pat, leg } });
  pat = { ...pat, reported: [...pat.reported, ...calls] };
  // With no touch-and-goes left the next landing is a full stop (plan 8.7).
  const landingType = pat.remaining <= 0 && (ac.landingType === "touch_and_go" || ac.landingType === "option") ? "land" : ac.landingType;

  // Established: on the centerline, on course and within the capture tolerance. Hand over to final.
  if (leg === "final_turn" && Math.abs(after.v) <= p.captureTolM && Math.abs(angleDiff(COURSE, s2.headingDeg)) <= CAPTURE_DEG) {
    return {
      ...ac,
      phase: "final",
      landingType,
      pattern: { ...pat, leg },
      u: after.u,
      v: 0,
      pos: uvToXY(after.u, 0),
      headingDeg: COURSE,
      speedMs: p.finalKt * KT,
      altFt: s2.altFt,
    };
  }

  return {
    ...ac,
    // a go-around stays "go_around" until it is past the departure end and climbing through pattern altitude
    phase: leg === "upwind" && ac.phase === "go_around" ? "go_around" : "pattern",
    landingType,
    pattern: { ...pat, leg },
    pos: { x: s2.x, y: s2.y },
    u: after.u,
    v: after.v,
    headingDeg: s2.headingDeg,
    speedMs: s2.speedKt * KT,
    altFt: s2.altFt,
  };
}
