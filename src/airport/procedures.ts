// Approach fixes and the approach gate for runway 14 (plan 9.1). All points lie on the runway 14
// extended centerline in runway-frame meters: u = THRESHOLD_U minus the distance, v = 0.
//
// The distances are the game's own, measured from the threshold. The published I-MFE DME values are
// 12.4, 6.8 and 2.7 NM. Those assume a DME that reads 1.1 NM at the threshold, which is an estimate.
// One check supports it: a 3 degree path is near 2,000 ft at MISSI, and 2,000 ft is the published
// altitude there. The Help panel marks these distances as approximate. Do not turn DME readings into
// positions (airport-and-traffic.md).
import { RUNWAY_14_32, RUNWAY_DIR } from "./kmfe";
import { NM } from "../sim/flight";

export type FixId = "FATOR" | "MISSI" | "LOBIC";

export const THRESHOLD_U = -RUNWAY_14_32.lengthM / 2;
// True course of runway 14, degrees.
export const COURSE_TRUE = (Math.atan2(RUNWAY_DIR.x, RUNWAY_DIR.y) * 180 / Math.PI + 360) % 360;

// Game distances from the threshold, NM (plan 9.1, right-hand column).
export const FIX_NM: Record<FixId, number> = { FATOR: 11.3, MISSI: 5.7, LOBIC: 1.6 };
export const APPROACH_GATE_NM = 6.7;

export const FIXES: Record<FixId, { id: FixId; u: number; v: number }> = {
  FATOR: { id: "FATOR", u: THRESHOLD_U - FIX_NM.FATOR * NM, v: 0 },
  MISSI: { id: "MISSI", u: THRESHOLD_U - FIX_NM.MISSI * NM, v: 0 },
  LOBIC: { id: "LOBIC", u: THRESHOLD_U - FIX_NM.LOBIC * NM, v: 0 },
};

// The gate is one NM outside MISSI and at least 5 NM from the threshold.
export const APPROACH_GATE_U = THRESHOLD_U - APPROACH_GATE_NM * NM;
