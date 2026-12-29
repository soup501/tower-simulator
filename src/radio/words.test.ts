// Stage 1 of the freeform mapper: typed text becomes plain words, whatever the commas, capitals, spaces and small slips.
import { describe, it, expect } from "vitest";
import { slips, tidy } from "./words";
import { WORDS } from "./freeform";

const words = (text: string): string => tidy(text, WORDS).join(" ");

describe("tidying a transmission", () => {
  it.each([
    // punctuation, capitals and joined signs
    ["American 1522, PUSHBACK approved; expect runway 14.", "american 1522 pushback approved expect runway 14"],
    ["push/start approved…expect–runway 14!", "push start approved expect runway 14"],
    ["push & start approved", "push and start approved"],
    ["you're cleared to push", "you are cleared to push"],
    ["you’re cleared to push", "you are cleared to push"],
    // one word or two
    ["push back approved", "pushback approved"], ["cleared for take off", "cleared for takeoff"], ["cleared for take-off", "cleared for takeoff"],
    ["cleared I L S", "cleared ils"], ["touch n go", "touch and go"], ["clearedfor takeoff", "cleared for takeoff"], ["runway14via alpha", "runway 14 via a"],
    // abbreviations
    ["taxi rwy 14 via twy A", "taxi runway 14 via taxiway a"], ["hdg 180, 210kts, 3000ft", "heading 180 210 knots 3000 feet"], ["LUAW rwy 14", "line up and wait runway 14"],
    // letters and taxiways
    ["via alpha, charlie two and delta", "via a c2 and d"], ["via charlie 2 alfa", "via c2 a"], ["via c2/c/a", "via c2 c a"], ["at a 3 mile final", "at a 3 miles final"],
  ])("%s", (typed, want) => expect(words(typed)).toBe(want));

  it.each([
    ["runway one four", "runway 1 4"], ["runway fourteen", "runway 14"], ["heading one eight zero", "heading 1 8 0"], ["heading one eighty", "heading 1 80"],
    ["twenty four forty eight", "24 48"], ["two thousand five hundred", "2500"], ["2 thousand", "2000"], ["2,500 feet", "2500 feet"], ["3k", "3000"], ["one zero thousand", "10000"],
    ["two hundred ten knots", "210 knots"], ["one one eight point five", "118.5"], ["118.5", "118.5"], ["niner fife tree", "9 5 3"],
  ])("numbers: %s", (typed, want) => expect(words(typed)).toBe(want));

  it.each([
    ["cleared too land", "cleared to land"], ["cleared 2 land", "cleared to land"], ["cleared four takeoff", "cleared for takeoff"], ["cleared 4 the option", "cleared for the option"],
    ["runway one for", "runway 1 4"], ["clear to land", "cleared to land"], ["line up and weight", "line up and wait"], ["hole position", "hold position"], ["180 nots", "180 knots"],
    // the same words where they are right
    ["taxi to 2 charlie", "taxi to 2 c"], ["number two to land", "number 2 to land"], ["runway 14 clear of traffic", "runway 14 clear of traffic"],
  ])("sound-alikes: %s", (typed, want) => expect(words(typed)).toBe(want));

  it.each([
    ["psuh approved", "push approved"], ["pushbcak aproved", "pushback approved"], ["pushback approvd", "pushback approved"], ["exepct runwya 14", "expect runway 14"],
    ["cleard for takeof", "cleared for takeoff"], ["clmib and matain 3000", "climb and maintain 3000"], ["txai vua alpah", "taxi via a"], ["cros runway 18", "cross runway 18"],
    ["cleared to lan", "cleared to land"], ["hol position", "hold position"],
  ])("slips: %s", (typed, want) => expect(words(typed)).toBe(want));
});

describe("what tidying never does", () => {
  it.each(["not", "no", "dont", "never", "negative", "unable", "cannot", "after", "behind", "when", "if", "until", "unless", "expect", "standby", "request"])(
    'a slip in "%s" does not make it a harmless word', (guard) => {
      // The words freeform.ts skips wherever they stand. "on" is not one of them: "on push approved" is refused.
      const harmless = new Set(["the", "and", "then", "also", "now", "so", "well", "over", "please", "thanks", "ok", "yes", "copy", "instead"]);
      for (let i = 0; i < guard.length; i++) {
        for (const typed of [guard.slice(0, i) + guard.slice(i + 1), guard.slice(0, i) + guard[i] + guard.slice(i), guard.slice(0, i) + (guard[i + 1] ?? "") + guard[i] + guard.slice(i + 2)]) {
          expect(harmless.has(words(typed)), `${typed} became ${words(typed)}`).toBe(false);
        }
      }
    });

  it("change a number, a runway or a taxiway", () => {
    for (const text of ["15", "41", "1523", "370", "b", "e", "c3", "a5", "118.55"]) expect(words(text)).toBe(text);
  });

  it("drop a word it does not know, or a sign it does not know", () => {
    expect(words("banana push approved")).toBe("banana push approved");
    expect(words("cross runway 18 ≠")).toBe("cross runway 18 ≠");
    expect(words("cross 跨越 runway 18")).toBe("cross 跨越 runway 18");
  });

  it("turn an ordinary word into a command", () => {
    for (const text of ["about", "back", "hand", "lane", "cold", "post", "wing", "cruise", "about to depart"]) expect(words(text)).toBe(text);
  });

  it("choose between two opposites that look alike", () => {
    for (const text of ["wastbound", "dncrease"]) expect(words(text)).toBe(text);
    expect(words("eastbond")).toBe("eastbound");
    expect(words("decrese")).toBe("decrease");
  });

  it("choose between two words that are equally close", () => {
    expect(tidy("tirn", new Set(["turn", "torn"]))).toEqual(["tirn"]);
    expect(tidy("tirn", new Set(["turn", "tire"]))).toEqual(["turn"]); // the last letter decides
    expect(tidy("trun", new Set(["turn", "true"]))).toEqual(["turn"]); // only the letters of "turn" in another order
    expect(words("xqzt")).toBe("xqzt");
  });
});

describe("counting slips", () => {
  it.each([
    ["push", "push", 0], ["psuh", "push", 1], ["pus", "push", 1], ["pushh", "push", 1], ["pash", "push", 1], ["approvd", "approved", 1], ["aprovd", "approved", 2],
  ])("%s and %s: %i", (a, b, n) => {
    expect(slips(a, b, 3)).toBe(n);
    expect(slips(b, a, 3)).toBe(n);
  });
  it("stops above the limit", () => expect(slips("push", "takeoff", 1)).toBeGreaterThan(1));
});
