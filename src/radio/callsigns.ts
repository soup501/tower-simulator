// The flights the radio understands. To add a flight, add one entry here; nothing else needs to change.
//
// `pattern` is matched against the normalized transmission: lowercase, no punctuation, hyphens as spaces,
// and numbers already spelled as digits where the spoken-number rules apply. Each pattern is anchored at the
// front and ends at a word boundary, with an optional comma and space after it, so the rest of the
// transmission is left over in `rest`.
//
// `id` is the internal callsign used by the simulator. `spoken` is the pilot telephony used in readbacks.

export type Flight = {
  id: string;
  spoken: string;
  pattern: RegExp;
};

// General aviation: "Skyhawk", "Cessna", "November", or the bare letter N, before the registration.
const GA = "(?:skyhawk|cessna|november|n) ?";

export const FLIGHTS: readonly Flight[] = [
  {
    id: "UAL1234",
    spoken: "United twelve thirty-four",
    pattern: /^(?:united|ual) ?(?:1234|twelve thirty four|one two three four|twelve thirty-four)\b,? ?/,
  },
  {
    id: "AAL2448",
    spoken: "American twenty-four forty-eight",
    pattern: /^(?:american|aal) ?(?:2448|twenty four forty eight|two four four eight|twenty four forty-eight)\b,? ?/,
  },
  {
    id: "AAL1522",
    spoken: "American fifteen twenty-two",
    pattern: /^(?:american|aal) ?(?:1522|fifteen twenty two|one five two two|fifteen twenty-two)\b,? ?/,
  },
  {
    id: "UAL678",
    spoken: "United six seventy-eight",
    pattern: /^(?:united|ual) ?(?:678|six seventy eight|six hundred seventy eight|six seven eight|six seventy-eight)\b,? ?/,
  },
  {
    id: "AAL2928",
    spoken: "American twenty-nine twenty-eight",
    pattern: /^(?:american|aal) ?(?:2928|twenty nine twenty eight|two nine two eight|twenty nine twenty-eight)\b,? ?/,
  },
  {
    id: "AAL3764",
    spoken: "American thirty-seven sixty-four",
    pattern: /^(?:american|aal) ?(?:3764|thirty seven sixty four|three seven six four|thirty seven sixty-four)\b,? ?/,
  },
  {
    id: "UAL391",
    spoken: "United three ninety-one",
    pattern: /^(?:united|ual) ?(?:391|three ninety one|three nine one|three ninety-one)\b,? ?/,
  },
  {
    id: "AAL617",
    spoken: "American six seventeen",
    pattern: /^(?:american|aal) ?(?:617|six seventeen|six one seven)\b,? ?/,
  },
  {
    id: "UAL1840",
    spoken: "United eighteen forty",
    pattern: /^(?:united|ual) ?(?:1840|eighteen forty|one eight four zero)\b,? ?/,
  },
  {
    id: "N123AB",
    spoken: "Skyhawk one two three alpha bravo",
    pattern: new RegExp(`^${GA}(?:one two three alpha bravo|one two three alfa bravo|123 ?ab|3 ?ab|three alpha bravo|one two three ?ab)\\b,? ?`),
  },
  {
    id: "N218VT",
    spoken: "Skyhawk two one eight victor tango",
    pattern: new RegExp(`^${GA}(?:two one eight victor tango|two one eight ?vt|218 ?vt|218 ?victor tango)\\b,? ?`),
  },
  {
    id: "N55QQ",
    spoken: "Skyhawk five five quebec quebec",
    pattern: new RegExp(`^${GA}(?:five five quebec quebec|five five ?qq|55 ?qq|55 ?quebec quebec)\\b,? ?`),
  },
  {
    id: "N44HV",
    spoken: "Skyhawk four four hotel victor",
    pattern: new RegExp(`^${GA}(?:four four hotel victor|four four ?hv|44 ?hv|44 ?hotel victor)\\b,? ?`),
  },
  {
    id: "N73MC",
    spoken: "Skyhawk seven three mike charlie",
    pattern: new RegExp(`^${GA}(?:seven three mike charlie|seven three ?mc|73 ?mc|73 ?mike charlie)\\b,? ?`),
  },
  {
    id: "N81RT",
    spoken: "Skyhawk eight one romeo tango",
    pattern: new RegExp(`^${GA}(?:eight one romeo tango|eight one ?rt|81 ?rt|81 ?romeo tango)\\b,? ?`),
  },
];

// The registered flight at the front of `text`, and what follows it. Null when no flight is registered there.
export function callsignIn(text: string): { id: string; rest: string } | null {
  for (const flight of FLIGHTS) {
    const m = text.match(flight.pattern);
    if (m) return { id: flight.id, rest: text.slice(m[0].length) };
  }
  return null;
}

