import { describe, expect, it } from "vitest";
import { FAMILIES } from "./approach_proc";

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

describe("approach families (8.5)", () => {
  it("recognizes approach phrases, without granting them", () => {
    expect(recognizeOne("expect ils runway 14 approach")).toBe("Expect ILS runway 14 approach");
    expect(recognizeOne("expect vectors ils runway 14")).toBe("Expect vectors ILS runway 14");
    expect(recognizeOne("expect visual approach runway 32")).toBe("Expect visual approach runway 32");
    expect(recognizeOne("cleared ils runway 14 approach")).toBe("Cleared ILS runway 14 approach");
    expect(recognizeOne("cleared for the ils runway 14")).toBe("Cleared ILS runway 14 approach");
    expect(recognizeOne("cleared ils runway 14")).toBe("Cleared ILS runway 14 approach");
    expect(recognizeOne("cleared localizer runway 14 approach")).toBe("Cleared localizer runway 14 approach");
    expect(recognizeOne("cleared localizer approach runway 32")).toBe("Cleared localizer approach runway 32");
    expect(recognizeOne("five miles from missi")).toBe("Five miles from MISSI");
    expect(recognizeOne("maintain 2000 until established on the localizer")).toBe("Maintain 2000 until established on the localizer");
    expect(recognizeOne("maintain 2000 until established")).toBe("Maintain 2000 until established");
    expect(recognizeOne("intercept the localizer runway 14")).toBe("Intercept the localizer runway 14");
    expect(recognizeOne("join the localizer")).toBe("Join the localizer");
    expect(recognizeOne("join the runway 14 localizer")).toBe("Join the runway 14 localizer");
    expect(recognizeOne("cleared straight in ils runway 14 approach")).toBe("Cleared straight-in ILS runway 14 approach");
    expect(recognizeOne("report established")).toBe("Report established");
    expect(recognizeOne("report established on the localizer")).toBe("Report established on the localizer");
    expect(recognizeOne("airport is at 2 oclock")).toBe("Airport is at 2 o'clock");
    expect(recognizeOne("report it in sight")).toBe("Report it in sight");
    expect(recognizeOne("report the airport in sight")).toBe("Report the airport in sight");
    expect(recognizeOne("cleared visual approach runway 14")).toBe("Cleared visual approach runway 14");
    expect(recognizeOne("cleared for the visual runway 14")).toBe("Cleared visual approach runway 14");
    expect(recognizeOne("circle to runway 32")).toBe("Circle to runway 32");
    expect(recognizeOne("cancel approach clearance")).toBe("Cancel approach clearance");
    expect(recognizeOne("approach clearance cancelled")).toBe("Approach clearance cancelled");
    expect(recognizeOne("execute missed approach")).toBe("Execute missed approach");
    expect(recognizeOne("i show you left of the final approach course")).toBe("I show you left of the final approach course");
    expect(recognizeOne("3 miles right of course")).toBe("3 miles right of course");
    expect(recognizeOne("say intentions")).toBe("Say intentions");
  });

  it("does not treat interception as an approach clearance", () => {
    expect(recognizeOne("join the localizer")).not.toMatch(/cleared/i);
    expect(recognizeOne("join the runway 14 localizer")).not.toMatch(/cleared/i);
  });
});

describe("VFR, holding and separation families (8.6)", () => {
  it("recognizes VFR, practice approach and separation phrases", () => {
    expect(recognizeOne("maintain vfr")).toBe("Maintain VFR");
    expect(recognizeOne("maintain vfr conditions")).toBe("Maintain VFR conditions");
    expect(recognizeOne("remain vfr")).toBe("Remain VFR");
    expect(recognizeOne("maintain vfr at or below 2500")).toBe("Maintain VFR at or below 2500");
    expect(recognizeOne("practice approach approved")).toBe("Practice approach approved");
    expect(recognizeOne("no separation services provided")).toBe("No separation services provided");
    expect(recognizeOne("proceed northbound")).toBe("Proceed northbound");
    expect(recognizeOne("proceed on course")).toBe("Proceed on course");
    expect(recognizeOne("continue inbound")).toBe("Continue inbound");
    expect(recognizeOne("follow the 737")).toBe("Follow the 737");
    expect(recognizeOne("follow the 737 on five mile final")).toBe("Follow the 737 on five mile final");
    expect(recognizeOne("number two")).toBe("Number two");
    expect(recognizeOne("maintain visual separation")).toBe("Maintain visual separation");
    expect(recognizeOne("hold northwest of missi as published")).toBe("Hold northwest of MISSI as published");
    expect(recognizeOne("hold northwest of missi")).toBe("Hold northwest of MISSI");
    expect(recognizeOne("hold northwest as published")).toBe("Hold northwest as published");
    expect(recognizeOne("cleared to missi")).toBe("Cleared to MISSI");
    expect(recognizeOne("left turns")).toBe("Left turns");
    expect(recognizeOne("expect further clearance 1510")).toBe("Expect further clearance 1510");
  });
});

describe("negative cases", () => {
  it("grants nothing for an invalid runway", () => {
    expect(recognizeOne("cleared ils runway 45 approach")).toBeNull();
  });

  it("does not match questions", () => {
    expect(recognizeOne("are you established on the localizer")).toBeNull();
  });

  it("grants nothing for an invalid time or altitude", () => {
    expect(recognizeOne("expect further clearance 2570")).toBeNull();
    expect(recognizeOne("maintain vfr at or below 2550")).toBeNull();
    expect(recognizeOne("follow the runway 14")).toBeNull();
  });
});
