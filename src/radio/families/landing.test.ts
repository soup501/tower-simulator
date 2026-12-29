import { describe, expect, it } from "vitest";
import { FAMILIES } from "./landing";

const recognizeOne = (body: string) => {
  for (const [re, f] of FAMILIES) {
    const m = body.match(re);
    if (m) {
      const out = f(m);
      if (out) return out;
    }
  }
  return null;
};

describe("landing families", () => {
  it("T-CONTINUE", () => {
    expect(recognizeOne("runway 14, continue")).toBe("Runway 14, continue");
    expect(recognizeOne("runway 32, continue, traffic holding in position")).toBe("Runway 32, continue, traffic holding in position");
    expect(recognizeOne("continue approach")).toBe("Continue approach");
    expect(recognizeOne("continue inbound")).toBe("Continue inbound");
    expect(recognizeOne("continue, expect landing clearance shortly")).toBe("Continue, expect landing clearance shortly");
  });

  it("T-LAND alternatives and information rows", () => {
    expect(recognizeOne("cleared to land runway 14")).toBe("Cleared to land runway 14");
    expect(recognizeOne("runway 32 clear to land")).toBe("Runway 32 clear to land");
    expect(recognizeOne("you're cleared to land runway 14")).toBe("You're cleared to land runway 14");
    expect(recognizeOne("youre cleared to land runway 14")).toBe("Youre cleared to land runway 14");
    expect(recognizeOne("not in sight, runway 14, cleared to land")).toBe("Not in sight, runway 14, cleared to land");
    expect(recognizeOne("number two, runway 32, cleared to land")).toBe("Number two, runway 32, cleared to land");
    expect(recognizeOne("runway 14, cleared to land, number two following boeing 737")).toBe(
      "Runway 14, cleared to land, number two following boeing 737",
    );
    expect(recognizeOne("runway 14, cleared to land, traffic will depart prior to your arrival")).toBe(
      "Runway 14, cleared to land, traffic will depart prior to your arrival",
    );
  });

  it("T-CHANGERWY", () => {
    expect(recognizeOne("change to runway 32, runway 32 cleared to land")).toBe("Change to runway 32, runway 32 cleared to land");
  });

  it("T-LAHSO refuses nothing but keeps the whole phrase", () => {
    expect(recognizeOne("runway 14, cleared to land, hold short of charlie two")).toBe(
      "Runway 14, cleared to land, hold short of charlie two",
    );
    expect(recognizeOne("runway 32, cleared to land, hold short of runway 14")).toBe(
      "Runway 32, cleared to land, hold short of runway 14",
    );
  });

  it("T-TGO and T-SGO", () => {
    expect(recognizeOne("runway 14, cleared touch and go")).toBe("Runway 14, cleared touch and go");
    expect(recognizeOne("cleared for touch and go runway 32")).toBe("Cleared for touch and go runway 32");
    expect(recognizeOne("runway 14, cleared stop and go")).toBe("Runway 14, cleared stop and go");
  });

  it("T-LOWAPP", () => {
    expect(recognizeOne("runway 14, cleared low approach")).toBe("Runway 14, cleared low approach");
    expect(recognizeOne("low approach approved")).toBe("Low approach approved");
  });

  it("T-OPTION", () => {
    expect(recognizeOne("runway 14, cleared for the option")).toBe("Runway 14, cleared for the option");
    expect(recognizeOne("option approved")).toBe("Option approved");
  });

  it("T-FULLSTOP", () => {
    expect(recognizeOne("make this a full stop")).toBe("Make this a full stop");
    expect(recognizeOne("full stop only")).toBe("Full stop only");
    expect(recognizeOne("unable option, full stop only")).toBe("Unable option, full stop only");
  });

  it("T-CANCELLAND", () => {
    expect(recognizeOne("cancel landing clearance")).toBe("Cancel landing clearance");
    expect(recognizeOne("cancel landing clearance, continue")).toBe("Cancel landing clearance, continue");
    expect(recognizeOne("landing clearance cancelled, continue")).toBe("Landing clearance cancelled, continue");
  });

  it("T-GOAROUND reasons and the + instructions row", () => {
    expect(recognizeOne("going around")).toBe("Going around");
    expect(recognizeOne("go around, traffic on the runway")).toBe("Go around, traffic on the runway");
    expect(recognizeOne("go around, you appear to be aligned with the wrong runway")).toBe(
      "Go around, you appear to be aligned with the wrong runway",
    );
    expect(recognizeOne("go around, fly runway heading")).toBe("Go around, fly runway heading");
    expect(recognizeOne("go around, make left traffic")).toBe("Go around, make left traffic");
    expect(recognizeOne("go around, climb and maintain 3000")).toBe("Go around, climb and maintain 3000");
  });

  it("T-VERIFYRWY", () => {
    expect(recognizeOne("verify you are aligned with runway 14")).toBe("Verify you are aligned with runway 14");
  });

  it("T-GEAR", () => {
    expect(recognizeOne("landing gear appears down")).toBe("Landing gear appears down");
    expect(recognizeOne("check gear down")).toBe("Check gear down");
    expect(recognizeOne("gear appears up")).toBe("Gear appears up");
  });

  it("refuses plain forms handled elsewhere, questions and invalid slots", () => {
    expect(recognizeOne("runway 14, cleared to land")).toBeNull();
    expect(recognizeOne("go around")).toBeNull();
    expect(recognizeOne("are you cleared to land runway 14")).toBeNull();
    expect(recognizeOne("runway 14, cleared to land, hold short of bravo")).toBeNull();
  });
});
