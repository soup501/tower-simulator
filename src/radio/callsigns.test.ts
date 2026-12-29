import { describe, it, expect } from "vitest";
import { FLIGHTS, callsignIn, spokenCallsign } from "./callsigns";
import { normalize } from "./rules";

describe("flight registry", () => {
  it.each(FLIGHTS.map((f) => [f.id, f.spoken] as const))("recognises %s from its spoken form at the front", (id, spoken) => {
    const r = normalize(`${spoken}, taxi via charlie`);
    expect(r.callsign).toBe(id);
    expect(r.body).toBe("taxi via charlie");
  });

  it.each(FLIGHTS.map((f) => [f.id, f.spoken] as const))("recognises %s from its spoken form at the back", (id, spoken) => {
    const r = normalize(`runway 14, cleared to land, ${spoken}`);
    expect(r.callsign).toBe(id);
    expect(r.body).toBe("runway 14, cleared to land");
  });

  it("keeps the spoken forms that worked before", () => {
    const cases: [string, string][] = [
      ["United 1234", "UAL1234"],
      ["UAL1234", "UAL1234"],
      ["united one two three four", "UAL1234"],
      ["American twenty four forty eight", "AAL2448"],
      ["American two four four eight", "AAL2448"],
      ["American fifteen twenty two", "AAL1522"],
      ["AAL 1522", "AAL1522"],
      ["United six hundred seventy eight", "UAL678"],
      ["UAL 678", "UAL678"],
      ["Skyhawk one two three alpha bravo", "N123AB"],
      ["Cessna 123 AB", "N123AB"],
      ["November three alpha bravo", "N123AB"],
    ];
    for (const [spoken, id] of cases) {
      expect(normalize(`${spoken}, hold position`).callsign, spoken).toBe(id);
    }
  });

  it("accepts the digit form of the new flights", () => {
    expect(normalize("AAL2928, hold position").callsign).toBe("AAL2928");
    expect(normalize("AAL3764, hold position").callsign).toBe("AAL3764");
    expect(normalize("N218VT, hold position").callsign).toBe("N218VT");
    expect(normalize("N55QQ, hold position").callsign).toBe("N55QQ");
    expect(normalize("N44HV, hold position").callsign).toBe("N44HV");
  });

  it("does not recognise a callsign that is not registered", () => {
    expect(callsignIn("united 1235, hold position")).toBeNull();
    expect(normalize("united 1235, hold position").callsign).toBeNull();
    expect(normalize("skyhawk one two three delta, hold position").callsign).toBeNull();
    expect(normalize("delta 1234, hold position").callsign).toBeNull();
    expect(normalize("runway 14, cleared to land, southwest 1234").callsign).toBeNull();
  });

  it("returns the id and the rest of the transmission from callsignIn", () => {
    expect(callsignIn("american twenty nine twenty eight, hold position")).toEqual({ id: "AAL2928", rest: "hold position" });
  });

  it("returns the pilot telephony for a registered id", () => {
    expect(spokenCallsign("UAL1234")).toBe("United twelve thirty-four");
    expect(spokenCallsign("N218VT")).toBe("Skyhawk two one eight victor tango");
    expect(spokenCallsign("NOPE")).toBeNull();
  });

  it("has unique ids", () => {
    const ids = FLIGHTS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
