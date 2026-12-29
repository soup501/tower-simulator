import { describe, expect, it } from "vitest";
import { FAMILIES } from "./taxi_out";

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

describe("G-TAXI", () => {
  it("taxi to runway via route", () => {
    expect(recognizeOne("taxi to runway 14 via alpha")).toBe("Runway 14, taxi via Alpha");
  });
  it("taxi runway via route", () => {
    expect(recognizeOne("taxi runway 14 via alpha")).toBe("Runway 14, taxi via Alpha");
  });
  it("route first", () => {
    expect(recognizeOne("via charlie two, charlie, alpha, taxi to runway 14")).toBe("Runway 14, taxi via Charlie Two, Charlie, Alpha");
  });
  it("cleared to taxi", () => {
    expect(recognizeOne("cleared to taxi to runway 14 via charlie two, charlie, alpha")).toBe("Runway 14, taxi via Charlie Two, Charlie, Alpha");
  });
  it("proceed to runway", () => {
    expect(recognizeOne("proceed to runway 32 via delta, alpha")).toBe("Runway 32, taxi via Delta, Alpha");
  });
  it("taxi back to runway (G-TAXI in 6.5)", () => {
    expect(recognizeOne("taxi back to runway 14 via alpha")).toBe("Runway 14, taxi via Alpha");
  });
  it("+ crossing with a taxiway", () => {
    expect(recognizeOne("taxi to runway 14 via charlie two, charlie, alpha, cross runway 18 at charlie two")).toBe(
      "Runway 14, taxi via Charlie Two, Charlie, Alpha, cross runway 18 at Charlie Two",
    );
  });
  it("+ crossing without a taxiway", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, cross runway 18")).toBe("Runway 14, taxi via Alpha, cross runway 18");
  });
  it("+ crossing and hold short of the assigned runway", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, cross runway 18 and hold short of runway 14")).toBe(
      "Runway 14, taxi via Alpha, cross runway 18, hold short runway 14",
    );
  });
  it("+ hold short of the assigned runway", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, hold short runway 14")).toBe("Runway 14, taxi via Alpha, hold short runway 14");
  });
  it("+ hold short of a crossing runway", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, hold short of runway 18")).toBe("Runway 14, taxi via Alpha, hold short runway 18");
  });
  it("+ hold short of a crossing runway at a taxiway", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, hold short of runway 18 at charlie two")).toBe(
      "Runway 14, taxi via Alpha, hold short runway 18 at Charlie Two",
    );
  });
});

describe("G-TAXIPLACE", () => {
  it("taxi to parking", () => {
    expect(recognizeOne("taxi to parking via alpha")).toBe("Taxi to parking via Alpha");
  });
  it("taxi to the gate", () => {
    expect(recognizeOne("taxi to the gate via alpha")).toBe("Taxi to the gate via Alpha");
  });
  it("proceed to the ramp", () => {
    expect(recognizeOne("proceed to the ramp via alpha")).toBe("Taxi to the ramp via Alpha");
  });
  it("taxi to a numbered gate", () => {
    expect(recognizeOne("taxi to gate 3 via delta")).toBe("Taxi to Gate 3 via Delta");
    expect(recognizeOne("taxi to gate 3a via delta")).toBeNull();
  });
});

describe("G-CONTINUE", () => {
  it("continue taxiing", () => {
    expect(recognizeOne("continue taxiing")).toBe("Continue taxiing");
  });
  it("resume taxi", () => {
    expect(recognizeOne("resume taxi")).toBe("Continue taxiing");
  });
  it("continue via route", () => {
    expect(recognizeOne("continue via alpha, charlie")).toBe("Continue taxiing via Alpha, Charlie");
  });
});

describe("G-REROUTE", () => {
  it("taxi via route", () => {
    expect(recognizeOne("taxi via charlie two, alpha")).toBe("Taxi via Charlie Two, Alpha");
  });
  it("revised taxi, via route", () => {
    expect(recognizeOne("revised taxi, via delta, alpha")).toBe("Taxi via Delta, Alpha");
  });
});

describe("G-RWYCHANGE", () => {
  it("change to runway, taxi via", () => {
    expect(recognizeOne("change to runway 32, taxi via alpha")).toBe("Change to runway 32, taxi via Alpha");
  });
  it("runway change, runway with hold short", () => {
    expect(recognizeOne("runway change, runway 32, taxi via alpha, hold short runway 32")).toBe(
      "Change to runway 32, taxi via Alpha, hold short runway 32",
    );
  });
});

describe("G-INTERSECT", () => {
  it("runway at taxiway, taxi via", () => {
    expect(recognizeOne("runway 14 at alpha, taxi via alpha")).toBe("Runway 14 at Alpha, taxi via Alpha");
  });
});

describe("G-PROGRESSIVE", () => {
  it("turn left on taxiway", () => {
    expect(recognizeOne("turn left on alpha")).toBe("Turn left on Alpha");
  });
  it("turn right at taxiway", () => {
    expect(recognizeOne("turn right at charlie two")).toBe("Turn right on Charlie Two");
  });
});

describe("negatives", () => {
  it("unknown taxiway is refused", () => {
    expect(recognizeOne("taxi via bravo")).toBeNull();
  });
  it("negation is refused", () => {
    expect(recognizeOne("do not continue taxiing")).toBeNull();
  });
  it("hold short of a different runway is refused", () => {
    expect(recognizeOne("taxi to runway 14 via alpha, hold short runway 32")).toBeNull();
  });
});
