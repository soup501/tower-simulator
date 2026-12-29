import { describe, it, expect } from "vitest";
import { FLIGHTS, callsignIn, hearCallsign, spokenCallsign } from "./callsigns";
import { normalize } from "./rules";
import { tidy } from "./words";
import { WORDS } from "./freeform";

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

describe("callsigns in freely worded text", () => {
  const ids = ["UAL1234", "AAL1522", "AAL2448", "N123AB", "N218VT"];
  const hear = (text: string, here = ids) => {
    const h = hearCallsign(tidy(text, WORDS), here);
    return h.kind === "aircraft" ? `${h.id}: ${h.rest.join(" ")}` : h.kind === "type" ? `${h.name} ${h.fits.join("/")}: ${h.rest.join(" ")}` : h.kind === "unknown" ? `unknown ${h.name}` : h.kind;
  };

  it.each([
    "american 1522 push approved", "American 1522, push approved", "AAL1522 push approved", "aal 1522 push approved", "aa1522 push approved", "american airlines 1522 push approved",
    "american flight 1522 push approved", "american fifteen twenty two push approved", "american one five two two push approved", "american 15 22 push approved", "1522 push approved",
    "amercan 1522 push approved", "push approved american 1522", "push american 1522 approved", "ok american 1522 push approved", "american 1522 push approved american 1522",
  ])("%s", (text) => expect(hear(text).replace("ok ", "")).toBe("AAL1522: push approved"));

  it.each([
    "skyhawk 123ab turn base", "skyhawk 3ab turn base", "n123ab turn base", "N123AB turn base", "november 123 alpha bravo turn base", "cessna one two three alpha bravo turn base",
    "skyhawk three alpha bravo turn base", "3ab turn base", "123ab turn base",
  ])("%s", (text) => expect(hear(text)).toBe("N123AB: turn base"));

  it("does not take the traffic for the one addressed", () => {
    expect(hear("american 1522 push approved behind united 1234")).toBe("AAL1522: push approved behind united 1234");
    expect(hear("skyhawk 3ab number two follow the american 2448")).toBe("N123AB: number 2 follow the american 2448");
    expect(hear("3ab number two following a skyhawk")).toBe("N123AB: number 2 following a skyhawk");
    expect(hear("american 1522 traffic 3 miles westbound a cessna at 2500")).toBe("AAL1522: traffic 3 miles westbound a cessna at 2500");
  });

  it("never swaps an unknown callsign for another one, and speaks to one aircraft", () => {
    expect(hear("american 1523 push approved")).toBe("unknown American 1523");
    expect(hear("united 1522 push approved")).toBe("unknown United 1522");
    expect(hear("n99999 push approved")).toBe("unknown N99999");
    expect(hear("american 1522 american 2448 hold position")).toBe("two");
    expect(hear("american 1522 hold position united 9999")).toBe("two");
  });

  it("leaves the choice open when only the airline or the type is said", () => {
    expect(hear("american push approved")).toBe("American AAL1522/AAL2448: push approved");
    expect(hear("united push approved")).toBe("United UAL1234: push approved");
    expect(hear("skyhawk turn base")).toBe("Skyhawk N123AB/N218VT: turn base");
    expect(hear("push approved")).toBe("none");
  });

  it("leaves the choice open when two aircraft share a number or an ending", () => {
    const here = ["AAL1234", "UAL1234", "N123AB", "N553AB"];
    expect(hear("1234 push approved", here)).toBe("1234 AAL1234/UAL1234: push approved");
    expect(hear("skyhawk 3ab turn base", here)).toBe("3AB N123AB/N553AB: turn base");
    expect(hear("3ab turn base", here)).toBe("3AB N123AB/N553AB: turn base");
    expect(hear("united 1234 push approved", here)).toBe("UAL1234: push approved");
    expect(hear("skyhawk 123ab turn base 3ab", here)).toBe("N123AB: turn base 3ab");
    expect(hear("skyhawk 553ab turn base skyhawk 3ab", here)).toBe("N553AB: turn base");
  });

  it("does not read a runway, a heading or a frequency as a callsign", () => {
    for (const text of ["14 cleared for takeoff", "turn left 180", "contact tower 118.5", "descend 2500", "wind 140 at 9"]) expect(hear(text), text).toBe("none");
  });
});
