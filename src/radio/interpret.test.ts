import { describe, it, expect } from "vitest";
import { createWorld, step, type World } from "../sim/world";
import { interpret } from "./interpret";
import { handleTyped } from "./commands";

const phase = (w: World, id = "UAL1234") => w.aircraft[id].phase;

describe("interpret", () => {
  it("applies a standard pushback clearance with a callsign spoken as digits", () => {
    const r = interpret(createWorld("departure"), "United 1234, pushback approved, expect runway 14");
    expect(r.ok).toBe(true);
    expect(phase(r.world)).toBe("pushing");
  });

  it("changes nothing when the instruction is reversed", () => {
    const w = createWorld("ga");
    const r = interpret(w, "Skyhawk one two three alpha bravo, do not cross runway 18", "N123AB");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Not understood");
  });

  it("does not approve pushback that was denied", () => {
    const w = createWorld("departure");
    const r = interpret(w, "United 1234, pushback not approved, stand by");
    expect(r.ok).toBe(false);
    expect(phase(r.world)).toBe("parked");
  });

  it("does not start a takeoff from an expectation", () => {
    let w = createWorld("departure");
    w = interpret(w, "pushback approved, expect runway 14").world;
    for (let i = 0; i < 400; i++) w = step(w);
    const r = interpret(w, "expect takeoff clearance runway 14 in two minutes", "UAL1234");
    expect(r.ok).toBe(false);
    expect(phase(r.world)).not.toBe("rolling");
  });

  it("names a wrong flight number and suggests the real one, without clearing the selected aircraft", () => {
    const w = createWorld("shift");
    for (const said of ["american 2248", "American twenty-two forty-eight"]) {
      const r = interpret(w, `${said}, runway 14, cleared to land`, "AAL2448");
      expect(r.ok).toBe(false);
      expect(r.world.aircraft).toEqual(w.aircraft);
      expect(r.message).toMatch(/^American .+ is not an aircraft you are controlling\. Did you mean American 2448\?$/);
    }
    expect(interpret(w, "N218VT, runway 14, cleared to land", "AAL2448").message).toContain("N218VT is not");
  });

  it("accepts an instruction for a named aircraft whatever the selected aircraft is doing", () => {
    const w = createWorld("shift");
    const r = interpret(w, "american 2448, runway 14, cleared to land", "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.landingCleared).toBe(true);
    expect(r.world.aircraft.UAL1234).toEqual(w.aircraft.UAL1234);
  });

  it("never gives a tower instruction to the selected aircraft, and suggests the one it suits", () => {
    const w = createWorld("shift");
    const r = interpret(w, "runway 14, cleared to land", "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
    expect(r.message).toContain("United 1234 is parked, so that does not apply. Did you mean American 2448?");
  });

  it("clears American 2448 to land on Tower", () => {
    const r = interpret(createWorld("shift"), "american 2448, runway 14, cleared to land", "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.landingCleared).toBe(true);
  });
});

describe("interpret replies", () => {
  it("says a recognized but unsimulated phrase was understood and nothing was issued", () => {
    const w = createWorld("departure");
    const r = interpret(w, "United 1234, stand by", "UAL1234");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Understood: Stand by. This is not simulated yet, so nothing was issued.");
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("explains a question and a negation", () => {
    const w = createWorld("ga");
    expect(interpret(w, "N123AB, cross runway 18?", "N123AB").message).toContain("That was a question");
    expect(interpret(w, "N123AB, do not cross runway 18", "N123AB").message).toContain("Not understood. A negated");
  });

  it("refuses a heading on short final: the aircraft is below 1,000 ft (plan 9.6)", () => {
    expect(interpret(createWorld("arrival"), "American 2448, turn left heading 180", "AAL2448").message).toContain("on short final");
  });
});

describe("gate occupancy and string-path acknowledgements", () => {
  it("refuses taxi to a gate a parked aircraft holds, and the aircraft stays where it was", () => {
    const w = createWorld("arrival");
    const vac = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
    const blocker = { ...w.aircraft.AAL2448, id: "BLK1", callsign: "BLK1", phase: "parked" as const, node: "G6", path: [] };
    const occupied = { ...vac, aircraft: { ...vac.aircraft, BLK1: blocker } };
    const r = interpret(occupied, "American 2448, taxi to gate 6 via alpha", "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, gate six is occupied.");
    expect(r.world.aircraft.AAL2448).toMatchObject({ phase: "vacated", path: [] });
  });

  it("turn base is no longer a string command: handleTyped does not acknowledge it (air.ts applies it)", () => {
    const r = handleTyped(createWorld("arrival"), "tower", "turn base", "AAL2448", "turn base");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Not understood in this state.");
  });
});

describe("airline callsigns AAL1522 and UAL678", () => {
  // The shift world has no AAL1522. Add one as a literal aircraft, spread from an existing one.
  const withAal1522 = () => {
    const base = createWorld("shift");
    const src = base.aircraft.AAL2448;
    return {
      ...base,
      aircraft: {
        ...base.aircraft,
        AAL1522: { ...src, id: "AAL1522", callsign: "AAL1522", spoken: "American fifteen twenty-two" },
      },
    };
  };
  const busy = () => createWorld("busy");

  it("accepts a contact instruction to AAL1522 with the spoken callsign", () => {
    const r = interpret(withAal1522(), "American fifteen twenty-two, contact tower", "AAL1522");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL1522.frequency).toBe("tower");
  });

  it("accepts a contact instruction to AAL1522 with the digits", () => {
    const r = interpret(withAal1522(), "American 1522, contact tower");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL1522.frequency).toBe("tower");
  });

  it("refuses an instruction to AAL1522 when it is not in the world, and changes nothing", () => {
    const w = createWorld("shift");
    const r = interpret(w, "American fifteen twenty-two, contact tower", "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft).toEqual(w.aircraft);
  });

  it("accepts a pushback instruction to UAL678 by the spoken and digit forms", () => {
    const w = busy();
    const spoken = interpret(w, "United six seventy-eight, pushback approved, expect runway 14");
    expect(spoken.ok).toBe(true);
    expect(spoken.world.aircraft.UAL678.phase).toBe("pushing");
    const digits = interpret(w, "United 678, pushback approved, expect runway 14");
    expect(digits.ok).toBe(true);
    expect(digits.world.aircraft.UAL678.phase).toBe("pushing");
  });

  it("refuses an unknown airline callsign and does not give it to the selected aircraft", () => {
    const w = busy();
    const r = interpret(w, "United 999, pushback approved, expect runway 14", "UAL678");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft.UAL678.phase).toBe("parked");
  });
});
