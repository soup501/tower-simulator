import { describe, it, expect } from "vitest";
import { createWorld, step, type Aircraft, type World } from "./world";
import { AIRLINE_FLIGHTS, GA_FLIGHTS, TRANSIT, VISITOR } from "./flights";
import { runRobotShift } from "./robot";
import { interpret } from "../radio/interpret";
import { spokenCallsign } from "../radio/callsigns";
import { normalize } from "../radio/rules";
import { NODES, findRoute } from "../airport/kmfe";

const inactiveThen = (w: World, id: string): World => ({ ...w, aircraft: { ...w.aircraft, [id]: { ...w.aircraft[id], phase: "gone" } } });

describe("shift flights and the radio", () => {
  it.each([...AIRLINE_FLIGHTS, ...GA_FLIGHTS, TRANSIT, VISITOR])("$callsign is recognised by callsign and by its spoken form", (f) => {
    expect(spokenCallsign(f.callsign)).toBe(f.spoken);
    expect(normalize(`${f.spoken}, go around`).callsign).toBe(f.callsign);
  });

  it("a returning flight is the one the radio reaches, not its departed record", () => {
    let w = inactiveThen(createWorld("rush", 1), "AAL1522");
    for (let i = 0; i < 6000 && w.aircraft.AAL1522?.phase !== "inbound" && w.aircraft.AAL1522?.phase !== "parked"; i++) w = step(w);
    expect(["inbound", "parked"]).toContain(w.aircraft.AAL1522.phase);
    expect(Object.keys(w.aircraft).filter((id) => id.startsWith("AAL1522"))).toEqual(["AAL1522"]);
  });

  it("visitors fly in, land and leave the ramp", () => {
    const r = runRobotShift({ scenario: "training", seed: 1, minutes: 120 });
    expect(r.spawnedIds.filter((id) => id === VISITOR.callsign).length).toBeGreaterThanOrEqual(2); // came back, so it left
  });
});

describe("#delete", () => {
  const w = createWorld("quiet", 1);
  it("removes the named aircraft, in any case, with a trailing full stop", () => {
    for (const text of ["#delete AAL1522", "#DELETE aal1522.", "  #delete aal 1522"]) expect(interpret(w, text).world.aircraft.AAL1522.phase).toBe("removed");
  });
  it("alone removes the selected aircraft, and asks when none is selected", () => {
    expect(interpret(w, "#delete", "AAL1522").world.aircraft.AAL1522.phase).toBe("removed");
    expect(interpret(w, "#delete").message).toMatch(/^Which aircraft/);
  });
  it("refuses an unknown or already removed aircraft and changes nothing", () => {
    const gone = interpret(w, "#delete AAL1522").world;
    for (const [x, id] of [[w, "N999ZZ"], [gone, "AAL1522"]] as const) {
      const res = interpret(x, `#delete ${id}`);
      expect(res.ok).toBe(false);
      expect(res.world.aircraft).toEqual(x.aircraft);
    }
  });
});

describe("cleared for the ILS on a heading that never meets the localizer", () => {
  it("the pilot turns to intercept, and lands on the localizer without vectors", () => {
    let w = createWorld("quiet", 1);
    const jet: Aircraft = {
      ...w.aircraft.AAL1522, phase: "inbound", frequency: "approach", pendingRequest: false, node: "",
      pos: { x: -7 * 1852, y: 16 * 1852 }, headingDeg: 20, speedMs: 92, altFt: 4000, flight: { calls: [] },
    };
    w = { ...w, aircraft: { AAL1522: jet }, shift: undefined, nextSpawnTick: undefined };
    w = interpret(w, "descend and maintain 2000 until established on the localizer, cleared ILS runway 14", "AAL1522").world;
    for (let i = 0; i < 8000 && w.aircraft.AAL1522.phase === "inbound"; i++) w = step(w);
    expect(w.aircraft.AAL1522.phase).toBe("final");
    expect(w.radio.some((r) => /unable to intercept/.test(r.text))).toBe(false);
  });
});

describe("the taxi network", () => {
  it("every gate reaches runway 14 without passing through another gate", () => {
    for (let g = 1; g <= 6; g++) {
      const route = findRoute(`G${g}`, "HOLD14", ["A"]);
      expect(route).not.toBeNull();
      expect(route!.slice(1).filter((n) => NODES[n].kind === "gate")).toEqual([]);
    }
  });
});
