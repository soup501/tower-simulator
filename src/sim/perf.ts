// Performance by aircraft class. Tuned game values, not certified performance.
// Climb rates match the climbFtPerTick values the takeoff model used before this table.
import type { FlightPerf } from "./flight";

export interface AircraftPerf extends FlightPerf {
  patternAltFt: number;     // MSL
  patternWidthM: number;    // W: distance from the runway 14 centerline to the downwind leg
  baseAftM: number;         // base turn, meters before the threshold
  lineTrackM: number;       // L: lookahead distance for tracking a line
  captureTolM: number;      // final-capture tolerance
  downwindKt: number;
  baseKt: number;
  finalKt: number;
  climbKt: number;          // climb-out speed
}

export const JET_PERF: AircraftPerf = {
  accelKts: 1, decelKts: 1,
  climbFpm: 2400, descentFpm: 1500,
  turnDps: 3,
  patternAltFt: 1600,
  patternWidthM: 3704,
  baseAftM: 4630,
  lineTrackM: 900,
  captureTolM: 60,
  downwindKt: 170, baseKt: 150, finalKt: 130,
  climbKt: 200,             // speed after takeoff, accelerating to this on climb-out
};

export const LIGHT_PERF: AircraftPerf = {
  accelKts: 1, decelKts: 1,
  climbFpm: 720, descentFpm: 700,
  turnDps: 6,
  patternAltFt: 1100,
  patternWidthM: 1200,
  baseAftM: 1300,
  lineTrackM: 300,
  captureTolM: 40,
  downwindKt: 90, baseKt: 75, finalKt: 65,
  climbKt: 80,
};

export const perfFor = (type: string): AircraftPerf => (type === "C172" ? LIGHT_PERF : JET_PERF);
