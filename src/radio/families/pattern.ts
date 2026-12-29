// Phrase families for §7.2 Pattern and sequencing. Recognition only: every phrase returns its
// standard form and changes nothing in the simulation. Pattern is LATER, so these are not executed.
import { cap } from "./shared";
import type { Family } from "./shared";

// Runways at KMFE. Any other runway number is refused.
const RUNWAYS = ["14", "18", "32", "36"];
const NUMBER_WORDS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const DIGIT_WORDS: Record<string, string> = Object.fromEntries(Object.entries(NUMBER_WORDS).map(([w, d]) => [d, w]));
const NUM = "(?:[1-9]|one|two|three|four|five|six|seven|eight|nine)";
// Report positions: midfield, a leg, final, n mile final, the airport in sight.
const POS = `(?:midfield(?: (?:left|right) downwind)?|(?:left|right) (?:downwind|base|crosswind)|final|${NUM} mile final|the airport in sight)`;
// Traffic to follow: "a skyhawk on base", "the 737 on three mile final".
const TRAFFIC = `(?:a|the) [a-z0-9]+(?: (?:on|at) (?:(?:left |right )?(?:base|downwind|crosswind|final|midfield)|${NUM} mile final))?`;

// Spoken numbers to digits, for the readable form: "three mile final" -> "3 mile final".
const digits = (s: string): string => s.replace(/\b(one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => NUMBER_WORDS[w]);
// Digit to spoken number: "2" -> "two".
const wordOf = (n: string): string => DIGIT_WORDS[n] ?? n;

// " runway 14" for a valid runway, "" when none was said, null when the runway is not one at KMFE.
const runway = (rw: string | undefined): string | null => {
  if (rw === undefined) return "";
  return RUNWAYS.includes(rw) ? ` runway ${rw}` : null;
};

export const FAMILIES: Family[] = [
  // T-ENTER: pattern entry, not a landing clearance. "join" is accepted and read as "enter".
  [new RegExp(String.raw`^(?:enter|join) (left|right) (downwind|base|crosswind) runway (\d{2})(?:, report (${POS}))?$`), (m) => {
    const rw = runway(m[3]);
    if (rw === null) return null;
    return cap(`enter ${m[1]} ${m[2]}${rw}`) + (m[4] ? `, report ${digits(m[4])}` : "");
  }],
  // T-ENTER alt: "enter {n} mile left base".
  [new RegExp(String.raw`^enter (${NUM}) mile (left|right) base(?: runway (\d{2}))?$`), (m) => {
    const rw = runway(m[3]);
    return rw === null ? null : `Enter ${digits(m[1])} mile ${m[2]} base${rw}`;
  }],

  // T-STRAIGHT: straight-in. Not a clearance to land.
  [/^make straight in(?: runway (\d{2}))?$/, (m) => {
    const rw = runway(m[1]);
    return rw === null ? null : `Make straight in${rw}`;
  }],
  // T-STRAIGHT alt: "runway 14, straight in approved".
  [/^(?:runway (\d{2}), )?straight in approved$/, (m) => {
    const rw = runway(m[1]);
    return rw === null ? null : `Make straight in${rw}`;
  }],

  // T-TRAFFICDIR: pattern direction.
  [/^make (right|left) traffic(?: runway (\d{2}))?$/, (m) => {
    const rw = runway(m[2]);
    return rw === null ? null : `Make ${m[1]} traffic${rw}`;
  }],
  // T-TRAFFICDIR alt: "runway 32, right traffic approved".
  [/^(?:runway (\d{2}), )?(right|left) traffic approved$/, (m) => {
    const rw = runway(m[1]);
    return rw === null ? null : `Make ${m[2]} traffic${rw}`;
  }],

  // T-REPORT: the pilot will report the position.
  [new RegExp(String.raw`^report (${POS})$`), (m) => `Report ${digits(m[1])}`],
  // T-REPORT alt: "call your base".
  [/^call your base$/, () => "Call your base"],

  // T-EXTEND: fly downwind until told. The tail tells the pilot the tower will call the base turn.
  [/^(?:extend|continue) (?:your )?downwind(, (?:tower will|i will|i ?ll) call your base)?$/, (m) =>
    `Extend downwind${m[1] ? ", tower will call your base" : ""}`],

  // T-SHORTAPP: shorter final.
  [/^(?:make short approach|short approach approved)$/, () => "Make short approach"],

  // T-BASE: turn base. Not a landing clearance.
  [/^(?:turn base(?: leg)?(?: now)?|base approved)$/, () => "Turn base"],

  // T-360: spacing turn. Left or right three-sixty, or two-seventy.
  [/^make (?:a )?(left|right) (three sixty|360|two seventy|270)(?: for spacing)?$/, (m) => {
    const kind = m[2] === "three sixty" || m[2] === "360" ? "three-sixty" : "two-seventy";
    return `Make ${m[1]} ${kind}`;
  }],

  // T-CIRCLE: delay near the airport.
  [/^circle the airport$/, () => "Circle the airport"],

  // T-SEQ: order only. "you're number two" or "number two, follow {traffic}".
  [new RegExp(String.raw`^(?:you are |you re |youre )?number (${NUM})(?:,? (?:follow|following) (${TRAFFIC}))?$`), (m) => {
    const head = `Number ${wordOf(m[1])}`;
    return m[2] ? `${head}, follow ${digits(m[2])}` : head;
  }],

  // T-SPEED: spacing on final.
  [/^(?:reduce to|slow to) (final approach speed|slowest practical speed)$/, (m) => `Reduce to ${m[1]}`],
  [/^keep your speed up$/, () => "Keep your speed up"],
  [/^slowest practical speed$/, () => "Reduce to slowest practical speed"],

  // T-OUTSIDE: do not enter delta airspace.
  [/^remain outside delta airspace and stand by$/, () => "Remain outside delta airspace and stand by"],
  [/^remain outside the class delta$/, () => "Remain outside the class delta"],
];
