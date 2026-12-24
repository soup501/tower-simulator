// Strict phrasing rules. A transmission is understood only when the WHOLE sentence matches a known
// form. Anything else (negations, advisories, partial matches) is unclear and changes nothing.
// Output is the standard phraseology the game engine already applies.

export type ParseResult =
  | { status: "ok"; command: string; callsign: string | null }
  | { status: "advisory"; callsign: string | null }
  | { status: "unclear" };

const CALLSIGNS: [RegExp, string][] = [
  [/^(?:united|ual) ?(?:1234|twelve thirty four)\b,? ?/, "UAL1234"],
  [/^(?:american|aal) ?(?:2448|twenty four forty eight)\b,? ?/, "AAL2448"],
  [/^(?:skyhawk one two three alpha bravo|skyhawk 123ab|n ?123ab)\b,? ?/, "N123AB"],
];

const RUNWAY_WORDS: [RegExp, string][] = [
  [/\bfourteen\b|\bone four\b/g, "14"],
  [/\beighteen\b|\bone eight\b/g, "18"],
  [/\bthirty two\b|\bthree two\b/g, "32"],
  [/\bthirty six\b|\bthree six\b/g, "36"],
];

// Lowercase, no punctuation, runway words as digits, callsign pulled off the front.
export function normalize(raw: string): { callsign: string | null; body: string } {
  let s = raw.toLowerCase().replace(/[.!?]/g, "").replace(/-/g, " ").replace(/\s+/g, " ").trim();
  let callsign: string | null = null;
  for (const [re, id] of CALLSIGNS) {
    const m = s.match(re);
    if (m) {
      callsign = id;
      s = s.slice(m[0].length);
      break;
    }
  }
  for (const [re, digits] of RUNWAY_WORDS) s = s.replace(re, digits);
  return { callsign, body: s.replace(/\s*,\s*/g, ", ").trim() };
}

export function parseStandard(raw: string): ParseResult {
  const { callsign, body } = normalize(raw);
  const withCallsign = (cmd: string) => (callsign ? `${callsign}, ${cmd}` : cmd);

  let m = body.match(/^push(?:back| and start)? approved(?:, expect runway (\d\d))?$/);
  if (m) return { status: "ok", callsign, command: withCallsign("push and start approved") };

  m = body.match(/^taxi to runway (\d\d) via (.+?)(?:, cross runway (\d\d))?, hold short runway (\d\d)$/);
  if (m && m[1] === m[4]) {
    const cross = m[3] ? `, cross runway ${m[3]}` : "";
    return { status: "ok", callsign, command: withCallsign(`taxi to runway ${m[1]} via ${m[2]}${cross}, hold short runway ${m[1]}`) };
  }

  m = body.match(/^cross runway (\d\d)(?: at ([a-z0-9 ]+))?$/);
  if (m) return { status: "ok", callsign, command: withCallsign(`cross runway ${m[1]}${m[2] ? ` at ${m[2]}` : ""}`) };

  m = body.match(/^(line up and wait|cleared for takeoff|cleared to land) runway (\d\d)$/);
  if (m) return { status: "ok", callsign, command: withCallsign(`${m[1]} runway ${m[2]}`) };

  if (/^cancel takeoff clearance$/.test(body)) return { status: "ok", callsign, command: withCallsign("cancel takeoff clearance") };
  if (/^go around$|^going around$/.test(body)) return { status: "ok", callsign, command: withCallsign("go around") };

  if (/^expect runway \d\d$/.test(body)) return { status: "advisory", callsign };

  return { status: "unclear" };
}
