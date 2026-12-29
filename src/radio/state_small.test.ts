import { describe, it, expect } from "vitest";
import { createWorld, step, type World } from "../sim/world";
import { interpret } from "./interpret";

// Gets the GA aircraft (N123AB) taxiing on a route to runway 14.
function taxiing(): World {
  const r = interpret(createWorld("ga"), "Skyhawk one two three alpha bravo, runway 14, taxi via Alpha, hold short runway 14", "N123AB");
  expect(r.ok).toBe(true);
  return r.world;
}
const run = (w: World, n: number) => { for (let i = 0; i < n; i++) w = step(w); return w; };

describe("hold position, continue taxiing, contact", () => {
  it("holds a taxiing aircraft where it is", () => {
    const held = interpret(taxiing(), "Skyhawk one two three alpha bravo, hold position", "N123AB");
    expect(held.ok).toBe(true);
    const node = held.world.aircraft.N123AB.node;
    const after = run(held.world, 300);
    expect(after.aircraft.N123AB.node).toBe(node);
    expect(after.aircraft.N123AB.held).toBe(true);
  });

  it("resumes after continue taxiing", () => {
    const held = interpret(taxiing(), "Skyhawk one two three alpha bravo, hold position", "N123AB").world;
    const resumed = interpret(held, "Skyhawk one two three alpha bravo, continue taxiing", "N123AB");
    expect(resumed.ok).toBe(true);
    expect(resumed.world.aircraft.N123AB.held).toBe(false);
  });

  it("refuses continue taxiing when not held", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, continue taxiing", "N123AB");
    expect(r.ok).toBe(false);
  });

  it("refuses hold position for an aircraft that is not taxiing", () => {
    const r = interpret(createWorld("arrival"), "American 2448, hold position");
    expect(r.ok).toBe(false);
  });

  it("hands the aircraft over on contact tower", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, contact tower 118.5", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.frequency).toBe("tower");
  });

  it("acknowledges contact with the position the aircraft is already on", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, contact ground", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Already with Ground.");
  });
});

describe("hold for a reason, and expedite", () => {
  it("hold for traffic holds the aircraft", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, hold for traffic", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.held).toBe(true);
  });

  it("taxi without delay changes nothing but is acknowledged", () => {
    const w = taxiing();
    const r = interpret(w, "Skyhawk one two three alpha bravo, taxi without delay", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB).toEqual(w.aircraft.N123AB);
  });
});

describe("pushback as requested, hold push", () => {
  it("approved as requested pushes a parked aircraft", () => {
    const r = interpret(createWorld("departure"), "United 1234, approved as requested", "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.UAL1234.phase).toBe("pushing");
  });

  it("approved as requested is refused once the aircraft is moving", () => {
    const pushed = interpret(createWorld("departure"), "United 1234, push approved, expect runway 14", "UAL1234").world;
    expect(interpret(pushed, "United 1234, approved as requested", "UAL1234").ok).toBe(false);
  });

  it("hold push stops a pushing aircraft", () => {
    const pushed = interpret(createWorld("departure"), "United 1234, push approved, expect runway 14", "UAL1234").world;
    const r = interpret(pushed, "United 1234, hold your push", "UAL1234");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.UAL1234.phase).toBe("parked");
  });
});

describe("reroute while taxiing", () => {
  it("replaces the route and keeps the hold", () => {
    const w = taxiing();
    const hold = w.aircraft.N123AB.path[w.aircraft.N123AB.path.length - 1];
    const r = interpret(w, "Skyhawk one two three alpha bravo, taxi via Alpha", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.path[r.world.aircraft.N123AB.path.length - 1]).toBe(hold);
  });

  it("refuses a reroute when not taxiing", () => {
    const r = interpret(createWorld("ga"), "Skyhawk one two three alpha bravo, taxi via Alpha", "N123AB");
    expect(r.ok).toBe(false);
  });
});

