import { describe, it, expect } from "vitest";
import { parseStandard } from "./rules";

describe("strict phrasing rules", () => {
  it.each([
    "United 1234, pushback approved, expect runway 14",
    "UAL1234, pushback approved, expect runway 14",
    "United twelve thirty-four, push and start approved",
    "American 2448, cleared to land runway one four",
    "Skyhawk one two three alpha bravo, cross runway 18 at Charlie two",
    "N123AB, taxi to runway 14 via charlie two, charlie, alpha, cross runway 18, hold short runway 14",
  ])("understands %s", (t) => {
    expect(parseStandard(t).status).toBe("ok");
  });

  it("maps callsigns and runway words to the standard form the engine reads", () => {
    const r = parseStandard("United twelve thirty-four, pushback approved, expect runway fourteen");
    expect(r).toEqual({ status: "ok", callsign: "UAL1234", command: "UAL1234, push and start approved" });
  });

  it.each([
    "do not cross runway 18",
    "you are not cleared for takeoff runway 14",
    "expect takeoff clearance runway 14 in two minutes",
    "pushback not approved, stand by",
    "runway 14, not cleared to land",
    "you can push now and start, plan on fourteen",
    "taxi to runway 14 via alpha, hold short runway 18",
  ])("does not grant anything for: %s", (t) => {
    expect(parseStandard(t).status).toBe("unclear");
  });

  it("treats a bare expect as advisory", () => {
    expect(parseStandard("expect runway 14").status).toBe("advisory");
  });
});
