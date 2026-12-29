// Basic approach phrases (catalog section 8.1 to 8.4): squawk, headings, altitudes and speeds.
// Each family only recognizes a phrase and returns its standard form. Nothing changes in the simulation.
import { Family, FIX, shout, whole } from "./shared";

const W = "zero|one|two|three|four|five|six|seven|eight|nine|niner|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty";
const NUM = `(?:\\d+|(?:${W})(?: (?:${W}))*)`;
const ALT = "(\\d{3,5}|flight level \\d{3})";
const DIR8 = "(?:north|south|east|west|northeast|northwest|southeast|southwest)";

// Slot checks. Missing groups count as invalid.
const hdgOk = (s?: string) => s !== undefined && Number(s) >= 1 && Number(s) <= 360;
const spdOk = (s?: string) => s !== undefined && Number(s) >= 100 && Number(s) <= 400;
const degOk = (s?: string) => s !== undefined && Number(s) >= 1 && Number(s) <= 180;
const altOk = (s?: string): boolean => {
  if (s === undefined) return false;
  if (s.startsWith("flight level")) return Number(s.slice(13)) >= 1 && Number(s.slice(13)) <= 600;
  return Number(s) >= 1000 && Number(s) <= 60000 && Number(s) % 100 === 0;
};

// Standard form: the matched body, capitalized, with ILS in capitals.
const ils = (s: string) => s.replace(/\bils\b/g, "ILS");
const std = (m: RegExpMatchArray): string => ils(whole(m));

export const FAMILIES: Family[] = [
  // 8.1 Identification and transponder
  [/^squawk (vfr|1200)$/, () => "Squawk VFR"],
  [/^squawk [0-7]{4}( and ident)?$/, std],
  [/^(squawk )?ident$/, () => "Ident"],
  [/^(squawk standby|squawk normal|stop squawk)$/, () => "Squawk standby"],
  [/^(squawk altitude|stop altitude squawk)$/, () => "Squawk altitude"],
  [/^(reset transponder|your transponder appears inoperative, reset), squawk [0-7]{4}$/, std],
  [new RegExp(`^radar contact(?:, ${NUM} miles ${DIR8} of [a-z]+(?: [a-z]+)*)?$`), std],
  [/^radar contact lost(, squawk ([0-7]{4}|vfr|standby|normal|altitude))?$/, std],
  [/^(radar service terminated(, squawk vfr)?(, frequency change approved)?|flight following terminated)$/, std],

  // 8.2 Headings and navigation
  [/^(?:(?:turn|come) (left|right) heading|(left|right) heading|come (right) to) (\d{3})$/, (m) => (hdgOk(m[4]) ? std(m) : null)],
  [/^(?:fly )?heading (\d{3})$/, (m) => (hdgOk(m[1]) ? std(m) : null)],
  [/^(?:fly|maintain) present heading$/, std],
  [/^(?:turn (\d{1,3}) degrees (?:left|right)|(\d{1,3}) degrees (?:left|right)|turn (?:left|right) (\d{1,3}) degrees)$/, (m) => (degOk(m[1] ?? m[2] ?? m[3]) ? std(m) : null)],
  [/^vector to final approach course$/, std],
  [/^vectors? (?:for the )?ils runway (0[1-9]|[12][0-9]|3[0-6])[lcr]?$/, std],
  [/^vectors? for (?:spacing|traffic)$/, std],
  [/^expect vectors across final for (?:spacing|traffic|sequencing|separation)$/, std],
  [new RegExp(`^(?:cleared direct|proceed direct|when able, proceed direct) ${FIX}$`), shout],
  [/^resume own navigation$/, std],
  [/^deviation (\d{1,3}) degrees (?:left|right) approved, advise clear of weather$/, (m) => (degOk(m[1]) ? std(m) : null)],
  [/^deviations left and right approved$/, std],

  // 8.3 Altitude (VFR altitude, A-VFRALT, belongs to another worker)
  [new RegExp(`^(?:descend and maintain|descend to|down to) ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],
  [new RegExp(`^(?:climb and maintain|climb to|up to) ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],
  [new RegExp(`^(?:maintain|stay at) ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],
  [new RegExp(`^(?:descend at pilot'?s discretion, maintain|pilot'?s discretion) ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],
  [new RegExp(`^cross ${FIX} at (?:or (?:above|below) |and maintain )?${ALT}$`), (m) => (altOk(m[2]) ? shout(m) : null)],
  [/^expedite (?:climb|descent)$/, std],
  [new RegExp(`^(?:expedite|good rate) through ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],
  [/^(?:say altitude|verify altitude)$/, std],
  [new RegExp(`^verify at ${ALT}$`), (m) => (altOk(m[1]) ? std(m) : null)],

  // 8.4 Speed
  [/^(?:reduce speed to|slow to|speed|reduce speed) (\d{3})(?: knots)?$/, (m) => (spdOk(m[1]) ? std(m) : null)],
  [/^increase speed to (\d{3})$/, (m) => (spdOk(m[1]) ? std(m) : null)],
  [/^(?:maintain (\d{3}) knots(?: or greater)?|do not exceed (\d{3}) knots)$/, (m) => (spdOk(m[1] ?? m[2]) ? std(m) : null)],
  [/^maintain present speed$/, std],
  [new RegExp(`^(?:maintain (\\d{3}) knots|(\\d{3})) until (?:${FIX}|\\d+ mile final)$`), (m) => (spdOk(m[1] ?? m[2]) ? shout(m) : null)],
  [/^(?:maintain (?:maximum|best) forward speed|best forward speed)$/, std],
  [/^maintain slowest practical speed$/, std],
  [/^resume normal speed$/, std],
  [/^delete speed restrictions$/, std],
  [/^say (?:airspeed|speed)$/, std],
];
