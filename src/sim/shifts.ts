// The three shifts (scenario plan step 3 to 6). Plain data, so the traffic director, the spawner and the menu can all
// read it without importing each other.

export const SHIFT_NAMES = ["quiet", "training", "rush"] as const;
export type ShiftName = (typeof SHIFT_NAMES)[number];

export function isShiftName(s: string): s is ShiftName {
  return (SHIFT_NAMES as readonly string[]).includes(s);
}

export interface ShiftProfile {
  label: string;
  arrivalGapMin: [number, number];  // airline arrivals: minutes between them, low and high, between banks
  bank?: { everyMin: number; lengthMin: number; gapMin: [number, number] }; // a wave of arrivals, e.g. every 20 minutes
  departuresPerHour: number;        // airline departures from a free gate
  flightSchoolPerHour: number;      // flight school Cessnas that call for taxi
  visitorsPerHour: number;          // light aircraft that fly in from outside and land
  transitsPerHour: number;          // light aircraft that ask to cross the Class D without landing
  maxFlightSchool: number;          // most flight school Cessnas on the ground or in the air at once
}

export const SHIFTS: Record<ShiftName, ShiftProfile> = {
  quiet: { label: "Quiet morning", arrivalGapMin: [5, 8], departuresPerHour: 4, flightSchoolPerHour: 1, visitorsPerHour: 1, transitsPerHour: 2, maxFlightSchool: 2 },
  training: { label: "Training day", arrivalGapMin: [8, 12], departuresPerHour: 2, flightSchoolPerHour: 6, visitorsPerHour: 2, transitsPerHour: 2, maxFlightSchool: 3 },
  rush: {
    label: "Airline rush",
    arrivalGapMin: [5, 7],
    bank: { everyMin: 20, lengthMin: 8, gapMin: [1, 2] },
    departuresPerHour: 12,
    flightSchoolPerHour: 2,
    visitorsPerHour: 1,
    transitsPerHour: 2,
    maxFlightSchool: 3,
  },
};

export const DIRECTOR_CHECK_TICKS = 30 * 10; // the director makes its draws every 30 seconds
export const FIRST_DIRECTOR_TICK = 60 * 10;  // the first check comes one minute in
