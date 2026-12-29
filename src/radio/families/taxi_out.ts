// Taxi-out phrases (catalog §6.3). The simple "runway NN, taxi via" form is converted before matching.
// Each family recognizes one standard phrase and returns its readable form. Nothing changes in the simulation.
import { CROSSING_AT, parseRoute, taxiwayName } from "../taxiways";
import type { Family } from "./shared";

// One spoken taxiway ("alpha", "charlie two", "charlie 2", "a3") and a route of them.
// The lookahead stops "c" or "d" from matching the start of "cross" or a word.
const TWY = "(?:alpha|alfa|charlie|delta|a|c|d)(?: ?(?:one|two|three|four|\\d))?(?![a-z])";
const ROUTE = `${TWY}(?:(?:, | and )${TWY})*`;
// Text after the route: an optional crossing, then an optional hold short of the assigned runway.
const CROSS_TAIL = new RegExp(`^(?:, cross runway (18|36)(?: at (${TWY}))?)?(?:(?:, | and )hold short(?: of)? runway (14|32))?$`);
// Stop short of a crossing runway, which is allowed without a crossing clearance.
const STOP_TAIL = new RegExp(`^, hold short(?: of)? runway (18|36)(?: at (${TWY}))?$`);

const LETTER: Record<string, string> = { A: "Alpha", C: "Charlie", D: "Delta" };
const DIGIT: Record<string, string> = { "1": "One", "2": "Two", "3": "Three", "4": "Four" };

// "C2" -> "Charlie Two". Every taxiway is said in full.
const spell = (name: string): string => LETTER[name[0]] + (name[1] ? ` ${DIGIT[name[1]]}` : "");
// Spoken taxiway -> full name, or null if it is not a taxiway here.
const twy = (text: string): string | null => {
  const name = taxiwayName(text);
  return name ? spell(name) : null;
};
// Spoken taxiway that may be used for a crossing or a stop short of a crossing runway.
const crossAt = (text: string): string | null => {
  const name = taxiwayName(text);
  return name && CROSSING_AT.includes(name) ? spell(name) : null;
};
// Route in full names, or null if any taxiway is unknown.
const route = (text: string): string | null => {
  const names = parseRoute(text);
  return names ? names.map(spell).join(", ") : null;
};

// Validated text after the route, or null if it is not a crossing or hold short for this runway.
function tail(rw: string, text: string): string | null {
  const c = text.match(CROSS_TAIL);
  if (c) {
    const [, xrw, at, hold] = c;
    const where = at ? crossAt(at) : null;
    if (at && !where) return null;
    if (hold && hold !== rw) return null;
    return (xrw ? `, cross runway ${xrw}${where ? ` at ${where}` : ""}` : "") + (hold ? `, hold short runway ${hold}` : "");
  }
  const s = text.match(STOP_TAIL);
  if (!s) return null;
  const [, srw, sat] = s;
  const where = sat ? crossAt(sat) : null;
  if (sat && !where) return null;
  return `, hold short runway ${srw}${where ? ` at ${where}` : ""}`;
}

export const FAMILIES: Family[] = [
  // G-TAXI: taxi to a runway via a route, with an optional crossing and hold short. Also taxi back (§6.5).
  [
    new RegExp(`^(?:cleared to )?(?:taxi back to|taxi to|taxi|proceed to) runway (14|32) via (${ROUTE})(.*)$`),
    (m) => {
      const r = route(m[2]);
      const t = tail(m[1], m[3]);
      return r && t !== null ? `Runway ${m[1]}, taxi via ${r}${t}` : null;
    },
  ],
  // G-TAXI, route first.
  [
    new RegExp(`^via (${ROUTE}), taxi to runway (14|32)$`),
    (m) => {
      const r = route(m[1]);
      return r ? `Runway ${m[2]}, taxi via ${r}` : null;
    },
  ],
  // G-TAXIPLACE: taxi to a gate or ramp via a route. A route is required.
  [
    new RegExp(`^(?:taxi to|proceed to) (the gate|gate [1-6]|parking|the ramp|ramp) via (${ROUTE})$`),
    (m) => {
      const r = route(m[2]);
      if (!r) return null;
      const place = m[1].replace(/^gate ([1-6])$/, (_, g: string) => `Gate ${g}`);
      return `Taxi to ${place} via ${r}`;
    },
  ],
  // G-CONTINUE: resume the held route.
  [/^(?:continue|resume) taxi(?:ing)?$/, () => "Continue taxiing"],
  [
    new RegExp(`^continue (?:taxi(?:ing)? )?via (${ROUTE})$`),
    (m) => {
      const r = route(m[1]);
      return r ? `Continue taxiing via ${r}` : null;
    },
  ],
  // G-REROUTE: replace the rest of the route. The engine decides whether a runway is needed.
  [
    new RegExp(`^(?:(?:revised taxi|change your route), via|taxi via) (${ROUTE})$`),
    (m) => {
      const r = route(m[1]);
      return r ? `Taxi via ${r}` : null;
    },
  ],
  // G-RWYCHANGE: new runway and route.
  [
    new RegExp(`^(?:change to runway|runway change, runway) (14|32), taxi via (${ROUTE})(.*)$`),
    (m) => {
      const r = route(m[2]);
      const t = tail(m[1], m[3]);
      return r && t !== null ? `Change to runway ${m[1]}, taxi via ${r}${t}` : null;
    },
  ],
  // G-INTERSECT: taxi to an intersection departure point.
  [
    new RegExp(`^runway (14|32) at (${TWY}), taxi via (${ROUTE})$`),
    (m) => {
      const at = twy(m[2]);
      const r = route(m[3]);
      return at && r ? `Runway ${m[1]} at ${at}, taxi via ${r}` : null;
    },
  ],
  // G-PROGRESSIVE: one step of taxi.
  [
    new RegExp(`^turn (left|right) (?:on|at) (${TWY})$`),
    (m) => {
      const at = twy(m[2]);
      return at ? `Turn ${m[1]} on ${at}` : null;
    },
  ],
];
