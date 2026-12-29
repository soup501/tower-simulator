// Shared flight model for airborne aircraft: targets are turned into motion within performance limits.
// Headings are true degrees, positions are meters east and north of the runway 14/32 midpoint.
export const KT = 0.514444;
export const NM = 1852;
export const FIELD_ELEV_FT = 107;
export const COURSE_MAG = 137; // charted ILS runway 14 course
// Runway 14 course is 140.61 true; the charted 137 magnetic gives 3.6 degrees of variation.
export const MAG_VAR = 3.6;
const RAD = Math.PI / 180;

export interface FlightPerf {
  accelKts: number; decelKts: number;   // knots per second
  climbFpm: number; descentFpm: number;
  turnDps: number;                      // degrees per second
}
export interface FlightState { x: number; y: number; headingDeg: number; speedKt: number; altFt: number }
export interface Targets { headingDeg: number; speedKt: number; altFt: number; turn?: "left" | "right" }

export const norm360 = (a: number) => ((a % 360) + 360) % 360;
// Signed shortest turn from `from` to `to`, -180..180. Positive is right.
export const angleDiff = (to: number, from: number) => ((to - from + 540) % 360 + 360) % 360 - 180;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// Moves one aircraft toward its targets for dt seconds. Headings are true.
export function fly(s: FlightState, t: Targets, p: FlightPerf, dt: number): FlightState {
  let error = angleDiff(t.headingDeg, s.headingDeg);
  // A commanded direction is obeyed even when it is the long way round.
  if (t.turn === "right" && error < -1) error += 360;
  if (t.turn === "left" && error > 1) error -= 360;
  const headingDeg = norm360(s.headingDeg + clamp(error, -p.turnDps * dt, p.turnDps * dt));
  const speedKt = s.speedKt + clamp(t.speedKt - s.speedKt, -p.decelKts * dt, p.accelKts * dt);
  const altFt = s.altFt + clamp(t.altFt - s.altFt, (-p.descentFpm * dt) / 60, (p.climbFpm * dt) / 60);
  const m = speedKt * KT * dt;
  return { x: s.x + Math.sin(headingDeg * RAD) * m, y: s.y + Math.cos(headingDeg * RAD) * m, headingDeg, speedKt, altFt };
}

// Heading that joins and follows a line. `left` is how far left of the line the aircraft is, in
// meters, looking along `courseDeg`. A smaller `lookaheadM` joins more sharply.
export function trackLine(left: number, courseDeg: number, lookaheadM: number, maxAngle = 45): number {
  return norm360(courseDeg + clamp(Math.atan(left / lookaheadM) / RAD, -maxAngle, maxAngle));
}

export const turnRadiusM = (speedKt: number, turnDps: number) => (speedKt * KT) / (turnDps * RAD);

// Altitude on a 3 degree path, `distM` meters from the threshold.
export const glideFt = (distM: number) => FIELD_ELEV_FT + (Math.tan(3 * RAD) * Math.max(0, distM)) / 0.3048;

// Magnetic to true and back. Headings are kept in 0..360.
export const magToTrue = (mag: number) => norm360(mag + MAG_VAR);
export const trueToMag = (tru: number) => norm360(tru - MAG_VAR);
