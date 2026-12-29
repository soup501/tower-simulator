// Danger radar: warnings from the current picture. Pure. It never changes an aircraft or the world.
// Two kinds: TOO CLOSE (now inside 3 NM and 1,000 ft) and COLLISION COURSE (the closest approach in the
// next 90 seconds is inside 1.5 NM and 500 ft apart at present). Vertical rate is not modelled, so the
// altitude test uses current altitudes.
import { NM } from "./flight";
import { isFlying } from "./safety";
import type { Aircraft } from "./world";

export const TOO_CLOSE_NM = 3;
export const TOO_CLOSE_FT = 1000;
export const LOOKAHEAD_S = 90;
export const CPA_NM = 1.5;
export const CPA_FT = 500;

export interface Danger {
  a: string;                     // aircraft ids, sorted
  b: string;
  kind: "too_close" | "collision_course";
  nm: number;                    // separation now (too close) or at closest approach (collision course)
  ft: number;                    // altitude separation now
  inSeconds: number;             // 0 when too close; time to the closest approach otherwise
}

// Ground velocity in metres per second, east and north (heading is true, measured clockwise from north).
function velocity(a: Aircraft): { x: number; y: number } {
  const r = (a.headingDeg * Math.PI) / 180;
  return { x: a.speedMs * Math.sin(r), y: a.speedMs * Math.cos(r) };
}

// Every danger among the flying aircraft, one entry per pair. Too close takes priority over a collision course.
export function dangers(aircraft: Record<string, Aircraft>): Danger[] {
  const flying = Object.values(aircraft).filter(isFlying).sort((p, q) => (p.id < q.id ? -1 : 1));
  const out: Danger[] = [];
  for (let i = 0; i < flying.length; i++) {
    for (let j = i + 1; j < flying.length; j++) {
      const a = flying[i];
      const b = flying[j];
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const ft = Math.abs(a.altFt - b.altFt);
      const nowNm = Math.hypot(dx, dy) / NM;
      const pair = { a: a.id, b: b.id };
      if (nowNm < TOO_CLOSE_NM && ft < TOO_CLOSE_FT) {
        out.push({ ...pair, kind: "too_close", nm: nowNm, ft, inSeconds: 0 });
        continue;
      }
      const va = velocity(a);
      const vb = velocity(b);
      const rvx = vb.x - va.x;
      const rvy = vb.y - va.y;
      const vv = rvx * rvx + rvy * rvy;
      if (vv < 1e-6 || ft >= CPA_FT) continue;
      // time of closest approach, held to the next 90 seconds
      const t = Math.min(LOOKAHEAD_S, Math.max(0, -(dx * rvx + dy * rvy) / vv));
      const cpaNm = Math.hypot(dx + rvx * t, dy + rvy * t) / NM;
      if (cpaNm < CPA_NM) out.push({ ...pair, kind: "collision_course", nm: cpaNm, ft, inSeconds: Math.round(t) });
    }
  }
  return out;
}
