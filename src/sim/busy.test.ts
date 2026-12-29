import { describe, it, expect } from "vitest";
import { createWorld } from "./world";
import { normalize } from "../radio/rules";

describe("busy scenario (plan 10.3)", () => {
  it("creates United at gate 3, N123AB and AAL2448 inbound", () => {
    const w = createWorld("busy");
    expect(Object.keys(w.aircraft).sort()).toEqual(["AAL2448", "N123AB", "UAL678"]);
    expect(w.aircraft.UAL678.phase).toBe("parked");
    expect(w.aircraft.UAL678.node).toBe("G3");
    expect(w.aircraft.N123AB.phase).toBe("ready_to_taxi");
    expect(w.aircraft.AAL2448.phase).toBe("inbound");
  });
});

describe("AAL1522 and UAL678 callsigns", () => {
  it.each([
    ["american 1522, request push", "AAL1522"],
    ["American fifteen twenty-two, request push", "AAL1522"],
    ["aal 1522, request push", "AAL1522"],
    ["united 678, request push", "UAL678"],
    ["United six seventy-eight, request push", "UAL678"],
    ["ual 678, request push", "UAL678"],
  ])("accepts %s", (said, callsign) => {
    expect(normalize(said).callsign).toBe(callsign);
  });
});
