import { describe, expect, it } from "vitest";
import { FAMILIES } from "./cross_hold";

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

describe("G-CROSS", () => {
  it("crossing at a taxiway", () => {
    expect(recognizeOne("cross runway 18 at charlie two")).toBe("Cross runway 18 at Charlie two");
  });
  it("crossing with a short taxiway name", () => {
    expect(recognizeOne("cross runway 36 at c2")).toBe("Cross runway 36 at Charlie two");
  });
  it("crossing at delta", () => {
    expect(recognizeOne("cross runway 18 at delta")).toBe("Cross runway 18 at Delta");
  });
  it("crossing without a taxiway", () => {
    expect(recognizeOne("cross runway 18")).toBe("Cross runway 18");
  });
  it("crossing without delay", () => {
    expect(recognizeOne("cross runway 18 at charlie two without delay")).toBe(
      "Cross runway 18 at Charlie two without delay",
    );
  });
});

describe("G-HOLDSHORT", () => {
  it("hold short of a runway", () => {
    expect(recognizeOne("hold short of runway 18")).toBe("Hold short of runway 18");
  });
  it("hold short of a runway at a crossing taxiway", () => {
    expect(recognizeOne("hold short runway 18 at c2")).toBe("Hold short of runway 18 at Charlie two");
  });
  it("hold short with traffic", () => {
    expect(recognizeOne("hold short of runway 14, traffic a 737 on 2 mile final")).toBe(
      "Hold short of runway 14, traffic a 737 on 2 mile final",
    );
  });
  it("hold short of the runway", () => {
    expect(recognizeOne("hold short of the runway")).toBe("Hold short of the runway");
  });
  it("hold short of a taxiway", () => {
    expect(recognizeOne("hold short charlie two")).toBe("Hold short Charlie two");
  });
});

describe("G-HOLDPOS", () => {
  it("hold position", () => {
    expect(recognizeOne("hold position")).toBe("Hold position");
  });
  it("hold your position", () => {
    expect(recognizeOne("hold your position")).toBe("Hold position");
  });
  it("stop", () => {
    expect(recognizeOne("stop")).toBe("Hold position");
  });
  it("stop there", () => {
    expect(recognizeOne("stop there")).toBe("Hold position");
  });
  it("stop taxi", () => {
    expect(recognizeOne("stop taxi")).toBe("Hold position");
  });
});

describe("G-HOLDFOR", () => {
  it("hold for traffic", () => {
    expect(recognizeOne("hold for traffic")).toBe("Hold for traffic");
  });
  it("hold for wake turbulence", () => {
    expect(recognizeOne("hold for wake turbulence")).toBe("Hold for wake turbulence");
  });
});

describe("G-FOLLOW", () => {
  it("follow traffic ahead", () => {
    expect(recognizeOne("follow the cessna ahead")).toBe("Follow the cessna ahead");
  });
  it("follow traffic with a runway and route", () => {
    expect(recognizeOne("follow the cessna ahead, runway 18, taxi via alpha, charlie")).toBe(
      "Follow the cessna ahead, runway 18, taxi via Alpha, Charlie",
    );
  });
});

describe("G-GIVEWAY", () => {
  it("give way to traffic", () => {
    expect(recognizeOne("give way to the cessna")).toBe("Give way to the cessna");
  });
  it("yield to traffic", () => {
    expect(recognizeOne("yield to the 737")).toBe("Give way to the 737");
  });
  it("let traffic pass", () => {
    expect(recognizeOne("let the 737 pass")).toBe("Give way to the 737");
  });
});

describe("G-EXPEDITE", () => {
  it("taxi without delay keeps its modifier", () => {
    expect(recognizeOne("taxi without delay")).toBe("Taxi without delay");
  });
  it("bare taxi is not a phrase", () => {
    expect(recognizeOne("taxi")).toBeNull();
  });
  it("expedite taxi", () => {
    expect(recognizeOne("expedite taxi")).toBe("Taxi without delay");
  });
  it("no delay", () => {
    expect(recognizeOne("no delay")).toBe("Taxi without delay");
  });
});

describe("G-TAXIPLACE", () => {
  it("taxi to the gate via alpha", () => {
    expect(recognizeOne("taxi to the gate via alpha")).toBe("Taxi to the gate via Alpha");
  });
  it("taxi to parking via alpha", () => {
    expect(recognizeOne("taxi to parking via alpha")).toBe("Taxi to parking via Alpha");
  });
  it("taxi to a numbered gate", () => {
    expect(recognizeOne("taxi to gate 3 alpha via alpha")).toBe("Taxi to gate 3 alpha via Alpha");
  });
  it("taxi to the flight school with a crossing", () => {
    expect(
      recognizeOne("taxi to the flight school via alpha, charlie, charlie two, cross runway 18 at charlie two"),
    ).toBe("Taxi to the flight school via Alpha, Charlie, Charlie two, cross runway 18 at Charlie two");
  });
});

describe("G-TAXI (taxi back)", () => {
  it("taxi back to a runway after a rejected takeoff", () => {
    expect(recognizeOne("taxi back to runway 18 via alpha, charlie")).toBe("Runway 18, taxi via Alpha, Charlie");
  });
});

describe("negatives and invalid slots", () => {
  it("a question is not an instruction", () => {
    expect(recognizeOne("can you hold position")).toBeNull();
  });
  it("a negation is not an instruction", () => {
    expect(recognizeOne("do not hold position")).toBeNull();
  });
  it("a taxiway that is not a crossing point is refused", () => {
    expect(recognizeOne("cross runway 18 at alpha")).toBeNull();
  });
});
