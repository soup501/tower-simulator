// Crossing, holding, following and taxi-in phrases (catalog §6.4 and §6.5). Each family only
// recognizes a clause and returns its standard form. Nothing here changes aircraft state.
import { CROSSING_AT, parseRoute, splitCross, taxiwayName } from "../taxiways";
import type { Family } from "./shared";

// Questions and negations never match: "can you hold position", "do not hold position".
const NEG = String.raw`(?!.*\b(?:not|don't|cannot|can't|negative|unable|do you|can you|are you|where|what)\b)`;
// A taxiway as it appears once "taxiway" is removed: "alpha", "charlie two", "c2", "charlie 2".
const TWY = String.raw`((?:alpha|alfa|charlie|delta|[acd])(?: ?(?:one|two|three|four|\d))?)`;
const RUNWAY_HOLD = "(14|18|36)";
const RUNWAY_CROSS = "(18|36)";
// "the cessna", "the cessna ahead", "the 737".
const TRAFFIC = String.raw`(the [a-z0-9]+(?: [a-z0-9]+)?)`;
// Free text after a comma, such as a reason or a traffic call.
const TEXT = String.raw`([a-z0-9][a-z0-9 ,]*)`;
const PLACE = String.raw`((?:the )?(?:gate(?: [a-z0-9]+(?: [a-z]+)?)?|parking|ramp|flight school))`;

const DIGIT_WORD: Record<string, string> = { "1": "one", "2": "two", "3": "three", "4": "four" };
const LETTER_WORD: Record<string, string> = { A: "Alpha", C: "Charlie", D: "Delta" };

// "C2" -> "Charlie two", "A" -> "Alpha".
function spoken(name: string): string {
  const digit = name.slice(1);
  return digit ? `${LETTER_WORD[name[0]]} ${DIGIT_WORD[digit]}` : LETTER_WORD[name[0]];
}
const spokenRoute = (route: string[]): string => route.map(spoken).join(", ");

// A crossing point must be C1, C2 or D. Anything else is refused.
function crossAt(token: string): string | null {
  const name = taxiwayName(token);
  return name && CROSSING_AT.includes(name) ? name : null;
}

export const FAMILIES: Family[] = [
  // G-CROSS, and "+ promptly" (cross ... without delay).
  [
    new RegExp(`^${NEG}cross runway ${RUNWAY_CROSS}(?: at ${TWY})?( without delay)?$`),
    (m) => {
      let out = `Cross runway ${m[1]}`;
      if (m[2] !== undefined) {
        const at = crossAt(m[2]);
        if (!at) return null;
        out += ` at ${spoken(at)}`;
      }
      return m[3] ? `${out} without delay` : out;
    },
  ],
  // G-HOLDSHORT at a runway, optionally at a crossing taxiway and with traffic.
  [
    new RegExp(`^${NEG}hold short (?:of )?runway ${RUNWAY_HOLD}(?: at ${TWY})?(?:, ${TEXT})?$`),
    (m) => {
      let out = `Hold short of runway ${m[1]}`;
      if (m[2] !== undefined) {
        const at = crossAt(m[2]);
        if (!at) return null;
        out += ` at ${spoken(at)}`;
      }
      return m[3] ? `${out}, ${m[3]}` : out;
    },
  ],
  [new RegExp(`^${NEG}hold short (?:of )?the runway$`), () => "Hold short of the runway"],
  // G-HOLDSHORT of a taxiway, as listed under "also accept".
  [
    new RegExp(`^${NEG}hold short ${TWY}$`),
    (m) => {
      const name = taxiwayName(m[1]);
      return name ? `Hold short ${spoken(name)}` : null;
    },
  ],
  // G-HOLDPOS, and its alternatives "stop", "stop there", "stop taxi".
  [
    new RegExp(`^${NEG}(?:hold (?:your )?position|stop(?: there| taxi)?)(?:, ${TEXT})?$`),
    (m) => (m[1] ? `Hold position, ${m[1]}` : "Hold position"),
  ],
  // G-HOLDFOR.
  [
    new RegExp(`^${NEG}hold for ((?:(?:crossing|departing|landing|arriving) )?traffic|wake turbulence)$`),
    (m) => `Hold for ${m[1]}`,
  ],
  // G-FOLLOW, with the optional runway and taxi route. A crossing is not part of this phrase.
  [
    new RegExp(`^${NEG}follow ${TRAFFIC}(?:, runway ${RUNWAY_HOLD}, taxi via (.+))?$`),
    (m) => {
      if (m[3] === undefined) return `Follow ${m[1]}`;
      const route = parseRoute(m[3]);
      return route ? `Follow ${m[1]}, runway ${m[2]}, taxi via ${spokenRoute(route)}` : null;
    },
  ],
  // G-GIVEWAY, with "yield to" and "let ... pass".
  [new RegExp(`^${NEG}(?:give way to|yield to) ${TRAFFIC}$`), (m) => `Give way to ${m[1]}`],
  [new RegExp(`^${NEG}let ${TRAFFIC} pass$`), (m) => `Give way to ${m[1]}`],
  // G-EXPEDITE. "taxi without delay" keeps its modifier; a bare "taxi" is not a phrase.
  [
    new RegExp(`^${NEG}(?:taxi without delay|expedite taxi|expedite your crossing|no delay)$`),
    () => "Taxi without delay",
  ],
  // G-TAXIPLACE, with a route through known taxiways and an optional valid crossing.
  [
    new RegExp(`^${NEG}taxi to ${PLACE} via (.+)$`),
    (m) => {
      const sc = splitCross(m[2]);
      if (!sc) return null;
      let out = `Taxi to ${m[1]} via ${spokenRoute(sc.route)}`;
      if (sc.cross) {
        out += `, cross runway ${sc.cross.rw}`;
        if (sc.cross.at) out += ` at ${spoken(sc.cross.at)}`;
      }
      return out;
    },
  ],
  // G-TAXI, the "taxi back to runway" alternative (return after a rejected takeoff).
  [
    new RegExp(`^${NEG}taxi back to runway ${RUNWAY_HOLD} via (.+)$`),
    (m) => {
      const route = parseRoute(m[2]);
      return route ? `Runway ${m[1]}, taxi via ${spokenRoute(route)}` : null;
    },
  ],
];
