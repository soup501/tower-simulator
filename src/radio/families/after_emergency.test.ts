import { describe, expect, it } from "vitest";
import { FAMILIES } from "./after_emergency";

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

describe("after landing (7.4)", () => {
  it("T-EXIT named exits", () => {
    expect(recognizeOne("turn left at alpha 3")).toBe("Turn left at A3");
    expect(recognizeOne("turn right at charlie two, hold short of runway 14")).toBe(
      "Turn right at C2, hold short of runway 14",
    );
    expect(recognizeOne("exit at alpha three")).toBe("Exit at A3");
    expect(recognizeOne("turn left next taxiway")).toBe("Turn left next taxiway");
  });

  it("T-EXITNOW exit without delay", () => {
    expect(recognizeOne("exit the runway without delay")).toBe("Exit the runway without delay");
    expect(recognizeOne("expedite off the runway")).toBe("Exit the runway without delay");
  });

  it("C-CONTACT ground after landing", () => {
    expect(recognizeOne("contact ground")).toBe("Contact ground");
    expect(recognizeOne("contact ground 121.8")).toBe("Contact ground 121.8");
    expect(recognizeOne("when clear")).toBe("When clear");
  });

  it("T-BACKTAXI", () => {
    expect(recognizeOne("back taxi runway 14")).toBe("Back-taxi runway 14");
    expect(recognizeOne("back taxi approved")).toBe("Back-taxi approved");
  });
});

describe("emergencies and alerts (9)", () => {
  it("E-ACK, E-NATURE, E-FUELSOB, E-ASSIST", () => {
    expect(recognizeOne("roger your emergency")).toBe("Roger your emergency");
    expect(recognizeOne("say nature of emergency and intentions")).toBe(
      "Say nature of emergency and intentions",
    );
    expect(recognizeOne("say fuel remaining and souls on board")).toBe(
      "Say fuel remaining and souls on board",
    );
    expect(recognizeOne("do you require assistance")).toBe("Do you require assistance?");
  });

  it("E-7700", () => {
    expect(recognizeOne("squawk 7700")).toBe("Squawk 7700");
    expect(recognizeOne("squawk mayday on 7700")).toBe("Squawk 7700");
  });

  it("E-TRAFFIC", () => {
    expect(recognizeOne("traffic alert twelve o'clock one mile advise you turn left immediately")).toBe(
      "Traffic alert, twelve o'clock, one mile, advise you turn left immediately",
    );
    expect(recognizeOne("traffic alert six o'clock two miles advise you climb and/or descend immediately")).toBe(
      "Traffic alert, six o'clock, two miles, advise you climb and/or descend immediately",
    );
  });

  it("E-LOWALT and E-WINDSHEAR", () => {
    expect(recognizeOne("low altitude alert check your altitude immediately")).toBe(
      "Low altitude alert, check your altitude immediately",
    );
    expect(recognizeOne("wind shear alert wind 180 at 25")).toBe("Wind shear alert, wind 180 at 25");
    expect(recognizeOne("low level wind shear advisories in effect")).toBe(
      "Low level wind shear advisories in effect",
    );
  });
});

describe("refusals", () => {
  it("refuses an unknown taxiway", () => {
    expect(recognizeOne("turn left at delta 2")).toBeNull();
  });

  it("refuses a contact frequency that is not ground", () => {
    expect(recognizeOne("contact ground 118.5")).toBeNull();
  });

  it("refuses a negated alert", () => {
    expect(recognizeOne("wind shear alert do not land")).toBeNull();
  });
});
