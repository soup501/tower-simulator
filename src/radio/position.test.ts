// Categories: which position a transmission goes out as. The category is a label, so these tests
// check the words and the aircraft's state, not who may hear what.
import { describe, it, expect } from "vitest";
import catalog from "../../phraseology-catalog.md?raw";
import { createWorld } from "../sim/world";
import { interpret, bodyOf } from "./interpret";
import { categorize, positionFromState, positionFromWords, type Position } from "./position";

const PARKED = { phase: "parked", altFt: 107 };
const INBOUND = { phase: "inbound", altFt: 3000 };
const FINAL = { phase: "final", altFt: 500 };

function acceptLines(): { channel: Position; phrase: string }[] {
  const block = catalog.split("```text corpus-accept\n")[1].split("```")[0];
  return block.trim().split("\n").map((l: string) => {
    const [channel, phrase] = l.split(" | ");
    return { channel: channel as Position, phrase };
  });
}

describe("categories from the accept corpus", () => {
  const lines = acceptLines();
  it("loads the accept corpus", () => {
    expect(lines.length).toBeGreaterThan(100);
  });

  for (const line of lines) {
    const body = bodyOf(line.phrase);
    const fromWords = positionFromWords(body);
    const state = line.channel === "ground" ? PARKED : line.channel === "approach" ? INBOUND : FINAL;
    if (fromWords) {
      it(`words decide: ${line.channel} | ${line.phrase}`, () => {
        expect(categorize(body, state)).toBe(line.channel);
      });
    } else {
      it(`state decides: ${line.channel} | ${line.phrase}`, () => {
        expect(categorize(body, state)).toBe(positionFromState(state));
        expect(positionFromState(state)).toBe(line.channel);
      });
    }
  }
});

describe("category rules", () => {
  it("go around is Tower, whatever the aircraft", () => {
    expect(categorize("go around climb and maintain 2000", INBOUND)).toBe("tower");
    expect(categorize("go around climb and maintain 2000", PARKED)).toBe("tower");
  });

  it("climb and maintain is Ground for a parked aircraft and Approach for an inbound one", () => {
    expect(categorize("climb and maintain 3000", PARKED)).toBe("ground");
    expect(categorize("climb and maintain 3000", INBOUND)).toBe("approach");
  });

  it("an aircraft in the air is Tower below 1,500 ft and Approach above", () => {
    expect(categorize("say again", { phase: "airborne", altFt: 1000 })).toBe("tower");
    expect(categorize("say again", { phase: "airborne", altFt: 2500 })).toBe("approach");
  });

  it("with no wording clue and no aircraft, the category is Tower", () => {
    expect(categorize("say again")).toBe("tower");
  });
});

describe("which aircraft is meant", () => {
  it("runway 14, cleared to land with parked United selected changes nothing and suggests American", () => {
    const w = createWorld("shift");
    const r = interpret(w, "runway 14, cleared to land", "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
    expect(r.message).toContain("American 2448");
  });
});
