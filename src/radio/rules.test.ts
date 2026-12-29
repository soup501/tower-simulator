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
  ])("does not grant anything for: %s", (t) => {
    expect(parseStandard(t).status).toBe("unclear");
  });

  it("accepts the runway before or after the clearance", () => {
    expect(parseStandard("american 2448, runway 14, cleared to land")).toEqual(
      parseStandard("American 2448, cleared to land runway 14"),
    );
    expect(parseStandard("United 1234, runway 14, cleared for takeoff").status).toBe("ok");
  });

  it("treats a bare expect as advisory", () => {
    expect(parseStandard("expect runway 14").status).toBe("advisory");
  });
});

describe("engine phrases", () => {
  it("N123AB, hold position is an instruction the engine applies", () => {
    expect(parseStandard("N123AB, hold position")).toEqual({ status: "ok", callsign: "N123AB", command: "N123AB, hold position" });
  });
});

describe("recognized phrases", () => {
  it.each([
    ["United 1234, stand by", "Stand by"],
    ["United 1234, squawk 4312", "Squawk 4312"],
    ["United 1234, turn left heading 180", "Turn left heading 180"],
    ["American 2448, descend and maintain 2000", "Descend and maintain 2000"],
    ["American 2448, turn left at Alpha three", "Turn left on Alpha Three"],
    ["taxi to runway 14 via alpha, hold short runway 32", "Taxi to runway 14 via A, hold short runway 32"],
  ])("recognizes %s without issuing it", (t, phrase) => {
    const r = parseStandard(t);
    expect(r.status).toBe("recognized");
    expect(r).toHaveProperty("phrase", phrase);
  });
});

describe("contact instructions", () => {
  it("accepts contact departure as an instruction", () => {
    expect(parseStandard("United 1234, contact departure")).toEqual({
      status: "ok",
      callsign: "UAL1234",
      command: "UAL1234, contact departure",
    });
  });

  it("accepts contact McAllen Tower with a spoken frequency as an instruction", () => {
    expect(parseStandard("United 1234, contact McAllen Tower one one eight point five")).toEqual({
      status: "ok",
      callsign: "UAL1234",
      command: "UAL1234, contact tower",
    });
  });

  it("accepts contact McAllen Ground for American 2448", () => {
    expect(parseStandard("American 2448, contact McAllen Ground")).toEqual({
      status: "ok",
      callsign: "AAL2448",
      command: "AAL2448, contact ground",
    });
  });

  it("accepts contact tower with a comma before the frequency", () => {
    expect(parseStandard("United 1234, contact tower, one one eight point five").status).toBe("ok");
  });
});
