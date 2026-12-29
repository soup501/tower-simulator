// Pushback sub-clauses, start, hold push, delay advisories, and IFR clearance (catalog 6.1 and 6.2).
// Recognition only: each family returns a readable phrase and never changes simulation state.
// Pushback approval itself is an action handled elsewhere, so it is not a family here.
import { Family, cap, whole, FIX } from "./shared";

const DIR = "(north|northeast|east|southeast|south|southwest|west|northwest)";
const DEST = "([a-z]+(?: [a-z]+){0,4})";
const WORDS = "[a-z]+(?: [a-z]+){0,3}";
const ROUTE = "[a-z0-9]+(?: [a-z0-9]+){0,5}";

// Altitude in feet, 100 to 60000.
const altOk = (s: string): boolean => Number(s) >= 100 && Number(s) <= 60000;
// Departure frequency in the VHF range, e.g. 126.55.
const freqOk = (s: string): boolean => Number(s) >= 118 && Number(s) <= 136.975;
// Squawk code: four octal digits.
const squawkOk = (s: string): boolean => /^[0-7]{4}$/.test(s);
// Minutes between 1 and 180.
const minOk = (s: string): boolean => Number(s) >= 1 && Number(s) <= 180;
// Time of day as four digits, hhmm.
const hhmmOk = (s: string): boolean => Number(s.slice(0, 2)) < 24 && Number(s.slice(2)) < 60;
// Fix names in capitals, e.g. FATOR.
const fixCaps = (s: string): string => s.replace(new RegExp(FIX, "g"), (w) => w.toUpperCase());

export const FAMILIES: Family[] = [
  // G-PUSHDIR: pushback approved, face {direction}; tail and nose alternatives.
  [new RegExp(`^pushback approved, (face|tail|nose) ${DIR}$`), (m) => `Pushback approved, ${m[1]} ${m[2]}`],
  [new RegExp(`^(face|tail|nose) ${DIR}$`), (m) => cap(m[0])],

  // G-START: start only, never a push.
  [/^start (up )?approved$/, whole],
  [/^start engines$/, whole],
  [/^start engines, advise when ready to taxi$/, whole],

  // G-HOLDPUSH: push denied or stopped, with an optional reason.
  [/^(hold your push|hold push|hold at the gate|stop your push)(, (?:for|due to) [a-z]+(?: [a-z]+){0,3})?$/, (m) => `Hold your push${m[2] ?? ""}`],

  // G-ADVISE: pilot will call.
  [/^(advise|call) (when )?ready to taxi$/, () => "Advise when ready to taxi"],

  // G-DELAY: advisory.
  [new RegExp(`^expect a (\\d{1,3}) minute delay due to (${WORDS})$`), (m) => (minOk(m[1]) ? `Expect a ${m[1]} minute delay due to ${m[2]}` : null)],
  [/^expect engine start in (\d{1,3}) minutes$/, (m) => (minOk(m[1]) ? `Expect engine start in ${m[1]} minutes` : null)],

  // G-IFR: sub-clauses, then the full clearance. Not taxi or takeoff.
  [new RegExp(`^cleared to ${DEST} airport as filed$`), (m) => `Cleared to ${m[1]} airport as filed`],
  [/^departure frequency (\d{3}\.\d{1,3})$/, (m) => (freqOk(m[1]) ? `Departure frequency ${m[1]}` : null)],
  [
    new RegExp(`^cleared to ${DEST} airport as filed, maintain (\\d{3,5})(?:, expect (\\d{3,5}) (\\d{1,3}) minutes after departure)?, departure frequency (\\d{3}\\.\\d{1,3}), squawk (\\d{4})$`),
    (m) => {
      if (!altOk(m[2]) || !freqOk(m[5]) || !squawkOk(m[6])) return null;
      if (m[3] !== undefined && (!altOk(m[3]) || !minOk(m[4]))) return null;
      const expect = m[3] === undefined ? "" : `, expect ${m[3]} ${m[4]} minutes after departure`;
      return `Cleared to ${m[1]} airport as filed, maintain ${m[2]}${expect}, departure frequency ${m[5]}, squawk ${m[6]}`;
    },
  ],

  // G-AMEND: changes the clearance.
  [/^amend altitude, maintain (\d{3,5})$/, (m) => (altOk(m[1]) ? `Amend altitude, maintain ${m[1]}` : null)],
  [
    new RegExp(`^change (${ROUTE}) to read (${ROUTE}), rest of route unchanged$`),
    (m) => fixCaps(`Change ${m[1]} to read ${m[2]}, rest of route unchanged`),
  ],

  // G-HFR: no departure yet. The sub-clauses are recognized alone too.
  [
    /^hold for release(?:, expect (\d{1,3}) minute departure delay)?$/,
    (m) => (m[1] === undefined ? "Hold for release" : minOk(m[1]) ? `Hold for release, expect ${m[1]} minute departure delay` : null),
  ],
  [
    /^expect (?:(\d{1,3}) minute )?departure delay$/,
    (m) => (m[1] === undefined ? "Expect departure delay" : minOk(m[1]) ? `Expect ${m[1]} minute departure delay` : null),
  ],

  // G-RELEASE: ends the hold. Not a takeoff clearance.
  [
    /^released for departure(?: at (\d{4}))?$/,
    (m) => (m[1] === undefined ? "Released for departure" : hhmmOk(m[1]) ? `Released for departure at ${m[1]}` : null),
  ],
];
