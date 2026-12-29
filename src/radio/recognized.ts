// Standard phraseology the game understands but does not simulate yet. Combines the family files.
// A recognized phrase returns its standard form and never changes aircraft state.
import type { Family } from "./families/shared";
import { FAMILIES as COMMON } from "./families/common";
import { FAMILIES as PUSH_IFR } from "./families/push_ifr";
import { FAMILIES as TAXI_OUT } from "./families/taxi_out";
import { FAMILIES as CROSS_HOLD } from "./families/cross_hold";
import { FAMILIES as DEPARTURE } from "./families/departure";
import { FAMILIES as PATTERN } from "./families/pattern";
import { FAMILIES as LANDING } from "./families/landing";
import { FAMILIES as AFTER_EMERGENCY } from "./families/after_emergency";
import { FAMILIES as APPROACH_BASIC } from "./families/approach_basic";
import { FAMILIES as APPROACH_PROC } from "./families/approach_proc";
import { FAMILIES as EXTRA } from "./families/extra";

const ALL: Family[] = [
  ...COMMON, ...PUSH_IFR, ...TAXI_OUT, ...CROSS_HOLD, ...DEPARTURE,
  ...PATTERN, ...LANDING, ...AFTER_EMERGENCY, ...APPROACH_BASIC, ...APPROACH_PROC, ...EXTRA,
];

function single(clause: string, families = ALL): string | null {
  const c = clause.replace(/^if able /, "").trim();
  for (const [re, make] of families) {
    const m = c.match(re);
    if (!m) continue;
    const out = make(m);
    if (out) return out;
  }
  return null;
}

// Returns the standard form of a recognized phrase, or null. A compound instruction is recognized
// only when every part is recognized; a runway instruction keeps its comma ("runway 14, cleared...").
export function recognize(body: string): string | null {
  if (body.startsWith("if able, ")) {
    const inner = recognizeBody(body.slice("if able, ".length));
    return inner ? `If able, ${inner}` : null;
  }
  return recognizeBody(body);
}

function recognizeBody(body: string): string | null {
  const direct = single(body);
  if (direct) return direct;
  // C-EXPECT: "plan {x}", "plan on {x}", "anticipate {x}" are advisories about an instruction x.
  const plan = body.match(/^(?:anticipate|plan on|plan) (.+)$/);
  if (plan) {
    const inner = recognizeBody(plan[1]);
    return inner ? `Expect ${inner}` : null;
  }
  // Split on commas first ("then" may follow a comma). A runway number before a comma stays with it.
  const parts = body.split(/(?<!runway \d\d), (?:then )?/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const phrases = parts.map((p) => single(p) ?? recognizeAnd(p));
  return phrases.every((p): p is string => p !== null) ? phrases.join(", ") : null;
}

// One comma-part that holds "and" joins two instructions ("x and y"); both must be recognized.
function recognizeAnd(part: string): string | null {
  const parts = part.split(" and ").map((p) => p.trim());
  if (parts.length < 2) return null;
  const phrases = parts.map((p) => single(p));
  return phrases.every((p): p is string => p !== null) ? phrases.join(" and ") : null;
}

// The same phrases typed without commas: the words are divided into as few recognized phrases as possible.
let withoutCommas: Family[] | undefined;
export function recognizeWithoutCommas(body: string): string | null {
  withoutCommas ??= ALL.map(([re, make]) => [new RegExp(re.source.replace(/,\?? /g, " "), re.flags), make]);
  const words = body.replace(/,/g, "").split(" ").filter(Boolean);
  const rest: (string[] | null)[] = [...words.map(() => null), []]; // the phrases from each word to the end
  for (let i = words.length - 1; i >= 0; i--) {
    if (i > 0 && ["and", "then"].includes(words[i])) rest[i] = rest[i + 1];
    for (let end = words.length; end > i; end--) {
      if (!rest[end] || (rest[i] && rest[i]!.length <= rest[end]!.length + 1)) continue;
      const phrase = single(words.slice(i, end).join(" "), withoutCommas);
      if (phrase) rest[i] = [phrase, ...rest[end]!];
    }
  }
  return rest[0]?.length ? rest[0].join(", ") : null;
}
