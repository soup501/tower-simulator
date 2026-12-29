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

  it.each([
    ["a new route", "taxi via Alpha"],
    ["a new runway and route", "change to runway 32, taxi via Alpha"],
  ])("%s ends hold position, and the aircraft moves again", (_, order) => {
    const held = interpret(taxiing(), "Skyhawk one two three alpha bravo, hold position", "N123AB").world;
    const r = interpret(held, `Skyhawk one two three alpha bravo, ${order}`, "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.N123AB.held).toBe(false);
    expect(run(r.world, 300).aircraft.N123AB.node).not.toBe(held.aircraft.N123AB.node);
  });

  it("a refused route leaves the aircraft held", () => {
    const held = interpret(taxiing(), "Skyhawk one two three alpha bravo, hold position", "N123AB").world;
    const r = interpret(held, "Skyhawk one two three alpha bravo, taxi via Delta", "N123AB");
    expect(r.ok).toBe(false);
    expect(r.world.aircraft.N123AB.held).toBe(true);
  });

  it("refuses a reroute when not taxiing", () => {
    const r = interpret(createWorld("ga"), "Skyhawk one two three alpha bravo, taxi via Alpha", "N123AB");
    expect(r.ok).toBe(false);
  });
});

describe("hold short of the runway on the way", () => {
  const ac = (w: World) => w.aircraft.N123AB;

  it("is read back, and the aircraft stops there until it is cleared to cross", () => {
    const r = interpret(createWorld("ga"), "Cessna 123AB, runway 14, taxi via charlie 2, charlie, alpha, hold short of runway 18", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.radio[r.world.radio.length - 1].text).toBe("Taxi to runway one four via Charlie two, Charlie, Alpha, hold short runway one eight, Skyhawk one two three alpha bravo.");
    const there = run(r.world, 1200);
    expect(ac(there).phase).toBe("crossing_hold");
    const over = interpret(there, "Skyhawk one two three alpha bravo, cross runway 18 at charlie two", "N123AB");
    expect(over.ok).toBe(true);
    expect(ac(run(over.world, 6000)).phase).toBe("ready_for_departure");
  });

  it("takes back a crossing clearance the aircraft still has", () => {
    const cleared = interpret(createWorld("ga"), "N123AB, runway 14, taxi via C2, C, A, cross runway 18 at C2", "N123AB").world;
    const again = { ...cleared, aircraft: { N123AB: { ...createWorld("ga").aircraft.N123AB, authorizedCrossings: ac(cleared).authorizedCrossings } } };
    expect(ac(again).authorizedCrossings).toHaveLength(1);
    const r = interpret(again, "N123AB, runway 14, taxi via C2, C, A, hold short of runway 18", "N123AB");
    expect(ac(run(r.world, 1200)).phase).toBe("crossing_hold");
  });

  it("is refused when that runway is not on the route", () => {
    const w = createWorld("arrival");
    const jet = { ...w, aircraft: { AAL2448: { ...w.aircraft.AAL2448, phase: "ready_to_taxi" as const, frequency: "ground" as const, node: "G3", path: [] } } };
    const r = interpret(jet, "American 2448, taxi to runway 14 via Alpha, hold short of runway 18", "AAL2448");
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Unable, runway one eight is not on this route.");
    expect(r.world.aircraft).toEqual(jet.aircraft);
  });

  it("works on the way back to the flight school", () => {
    const w = createWorld("ga");
    const vacated = { ...w, aircraft: { N123AB: { ...ac(w), phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
    const r = interpret(vacated, "Skyhawk 123AB, taxi to the flight school via Alpha, Charlie, Charlie two, hold short of runway 18", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Charlie two, hold short runway one eight, Skyhawk");
    expect(ac(run(r.world, 6000)).phase).toBe("crossing_hold");
  });

  it("on the way back to the flight school the crossing may be cleared with the taxi route", () => {
    const w = createWorld("ga");
    const vacated = { ...w, aircraft: { N123AB: { ...ac(w), phase: "vacated" as const, frequency: "ground" as const, node: "A3J", path: [] } } };
    const r = interpret(vacated, "Skyhawk 123AB, taxi to the flight school via Alpha, Charlie, Charlie two, cross runway 18 at Charlie two", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Charlie two, cross runway one eight at Charlie two, Skyhawk");
    let w2 = r.world;
    for (let i = 0; i < 6000 && ac(w2); i++) {
      w2 = step(w2);
      expect(ac(w2)?.phase).not.toBe("crossing_hold");
    }
    for (const no of ["cross runway 18 at Delta", "cross runway 36 at Charlie one"]) {
      const refused = interpret(vacated, `Skyhawk 123AB, taxi to the flight school via Alpha, Charlie, Charlie two, ${no}`, "N123AB");
      expect(refused.ok, no).toBe(false);
      expect(refused.world.aircraft, no).toEqual(vacated.aircraft);
    }
  });

  const onItsWay = () => interpret(createWorld("ga"), "N123AB, runway 14, taxi via C2, C, A, cross runway 18 at C2", "N123AB").world;

  it("said by itself takes back the crossing clearance, until the aircraft is on the crossing", () => {
    const w = onItsWay();
    expect(ac(w).authorizedCrossings).toHaveLength(1);
    const r = interpret(w, "Skyhawk 123AB, hold short of runway 18 at Charlie two, traffic on final", "N123AB");
    expect(r.ok).toBe(true);
    expect(r.world.radio[r.world.radio.length - 1].text).toBe("Hold short runway one eight at Charlie two, Skyhawk one two three alpha bravo.");
    expect(ac(run(r.world, 1200)).phase).toBe("crossing_hold");

    let crossing = w;
    for (let i = 0; i < 1200 && ac(crossing).node !== "C2_E"; i++) crossing = step(crossing);
    crossing = step(crossing);
    const late = interpret(crossing, "Skyhawk 123AB, hold short of runway 18", "N123AB");
    expect(late.message).toBe("Unable, we are already crossing runway one eight.");
    expect(late.world.aircraft).toEqual(crossing.aircraft);
    expect(ac(run(late.world, 6000)).phase).toBe("ready_for_departure");
  });

  it("is read back for the runway the route leads to, and refused for any other place", () => {
    const w = onItsWay();
    const r = interpret(w, "Skyhawk 123AB, hold short of runway 14", "N123AB");
    expect(r.world.radio[r.world.radio.length - 1].text).toContain("Hold short runway one four, Skyhawk");
    expect(ac(r.world).authorizedCrossings).toHaveLength(1);
    for (const no of ["hold short of runway 32", "hold short of runway 18 at Delta", "hold short of runway 14 at Alpha four", "hold short of Charlie"]) {
      const refused = interpret(w, `Skyhawk 123AB, ${no}`, "N123AB");
      expect(refused.ok, no).toBe(false);
      expect(refused.world.aircraft, no).toEqual(w.aircraft);
    }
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
