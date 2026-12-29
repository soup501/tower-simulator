// Taxiway names at KMFE and the route and crossing parsing that depends on them.
// Anything that is not a taxiway here is refused, never guessed.
export const KNOWN_TAXIWAYS = ["A", "A1", "A3", "A4", "C", "C1", "C2", "D"];
export const CROSSING_AT = ["C1", "C2", "D"];

const LETTER: Record<string, string> = { alpha: "A", alfa: "A", a: "A", charlie: "C", c: "C", delta: "D", d: "D" };
const DIGIT: Record<string, string> = { one: "1", two: "2", three: "3", four: "4" };

// "charlie two" -> "C2". Returns null for anything that is not a taxiway here.
export function taxiwayName(token: string): string | null {
  const m = token.trim().match(/^(alpha|alfa|a|charlie|c|delta|d)(?: ?(one|two|three|four|\d))?$/);
  if (!m) return null;
  const name = LETTER[m[1]] + (m[2] ? (DIGIT[m[2]] ?? m[2]) : "");
  return KNOWN_TAXIWAYS.includes(name) ? name : null;
}

// A route is taxiways separated by commas or "and". Every item must be a known taxiway.
export function parseRoute(text: string): string[] | null {
  const names = text.split(/, | and /).map(taxiwayName);
  return names.length && names.every((n): n is string => n !== null) ? names : null;
}

// "A, C, cross runway 18 at C2" -> route plus one crossing. Null if anything is unknown.
export function splitCross(text: string): { route: string[]; cross?: { rw: string; at?: string } } | null {
  const m = text.match(/^(.+?)(?:, cross runway (18|36)(?: at ([a-z0-9 ]+))?)?$/);
  if (!m) return null;
  const route = parseRoute(m[1]);
  if (!route) return null;
  if (!m[2]) return { route };
  const at = m[3] === undefined ? undefined : (taxiwayName(m[3]) ?? undefined);
  if (m[3] !== undefined && (!at || !CROSSING_AT.includes(at))) return null;
  return { route, cross: { rw: m[2], at } };
}
