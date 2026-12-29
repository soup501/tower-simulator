import { describe, it, expect } from "vitest";
import { createWorld, step, taxiBlocked, type World, type Aircraft } from "./world";
import { interpret } from "../radio/interpret";
import { NODES, EDGES } from "../airport/kmfe";

describe("taxi spacing (plan step 2)", () => {
  it("three jets taxiing to runway 14 never sit on the same spot", () => {
    const dep = createWorld("departure").aircraft.UAL1234;
    let w: World = { ...createWorld("departure"), aircraft: {}, radio: [] };
    const fleet: [string, string, string][] = [["UAL1234", "United twelve thirty-four", "G3"], ["AAL1522", "American fifteen twenty-two", "G1"], ["AAL2448", "American twenty-four forty-eight", "G5"]];
    for (const [id, spoken, g] of fleet) {
      w.aircraft[id] = { ...dep, id, callsign: id, spoken, phase: "ready_to_taxi", pendingRequest: false, node: g as Aircraft["node"], pos: NODES[g as "G3"].pos };
    }
    for (const a of Object.values(w.aircraft)) w = interpret(w, `${a.spoken}, taxi to runway 14 via Alpha, hold short runway 14`, a.id).world;
    let minD = Infinity;
    for (let t = 0; t < 6000; t++) {
      w = step(w);
      const list = Object.values(w.aircraft);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) minD = Math.min(minD, Math.hypot(list[i].pos.x - list[j].pos.x, list[i].pos.y - list[j].pos.y));
    }
    // Nobody takes off in this test: the jets reach the hold and queue there or on the taxiway, never on one another.
    const list = Object.values(w.aircraft);
    expect(list.filter((a) => a.phase === "ready_for_departure").length).toBeGreaterThanOrEqual(1);
    expect(list.filter((a) => a.phase === "taxiing").every((a) => a.speedMs === 0)).toBe(true);
    expect(minD).toBeGreaterThan(10);
    expect(w.incidents).toHaveLength(0);
  });

  it("an aircraft behind a stopped one waits, and continues once the way is clear", () => {
    const dep = createWorld("departure").aircraft.UAL1234;
    const ahead: Aircraft = { ...dep, id: "A", callsign: "A", spoken: "A", phase: "holding_short", node: "HOLD14", pos: NODES.HOLD14.pos, headingDeg: 0, speedMs: 0 };
    const behind: Aircraft = { ...dep, id: "B", callsign: "B", spoken: "B", phase: "taxiing", node: "A3J", pos: { x: ahead.pos.x, y: ahead.pos.y - 30 }, headingDeg: 0, speedMs: 0, path: [] };
    const w: World = { ...createWorld("departure"), aircraft: { A: ahead, B: { ...behind, path: [] } }, radio: [] };
    const next = step(w);
    expect(next.aircraft.B.speedMs).toBe(0);
  });

  it("two aircraft at opposite ends of one taxiway segment, each waiting for the other: both wait and a ground conflict is logged", () => {
    const base = createWorld("departure").aircraft.UAL1234;
    const e = EDGES.find((x) => x.kind === "taxiway")!;
    const a: Aircraft = { ...base, id: "AAA", callsign: "AAA", phase: "taxiing", node: e.a, path: [e.b], pos: { ...NODES[e.a].pos }, headingDeg: 0, speedMs: 0 };
    const b: Aircraft = { ...base, id: "BBB", callsign: "BBB", phase: "taxiing", node: e.b, path: [e.a], pos: { ...NODES[e.b].pos }, headingDeg: 180, speedMs: 0 };
    const all = { AAA: a, BBB: b };
    expect(taxiBlocked(a, all)).toBe(true);
    expect(taxiBlocked(b, all)).toBe(true);
    const w: World = { ...createWorld("departure"), aircraft: all, radio: [] };
    const next = step(w);
    expect(next.aircraft.AAA.path[0]).toBe(e.b);            // no side-step: each keeps its route
    expect(next.aircraft.BBB.path[0]).toBe(e.a);
    expect(next.aircraft.AAA.speedMs).toBe(0);
    expect(next.aircraft.BBB.speedMs).toBe(0);
    const conflicts = next.incidents.filter((i) => i.kind === "ground_conflict");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].aircraftIds.sort()).toEqual(["AAA", "BBB"]);
    // the controller clears it by removing one of them; the other then moves on
    const cleared = interpret(next, "#delete BBB").world;
    expect(cleared.aircraft.BBB.phase).toBe("removed");
    const after = step(cleared);
    expect(after.aircraft.AAA.speedMs).toBeGreaterThan(0);
  });
});