describe("runway change, gate, landing cancel, continue holding, start", () => {
  it("changes runway and route while taxiing", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, change to runway 32, taxi via Alpha", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.path[r.world.aircraft.N123AB.path.length - 1]).toBe("HOLD32");
  });

  it("refuses a runway change to a runway with no hold", () => {
    expect(interpret(taxiing(), "Skyhawk one two three alpha bravo, change to runway 36, taxi via Alpha", "N123AB").ok).toBe(false);
  });

  it("refuses a runway change while not taxiing", () => {
    const r = interpret(createWorld("ga"), "Skyhawk one two three alpha bravo, change to runway 36, taxi via Alpha", "N123AB");
    expect(r.ok).toBe(false);
  });

  it("refuses taxi to the gate before the aircraft is clear of the runway", () => {
    const r = interpret(taxiing(), "Skyhawk one two three alpha bravo, taxi to the gate via Alpha", "N123AB");
    expect(r.ok).toBe(false);
  });

  it("cancels a landing clearance on final", () => {
    const w = createWorld("arrival");
    const cleared = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, landingCleared: true } } };
    const r = interpret(cleared, "American 2448, cancel landing clearance", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.landingCleared).toBe(false);
  });

  it("refuses continue holding for an aircraft that is not holding", () => {
    expect(interpret(createWorld("arrival"), "American 2448, continue holding", "AAL2448").ok).toBe(false);
  });

  it("refuses start approved unless the aircraft is pushing", () => {
    expect(interpret(createWorld("departure"), "United 1234, start approved", "UAL1234").ok).toBe(false);
  });
});

describe("pilot request store, approach and pattern defaults", () => {
  it("answers the open pushback request once", () => {
    const first = interpret(createWorld("departure"), "United 1234, approved as requested", "UAL1234");
    expect(first.ok).toBe(true);
    expect(first.world.aircraft.UAL1234.pendingRequest).toBe(false);
    expect(interpret(first.world, "United 1234, approved as requested", "UAL1234").ok).toBe(false);
  });

  it("clears an approach on final", () => {
    const r = interpret(createWorld("arrival"), "American 2448, cleared ILS runway 14 approach", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.approachCleared).toBe(true);
  });

  it("refuses an approach clearance for a parked aircraft", () => {
    expect(interpret(createWorld("departure"), "United 1234, cleared ILS runway 14 approach", "UAL1234").ok).toBe(false);
  });

  it("a missed approach is a go-around", () => {
    const r = interpret(createWorld("arrival"), "American 2448, execute missed approach", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.phase).toBe("go_around");
  });

  it("refuses turn base on final: it is a downwind instruction (plan 8.5)", () => {
    const r = interpret(createWorld("arrival"), "American 2448, turn base", "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("not on downwind");
    expect(r.world.aircraft.AAL2448.phase).toBe("final");
  });
});

describe("numbered gates", () => {
  it("taxis a vacated aircraft to gate 6 along the apron", () => {
    const w = createWorld("arrival");
    const vac = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
    const r = interpret(vac, "american 2448 taxi to gate 6 via alpha", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.path[r.world.aircraft.AAL2448.path.length - 1]).toBe("G6");
  });

  it("asks which gate when no number is given", () => {
    const w = createWorld("arrival");
    const vac = { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
    expect(interpret(vac, "American 2448, taxi to the gate via Alpha", "AAL2448").message).toContain("Which gate");
  });
});

describe("general aviation means the flight school", () => {
  const vacated = () => {
    const w = createWorld("arrival");
    return { ...w, aircraft: { ...w.aircraft, AAL2448: { ...w.aircraft.AAL2448, phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
  };
  it("taxi to general aviation parking goes to the flight school", () => {
    const r = interpret(vacated(), "american 2448 taxi to general aviation parking via alpha", "AAL2448");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL2448.path[r.world.aircraft.AAL2448.path.length - 1]).toBe("FS");
  });
  it("taxi to ramp goes to the flight school", () => {
    expect((() => { const p = interpret(vacated(), "american 2448 taxi to ramp via alpha", "AAL2448").world.aircraft.AAL2448.path; return p[p.length - 1]; })()).toBe("FS");
  });
});
