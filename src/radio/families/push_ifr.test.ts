import { describe, expect, it } from "vitest";
import { FAMILIES } from "./push_ifr";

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

describe("G-PUSHDIR and pushback sub-clauses", () => {
  it("recognizes pushback with a direction", () => {
    expect(recognizeOne("pushback approved, face north")).toBe("Pushback approved, face north");
    expect(recognizeOne("pushback approved, tail southwest")).toBe("Pushback approved, tail southwest");
    expect(recognizeOne("pushback approved, nose east")).toBe("Pushback approved, nose east");
    expect(recognizeOne("face north")).toBe("Face north");
  });
});

describe("G-START", () => {
  it("recognizes start only", () => {
    expect(recognizeOne("start approved")).toBe("Start approved");
    expect(recognizeOne("start up approved")).toBe("Start up approved");
    expect(recognizeOne("start engines")).toBe("Start engines");
    expect(recognizeOne("start engines, advise when ready to taxi")).toBe("Start engines, advise when ready to taxi");
  });
});

describe("G-HOLDPUSH", () => {
  it("recognizes push denied or stopped", () => {
    expect(recognizeOne("hold your push")).toBe("Hold your push");
    expect(recognizeOne("hold push")).toBe("Hold your push");
    expect(recognizeOne("stop your push")).toBe("Hold your push");
    expect(recognizeOne("hold your push, for traffic")).toBe("Hold your push, for traffic");
  });
});

describe("G-ADVISE", () => {
  it("recognizes advise when ready to taxi", () => {
    expect(recognizeOne("advise when ready to taxi")).toBe("Advise when ready to taxi");
    expect(recognizeOne("call when ready to taxi")).toBe("Advise when ready to taxi");
  });
});

describe("G-DELAY", () => {
  it("recognizes advisory delays", () => {
    expect(recognizeOne("expect a 15 minute delay due to weather")).toBe("Expect a 15 minute delay due to weather");
    expect(recognizeOne("expect engine start in 10 minutes")).toBe("Expect engine start in 10 minutes");
  });
});

describe("G-IFR", () => {
  it("recognizes the clearance sub-clauses", () => {
    expect(recognizeOne("cleared to houston intercontinental airport as filed")).toBe(
      "Cleared to houston intercontinental airport as filed",
    );
    expect(recognizeOne("departure frequency 126.55")).toBe("Departure frequency 126.55");
  });

  it("recognizes the full clearance", () => {
    expect(
      recognizeOne("cleared to houston intercontinental airport as filed, maintain 3000, departure frequency 126.55, squawk 4312"),
    ).toBe("Cleared to houston intercontinental airport as filed, maintain 3000, departure frequency 126.55, squawk 4312");
    expect(
      recognizeOne(
        "cleared to dallas love airport as filed, maintain 5000, expect 9000 10 minutes after departure, departure frequency 118.3, squawk 1200",
      ),
    ).toBe(
      "Cleared to dallas love airport as filed, maintain 5000, expect 9000 10 minutes after departure, departure frequency 118.3, squawk 1200",
    );
  });
});

describe("G-AMEND", () => {
  it("recognizes altitude and route amendments", () => {
    expect(recognizeOne("amend altitude, maintain 4000")).toBe("Amend altitude, maintain 4000");
    expect(recognizeOne("change fator to read missi, rest of route unchanged")).toBe(
      "Change FATOR to read MISSI, rest of route unchanged",
    );
  });
});

describe("G-HFR", () => {
  it("recognizes hold for release", () => {
    expect(recognizeOne("hold for release")).toBe("Hold for release");
    expect(recognizeOne("hold for release, expect 20 minute departure delay")).toBe(
      "Hold for release, expect 20 minute departure delay",
    );
    expect(recognizeOne("expect departure delay")).toBe("Expect departure delay");
  });
});

describe("G-RELEASE", () => {
  it("recognizes release for departure", () => {
    expect(recognizeOne("released for departure")).toBe("Released for departure");
    expect(recognizeOne("released for departure at 1435")).toBe("Released for departure at 1435");
  });
});

describe("negative cases", () => {
  it("returns null for questions and negations", () => {
    expect(recognizeOne("can you hold your push")).toBeNull();
    expect(recognizeOne("not released for departure")).toBeNull();
    expect(recognizeOne("departure frequency 99.5")).toBeNull();
    expect(recognizeOne("released for departure at 2578")).toBeNull();
  });
});