// The pilot telephony for a registered callsign id, e.g. "UAL1234" -> "United twelve thirty-four". Null if unknown.
export function spokenCallsign(id: string): string | null {
  return FLIGHTS.find((f) => f.id === id)?.spoken ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
export const displayName = (id: string): string => id.replace(/^UAL/, "United ").replace(/^AAL/, "American ");

// Callsigns in freely worded text (freeform-commands-plan.md, section 5). Works on the word list made by words.ts and
// on the aircraft that exist, so a new flight needs nothing here.

const AIRLINES: Record<string, { code: string; name: string }> = {
  american: { code: "AAL", name: "American" }, aal: { code: "AAL", name: "American" }, aa: { code: "AAL", name: "American" },
  united: { code: "UAL", name: "United" }, ual: { code: "UAL", name: "United" }, ua: { code: "UAL", name: "United" },
};
const LIGHT = ["skyhawk", "cessna", "n"]; // "november" is already the letter n here
export const CALLSIGN_WORDS = [...Object.keys(AIRLINES), "airlines", "flight", "skyhawk", "cessna"];

// Said to somebody else: "following a skyhawk", "traffic is the united 737". Articles in between are skipped.
const DESCRIBES = new Set("following follow behind traffic departing landing arriving after by from is with another turbulence".split(" "));
const ARTICLES = new Set(["the", "a", "an", "another", "that"]);
// "Traffic 3 miles westbound, a cessna at 2500". Without the article it may be the callsign: "approved westbound, cessna 81rt".
const WHERE = new Set("northbound southbound eastbound westbound oclock miles".split(" "));
// What may stand before the callsign at the start.
const GREETING = new Set("ok hey hi hello uh um er and so well alright roger yes good morning afternoon evening day now attention".split(" "));

// "AAL1522" is known as 1522, "N123AB" as 123ab and by its last three, 3ab.
const namesOf = (id: string): string[] => (/^N\d/.test(id) ? [id.slice(1), id.slice(-3)].map((x) => x.toLowerCase()) : [id.replace(/^\D+/, "")]);

export type Heard =
  | { kind: "aircraft"; id: string; rest: string[] }
  | { kind: "type"; fits: string[]; name: string; rest: string[] } // "american" or "3ab": more than one may fit
  | { kind: "unknown"; name: string }                               // a callsign that no aircraft here has
  | { kind: "two" }
  | { kind: "none"; rest: string[] };

// The digits and letters from `at` on that spell one of `names`, however they are grouped: "15 22", "1 5 22", "123 a b".
function spelledOut(words: string[], at: number, names: { id: string; name: string }[]): { ids: string[]; name: string; end: number } | null {
  let said = "";
  for (let i = at; i < words.length && /^[a-z0-9]+$/.test(words[i]); i++) {
    said += words[i];
    const ids = names.filter((x) => x.name === said).map((x) => x.id);
    if (ids.length) return { ids, name: said.toUpperCase(), end: i + 1 };
    if (!names.some((x) => x.name.startsWith(said))) return null;
  }
  return null;
}

// A number or an ending that two aircraft share says too little.
const heardAs = ({ ids, name }: { ids: string[]; name: string }, rest: string[]): Heard =>
  (ids.length === 1 ? { kind: "aircraft", id: ids[0], rest } : { kind: "type", fits: ids, name, rest });

// Who is addressed, and the words that are left. `ids` are the aircraft that exist.
export function hearCallsign(words: string[], ids: string[]): Heard {
  const all = ids.flatMap((id) => namesOf(id).map((name) => ({ id, name })));
  const lights = all.filter((x) => /^N\d/.test(x.id));
  let rest = [...words];
  let id: string | undefined;

  for (let i = 0; i < rest.length; i++) {
    let before = i - 1;
    while (before >= 0 && ARTICLES.has(rest[before])) before--;
    if (before >= 0 && (DESCRIBES.has(rest[before]) || (before < i - 1 && WHERE.has(rest[before])))) continue;
    const airline = AIRLINES[rest[i]];
    const written = /^n(\d[a-z0-9]*)$/.exec(rest[i]); // "n123ab" as one word
    if (!airline && !written && !LIGHT.includes(rest[i])) continue;

    const said = written ? [...rest.slice(0, i), "n", written[1], ...rest.slice(i + 1)] : rest;
    let from = i + 1;
    if (airline && /^(?:airlines|flight)$/.test(said[from] ?? "")) from++;
    const hit = spelledOut(said, from, airline ? all.filter((x) => x.id.startsWith(airline.code)) : lights);
    if (hit) {
      rest = [...said.slice(0, i), ...said.slice(hit.end)];
      if (id && !hit.ids.includes(id)) return { kind: "two" };
      if (!id && hit.ids.length > 1) return heardAs(hit, rest);
      id ??= hit.ids[0];
      i--;
      continue;
    }
    // A number that no aircraft has. "Cessna 172" is a type, not a callsign.
    if (/\d/.test(said[from] ?? "") && !(said[from] === "172" && !airline)) {
      let name = "";
      const piece = airline ? /^\d+$/ : /^(?:\d+[a-z]*|[a-z]{1,2})$/;
      for (let k = from; k < said.length && piece.test(said[k]) && name.length + said[k].length <= (airline ? 4 : 5); k++) name += said[k];
      return id ? { kind: "two" } : { kind: "unknown", name: airline ? `${airline.name} ${name || said[from]}` : `N${(name || said[from]).toUpperCase()}` };
    }
  }
  if (id) return { kind: "aircraft", id, rest };

  // Without an airline or type in front, a callsign counts only at the start: "1522 push approved".
  const start = rest.findIndex((w) => !GREETING.has(w));
  if (start < 0) return { kind: "none", rest };
  const alone = /\d/.test(rest[start]) ? spelledOut(rest, start, all.filter((x) => x.name.length > 2)) : null;
  if (alone) return heardAs(alone, rest.slice(alone.end));
  const airline = AIRLINES[rest[start]];
  if (airline || rest[start] === "skyhawk" || rest[start] === "cessna") {
    const fits = ids.filter((x) => (airline ? x.startsWith(airline.code) : /^N\d/.test(x)));
    const skip = rest[start + 1] === "172" ? 2 : 1;
    return { kind: "type", fits, name: airline ? airline.name : rest[start][0].toUpperCase() + rest[start].slice(1), rest: rest.slice(start + skip) };
  }
  return { kind: "none", rest };
}
