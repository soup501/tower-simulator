// Approach, VFR, holding and separation phrases (catalog 8.5 and 8.6).
// Each family only recognizes a standard phrase and returns its readable form. Nothing is granted here.
import { FIX, shout, whole, type Family } from "./shared";

const RW = "(\\d{1,2}[lcr]?)";
const DIR = "(north|south|east|west|northeast|northwest|southeast|southwest)";
const ALT = "(\\d{3,5})";
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const DIST = `(\\d{1,2}|${WORDS.join("|")})`;

// Every pattern is anchored at both ends.
const A = (s: string): RegExp => new RegExp(`^${s}$`);

// Slot checks. Each returns the slot text when valid, otherwise null.
const runway = (s: string): string | null => {
  const n = parseInt(s, 10);
  return n >= 1 && n <= 36 ? s.toUpperCase() : null;
};
const altitude = (s: string): string | null => {
  const n = Number(s);
  return n >= 100 && n <= 60000 && n % 100 === 0 ? s : null;
};
// Distance in miles, as digits or a spoken word.
const dist = (s: string): string | null => {
  const n = WORDS.indexOf(s) + 1 || Number(s);
  return n >= 1 && n <= 60 ? s : null;
};
// Zulu time as four digits, e.g. 1510.
const hhmm = (s: string): string | null => {
  const hh = Number(s.slice(0, 2));
  const mm = Number(s.slice(2));
  return hh < 24 && mm < 60 ? s : null;
};
const clockHour = (s: string): string | null => (Number(s) >= 1 && Number(s) <= 12 ? s : null);

export const FAMILIES: Family[] = [
  // 8.5 Approaches. These are phrases only. An approach clearance is never granted here.
  [A(`expect ils runway ${RW} approach`), (m) => runway(m[1]) && `Expect ILS runway ${runway(m[1])} approach`],
  [A(`expect vectors ils runway ${RW}`), (m) => runway(m[1]) && `Expect vectors ILS runway ${runway(m[1])}`],
  [A(`expect visual approach runway ${RW}`), (m) => runway(m[1]) && `Expect visual approach runway ${runway(m[1])}`],

  [A(`cleared ils runway ${RW} approach`), (m) => runway(m[1]) && `Cleared ILS runway ${runway(m[1])} approach`],
  [A(`cleared for the ils runway ${RW}`), (m) => runway(m[1]) && `Cleared ILS runway ${runway(m[1])} approach`],
  [A(`cleared ils runway ${RW}`), (m) => runway(m[1]) && `Cleared ILS runway ${runway(m[1])} approach`],

  [A(`cleared localizer runway ${RW} approach`), (m) => runway(m[1]) && `Cleared localizer runway ${runway(m[1])} approach`],
  [A(`cleared localizer approach runway ${RW}`), (m) => runway(m[1]) && `Cleared localizer approach runway ${runway(m[1])}`],

  // Clauses of the A-PTAC instruction. The turn-heading clause belongs to the heading families.
  [A(`${DIST} miles from ${FIX}`), (m) => dist(m[1]) && shout(m)],
  [A(`maintain ${ALT} until established on the localizer`), (m) => altitude(m[1]) && `Maintain ${m[1]} until established on the localizer`],
  [A(`maintain ${ALT} until established`), (m) => altitude(m[1]) && `Maintain ${m[1]} until established`],

  // A-JOIN is interception only. It is never an approach clearance.
  [A(`intercept the localizer runway ${RW}`), (m) => runway(m[1]) && `Intercept the localizer runway ${runway(m[1])}`],
  [A(`join the localizer`), () => "Join the localizer"],
  [A(`join the runway ${RW} localizer`), (m) => runway(m[1]) && `Join the runway ${runway(m[1])} localizer`],

  [A(`cleared straight in ils runway ${RW} approach`), (m) => runway(m[1]) && `Cleared straight-in ILS runway ${runway(m[1])} approach`],

  [A(`report established`), () => "Report established"],
  [A(`report established on the localizer`), () => "Report established on the localizer"],

  // Field sighting. The "do you have the field in sight" question is not matched.
  [A(`airport is at (\\d{1,2}) o ?clock`), (m) => clockHour(m[1]) && `Airport is at ${m[1]} o'clock`],
  [A(`${DIST} miles`), (m) => dist(m[1]) && `${m[1]} miles`],
  [A(`report it in sight`), () => "Report it in sight"],
  [A(`report the airport in sight`), () => "Report the airport in sight"],

  [A(`cleared visual approach runway ${RW}`), (m) => runway(m[1]) && `Cleared visual approach runway ${runway(m[1])}`],
  [A(`cleared for the visual runway ${RW}`), (m) => runway(m[1]) && `Cleared visual approach runway ${runway(m[1])}`],

  [A(`circle to runway ${RW}`), (m) => runway(m[1]) && `Circle to runway ${runway(m[1])}`],

  [A(`cancel approach clearance`), () => "Cancel approach clearance"],
  [A(`approach clearance cancelled`), () => "Approach clearance cancelled"],

  [A(`execute missed approach`), () => "Execute missed approach"],

  [A(`i show you (left|right) of the final approach course`), (m) => `I show you ${m[1]} of the final approach course`],
  [A(`${DIST} miles (left|right) of course`), (m) => dist(m[1]) && `${m[1]} miles ${m[2]} of course`],
  [A(`say intentions`), () => "Say intentions"],

  // 8.6 VFR service, holding and separation
  [A(`maintain vfr`), () => "Maintain VFR"],
  [A(`maintain vfr conditions`), () => "Maintain VFR conditions"],
  [A(`remain vfr`), () => "Remain VFR"],
  [A(`maintain vfr at or below ${ALT}`), (m) => altitude(m[1]) && `Maintain VFR at or below ${m[1]}`],

  [A(`practice approach approved`), () => "Practice approach approved"],
  [A(`no separation services provided`), () => "No separation services provided"],

  [A(`proceed ${DIR}bound`), (m) => whole(m)],
  [A(`proceed on course`), () => "Proceed on course"],
  [A(`continue inbound`), () => "Continue inbound"],

  [A(`number (one|two|three|four|five|six|seven|eight|nine|\\d)`), (m) => whole(m)],
  [A(`follow the (?!runway )(?:[a-z]+ )?[a-z]*\\d{2,4}`), (m) => whole(m)],
  [A(`follow the (?!runway )(?:[a-z]+ )?[a-z]*\\d{2,4} on ${DIST} mile final`), (m) => dist(m[1]) && whole(m)],

  [A(`maintain visual separation`), () => "Maintain visual separation"],

  [A(`hold ${DIR} of ${FIX}`), (m) => shout(m)],
  [A(`hold ${DIR} of ${FIX} as published`), (m) => shout(m)],
  [A(`hold ${DIR} as published`), (m) => whole(m)],
  [A(`cleared to ${FIX}`), (m) => shout(m)],
  [A(`(left|right) turns`), (m) => whole(m)],

  [A(`expect further clearance (\\d{4})`), (m) => hhmm(m[1]) && `Expect further clearance ${m[1]}`],
];
