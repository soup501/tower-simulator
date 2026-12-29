import { describe, expect, it } from "vitest";
import { FAMILIES } from "./departure";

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

describe("departure families", () => {
  it("continue holding and its alternatives", () => {
    expect(recognizeOne("continue holding")).toBe("Continue holding");
    expect(recognizeOne("keep holding")).toBe("Continue holding");
    expect(recognizeOne("hold in position")).toBe("Continue holding");
  });

  it("taxi off the runway, with and without a taxiway", () => {
    expect(recognizeOne("taxi off the runway")).toBe("Taxi off the runway");
    expect(recognizeOne("exit the runway")).toBe("Taxi off the runway");
    expect(recognizeOne("taxi off the runway via alpha")).toBe("Taxi off the runway via A");
    expect(recognizeOne("taxi off the runway via charlie two")).toBe("Taxi off the runway via C2");
    expect(recognizeOne("taxi off the runway via bravo")).toBeNull();
  });

  it("fly runway heading", () => {
    expect(recognizeOne("fly runway heading")).toBe("Fly runway heading");
  });

  it("left and right closed traffic", () => {
    expect(recognizeOne("left closed traffic approved")).toBe("Left closed traffic approved");
    expect(recognizeOne("right closed traffic approved")).toBe("Right closed traffic approved");
    expect(recognizeOne("left closed traffic approved, report downwind")).toBe(
      "Left closed traffic approved, report downwind",
    );
    expect(recognizeOne("make right closed traffic")).toBe("Right closed traffic approved");
    expect(recognizeOne("remain in the pattern")).toBe("Remain in the pattern");
  });

  it("contact departure with and without the frequency", () => {
    expect(recognizeOne("contact departure")).toBe("Contact departure");
    expect(recognizeOne("contact departure 126.55")).toBe("Contact departure 126.55");
  });

  it("runway clearance clause, prompt and intersection forms", () => {
    expect(recognizeOne("runway 14, cleared for takeoff")).toBe("Cleared for takeoff runway 14");
    expect(recognizeOne("runway 32, cleared for takeoff")).toBe("Cleared for takeoff runway 32");
    expect(recognizeOne("runway 14, cleared for immediate takeoff")).toBe(
      "Cleared for immediate takeoff runway 14",
    );
    expect(recognizeOne("runway 14 at charlie two, cleared for takeoff")).toBe(
      "Cleared for takeoff runway 14 at C2",
    );
  });

  it("refuses questions, negations and unknown slots", () => {
    expect(recognizeOne("not continue holding")).toBeNull();
    expect(recognizeOne("do not fly runway heading")).toBeNull();
    expect(recognizeOne("runway 15, cleared for takeoff")).toBeNull();
  });
});
