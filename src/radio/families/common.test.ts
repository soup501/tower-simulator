import { describe, expect, it } from "vitest";
import { FAMILIES } from "./common";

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

describe("§5 phrases for all frequencies, and §4 information clauses", () => {
  it("contact, monitor and handoff", () => {
    expect(recognizeOne("contact tower 118.5")).toBe("Contact Tower, 118.5");
    expect(recognizeOne("contact ground 121.8")).toBe("Contact Ground, 121.8");
    expect(recognizeOne("contact tower")).toBe("Contact Tower");
    expect(recognizeOne("switch to tower")).toBe("Contact Tower");
    expect(recognizeOne("over to approach")).toBe("Contact Approach");
    expect(recognizeOne("tower now 118.5")).toBe("Contact Tower, 118.5");
    expect(recognizeOne("monitor tower")).toBe("Monitor Tower");
    expect(recognizeOne("monitor ground 121.8")).toBe("Monitor Ground, 121.8");
    expect(recognizeOne("remain this frequency")).toBe("Remain this frequency");
    expect(recognizeOne("stay with me")).toBe("Remain this frequency");
    expect(recognizeOne("frequency change approved")).toBe("Frequency change approved");
  });

  it("acknowledgments, standby, approval and unable", () => {
    expect(recognizeOne("stand by")).toBe("Stand by");
    expect(recognizeOne("standby, 5 minutes")).toBe("Stand by, 5 minutes");
    expect(recognizeOne("roger")).toBe("Roger");
    expect(recognizeOne("copy")).toBe("Roger");
    expect(recognizeOne("approved as requested")).toBe("Approved as requested");
    expect(recognizeOne("unable, traffic on the ramp")).toBe("Unable, traffic on the ramp");
    expect(recognizeOne("negative")).toBe("Unable");
  });

  it("say again, readback and verify", () => {
    expect(recognizeOne("say again")).toBe("Say again");
    expect(recognizeOne("repeat your last")).toBe("Say again");
    expect(recognizeOne("read back hold instructions")).toBe("Read back hold instructions");
    expect(recognizeOne("read back the clearance")).toBe("Read back the clearance");
    expect(recognizeOne("readback correct")).toBe("Readback correct");
    expect(recognizeOne("that is correct")).toBe("Readback correct");
    expect(recognizeOne("verify runway 14")).toBe("Verify runway 14");
    expect(recognizeOne("confirm clearance")).toBe("Verify clearance");
    expect(recognizeOne("say intentions")).toBe("Say intentions");
    expect(recognizeOne("advise intentions")).toBe("Say intentions");
    expect(recognizeOne("what are your intentions")).toBe("Say intentions");
    expect(recognizeOne("say position")).toBe("Say position");
    expect(recognizeOne("whats your position")).toBe("Say position");
    expect(recognizeOne("how do you hear me")).toBe("How do you hear me?");
    expect(recognizeOne("radio check")).toBe("How do you hear me?");
  });

  it("ATIS information letters", () => {
    expect(recognizeOne("information bravo current")).toBe("Information Bravo current");
    expect(recognizeOne("information bravo current, advise when you have charlie")).toBe(
      "Information Bravo current, advise when you have Charlie",
    );
    expect(recognizeOne("verify you have information bravo")).toBe("Verify you have information Bravo");
  });

  it("wind, altimeter and traffic information", () => {
    expect(recognizeOne("wind 140 at 9")).toBe("Wind 140 at 9");
    expect(recognizeOne("wind one four zero at niner")).toBe("Wind 140 at 9");
    expect(recognizeOne("wind check 140 at 9")).toBe("Wind 140 at 9");
    expect(recognizeOne("wind 140 at 9 gusts 15")).toBe("Wind 140 at 9 gusts 15");
    expect(recognizeOne("wind calm")).toBe("Wind calm");
    expect(recognizeOne("altimeter 2992")).toBe("Altimeter 2992");
    expect(recognizeOne("mcallen altimeter 29.92")).toBe("Altimeter 2992");
    expect(recognizeOne("traffic, 2 o'clock, 3 miles, westbound, a cessna, 2500")).toBe(
      "Traffic, 2 o'clock, 3 miles, westbound, a cessna, 2500",
    );
    expect(recognizeOne("traffic, two o'clock, three miles, westbound, a cessna, two thousand five hundred")).toBe(
      "Traffic, two o'clock, three miles, westbound, a cessna, two thousand five hundred",
    );
    expect(recognizeOne("traffic, a cessna on two mile final")).toBe("Traffic, a cessna on two mile final");
    expect(recognizeOne("traffic holding in position")).toBe("Traffic holding in position");
    expect(recognizeOne("traffic will depart prior to your arrival")).toBe("Traffic will depart prior to your arrival");
    expect(recognizeOne("traffic no factor")).toBe("Traffic no factor");
    expect(recognizeOne("traffic no longer observed")).toBe("Traffic no factor");
    expect(recognizeOne("report traffic in sight")).toBe("Report traffic in sight");
    expect(recognizeOne("do you have it in sight")).toBe("Do you have it in sight?");
    expect(recognizeOne("caution wake turbulence")).toBe("Caution wake turbulence");
    expect(recognizeOne("caution wake turbulence, departing 737")).toBe("Caution wake turbulence, departing 737");
    expect(recognizeOne("number two")).toBe("Number two");
    expect(recognizeOne("number two, following a skyhawk on base")).toBe("Number two, following a skyhawk on base");
  });

  it("expect, disregard", () => {
    expect(recognizeOne("expect runway 14")).toBe("Expect runway 14");
    expect(recognizeOne("expect ils runway 14 approach")).toBe("Expect ILS runway 14 approach");
    expect(recognizeOne("disregard")).toBe("Disregard");
    expect(recognizeOne("disregard, that was for another aircraft")).toBe("Disregard, that was for another aircraft");
  });

  it("refuses wrong frequencies, bad slots and unlisted wording", () => {
    expect(recognizeOne("contact tower 121.8")).toBeNull();
    expect(recognizeOne("expect runway 15")).toBeNull();
    expect(recognizeOne("unable, cleared to taxi")).toBeNull();
    expect(recognizeOne("altimeter 2000")).toBeNull();
  });
});
