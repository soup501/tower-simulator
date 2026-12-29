// Light aircraft that cross the Class D without landing. The pilot asks the tower for permission before the boundary.
// Without it the aircraft circles outside, asks once more, and leaves after ten minutes. Once cleared it crosses over
// the approach end of runway 14 and reports clear on the other side.
//
// Game rule: entry always needs a clearance. (The real rule for Class D is two-way radio contact.) The boundary is the
// 4.1 NM ring drawn on the map, at any altitude.
import { ARP, xyToUV } from "../airport/kmfe";
import { KT, NM, angleDiff, fly, trackLine } from "./flight";
import { perfFor } from "./perf";
import type { Aircraft, Radio } from "./world";

export const CLASS_D_NM = 4.1;
export const HOLD_OUTSIDE_NM = 5;    // an uncleared aircraft turns away here; its turn needs up to 0.6 NM
const COMMITTED_NM = 4.7;            // a cleared aircraft inside this can no longer be kept out
const GONE_NM = 12;
export const TRANSIT_ALT_FT = 2000;
export const TRANSIT_KT = 90;
export const TRANSIT_Y = 0.5 * NM;   // the crossing line, meters north of the field: over the runway 14 threshold
const ASK_AGAIN_TICKS = 4 * 600;
const GIVE_UP_TICKS = 10 * 600;

export interface TransitState {
  to: "east" | "west";
  cleared?: boolean;
  told?: boolean;       // told to remain outside: the pilot waits and does not ask again
  waitTick?: number;    // when the pilot began waiting outside
  askedAgain?: boolean;
  entered?: boolean;
  done?: boolean;       // crossed, and clear on the other side
  leaving?: boolean;    // gave up waiting
}

const distNm = (p: { x: number; y: number }) => Math.hypot(p.x - ARP.x, p.y - ARP.y) / NM;
const bearingFromField = (p: { x: number; y: number }) => (Math.atan2(p.x - ARP.x, p.y - ARP.y) * 180) / Math.PI;

export const insideClassD = (a: Aircraft): boolean => distNm(a.pos) < CLASS_D_NM;

// The pilot is waiting for an answer to the request.
export const awaitingTransit = (a: Aircraft): boolean => {
  const t = a.transit;
  return a.phase === "transit" && !!t && !t.cleared && !t.told && !t.done && !t.leaving;
};

// The controller's answer. Returns the changed aircraft, or why the pilot cannot do it.
export function answerTransit(ac: Aircraft, approved: boolean): { ac: Aircraft } | { reason: string } {
  const t = ac.transit;
  if (ac.phase !== "transit" || !t) return { reason: "we have not requested a transition" };
  if (t.done) return { reason: "we are already clear of the class delta" };
  if (approved) {
    // the pilot goes back to the planned track; an assigned altitude or speed still stands
    const target = ac.target && { ...ac.target, headingDeg: undefined, turn: undefined };
    return { ac: { ...ac, target, transit: { to: t.to, entered: t.entered, cleared: true } } };
  }
  if (t.cleared && distNm(ac.pos) < COMMITTED_NM) return { reason: "we are already entering the class delta" };
  return { ac: { ...ac, transit: { to: t.to, told: true } } };
}

export function advanceTransit(ac: Aircraft, tick: number, out: Radio[]): Aircraft {
  let t = ac.transit!;
  const say = (text: string) => out.push({ channel: "tower", from: ac.callsign, text: `McAllen Tower, ${ac.spoken}, ${text}`, aircraftId: ac.id });
  const d = distNm(ac.pos);
  if (d < CLASS_D_NM && !t.entered) t = { ...t, entered: true };
  if (d >= CLASS_D_NM && t.entered && !t.done) {
    t = { ...t, done: true, cleared: false };
    say(`clear of the class delta to the ${bearingFromField(ac.pos) > 0 ? "east" : "west"}, good day.`);
  }

  const outbound = bearingFromField(ac.pos);
  const left = t.to === "east" ? ac.pos.y - TRANSIT_Y : TRANSIT_Y - ac.pos.y;
  let headingDeg = t.leaving ? outbound : ac.target?.headingDeg ?? trackLine(left, t.to === "east" ? 90 : 270, 1500);
  let turn = t.leaving ? undefined : ac.target?.turn;

  // No clearance: never fly inward past the holding distance. Turning right the whole time makes a circle.
  const inward = Math.abs(angleDiff(headingDeg, outbound)) > 90;
  if (!t.cleared && d >= CLASS_D_NM && d <= HOLD_OUTSIDE_NM && inward) {
    headingDeg = ac.headingDeg + 90;
    turn = "right";
    if (!t.done && t.waitTick === undefined) {
      t = { ...t, waitTick: tick };
      if (!t.told) say(`holding outside the class delta, request transition ${t.to}bound.`);
    }
  }
  if (!t.cleared && !t.done && !t.leaving && t.waitTick !== undefined) {
    const waited = tick - t.waitTick;
    if (waited >= GIVE_UP_TICKS) {
      t = { ...t, leaving: true };
      say("no clearance, remaining outside the class delta and leaving to the " + (outbound > 0 ? "east" : "west") + ".");
    } else if (waited >= ASK_AGAIN_TICKS && !t.askedAgain && !t.told) {
      t = { ...t, askedAgain: true };
      say(`still holding outside the class delta, request transition ${t.to}bound.`);
    }
  }

  const s = fly(
    { x: ac.pos.x, y: ac.pos.y, headingDeg: ac.headingDeg, speedKt: ac.speedMs / KT, altFt: ac.altFt },
    { headingDeg, turn, speedKt: ac.target?.speedKt ?? TRANSIT_KT, altFt: ac.target?.altFt ?? TRANSIT_ALT_FT },
    perfFor(ac.type),
    0.1,
  );
  const pos = { x: s.x, y: s.y };
  const far = distNm(pos);
  const gone = far > GONE_NM && (t.done || t.leaving) || far > 20;
  return {
    ...ac, transit: t, pos, ...xyToUV(pos), headingDeg: s.headingDeg, speedMs: s.speedKt * KT, altFt: s.altFt,
    phase: gone ? "gone" : "transit",
  };
}

// Where a crossing aircraft first calls: ten miles out on its track.
export function transitEntry(to: "east" | "west"): { pos: { x: number; y: number }; headingDeg: number } {
  const x = ARP.x + (to === "east" ? -10 : 10) * NM;
  return { pos: { x, y: TRANSIT_Y }, headingDeg: to === "east" ? 90 : 270 };
}
