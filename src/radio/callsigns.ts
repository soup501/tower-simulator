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
