import { describe, it, expect, beforeAll } from "vitest";
import { createWorld, step, THRESHOLD_U, type Aircraft, type Phase, type World } from "./world";
import {
  ENTRY_POINTS,
  GATE_COUNT,
  GONE_PARKED_TICKS,
  MAX_ACTIVE,
  MAX_INBOUND,
  clearOfTraffic,
  entryXY,
  expireParked,
  gateOccupied,
  gateRefusal,
  spawnTraffic,
} from "./spawn";
import { INACTIVE } from "./safety";
import { NM } from "./flight";
import { NODES, uvToXY, xyToUV, type XY } from "../airport/kmfe";

const THIRTY_MIN = 18000; // ticks of 100 ms
const SPAWNED = ["AAL1522", "UAL678"];

function run(w: World, ticks: number, onTick?: (before: World, after: World) => void): World {
  let x = w;
  for (let i = 0; i < ticks; i++) {
    const before = x;
    x = step(x);
    onTick?.(before, x);
  }
  return x;
}

// An airline arrival at a chosen position, flying at 210 kt on the runway heading.
function jet(id: string, pos: XY, altFt = 4000, phase: Phase = "inbound"): Aircraft {
  const { u, v } = xyToUV(pos);
  return {
    ...createWorld("arrival").aircraft.AAL2448,
    id,
    callsign: id,
    spoken: id,
    phase,
    pos,
    u,
    v,
    altFt,
    speedMs: 210 * 0.514444,
    approachCleared: false,
    flight: { calls: [] },
  };
}

// Every spawn in a 30 minute run: the world before and after the tick it appeared in.
interface SpawnEvent { ac: Aircraft; after: World }
function spawnEvents(seed: number): { events: SpawnEvent[]; end: World; maxInbound: number; maxActive: number } {
  const events: SpawnEvent[] = [];
  let maxInbound = 0;
  let maxActive = 0;
  const end = run(createWorld("arrival", seed), THIRTY_MIN, (before, after) => {
    for (const id of Object.keys(after.aircraft)) {
      // a returning callsign replaces the record of its earlier flight
      if (!before.aircraft[id] || (INACTIVE.includes(before.aircraft[id].phase) && !INACTIVE.includes(after.aircraft[id].phase))) events.push({ ac: after.aircraft[id], after });
    }
    const all = Object.values(after.aircraft);
    maxInbound = Math.max(maxInbound, all.filter((a) => a.phase === "inbound").length);
    maxActive = Math.max(maxActive, all.filter((a) => !INACTIVE.includes(a.phase)).length);
  });
  return { events, end, maxInbound, maxActive };
}

describe("seeded spawning", () => {
  it("the same seed gives the same 30 minutes", () => {
    const a = run(createWorld("arrival", 42), THIRTY_MIN);
    const b = run(createWorld("arrival", 42), THIRTY_MIN);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.radio.filter((r) => r.text.includes("inbound from the")).length).toBeGreaterThanOrEqual(3);
  }, 60000);

  it("without a seed nothing is spawned", () => {
    const w = run(createWorld("arrival"), THIRTY_MIN);
    expect(Object.keys(w.aircraft)).toEqual(["AAL2448"]);
    expect(w.nextSpawnTick).toBeUndefined();
  }, 60000);
});

describe("spawn caps and spacing over a 30 minute run", () => {
  let runA: ReturnType<typeof spawnEvents>;
  beforeAll(() => {
    runA = spawnEvents(7);
  }, 60000);

  it("spawns arrivals with the airline templates", () => {
    expect(runA.events.length).toBeGreaterThanOrEqual(3);
    for (const e of runA.events) expect(SPAWNED).toContain(e.ac.callsign);
  });

  it("never has more than 3 inbound or 8 active aircraft", () => {
    expect(runA.maxInbound).toBeLessThanOrEqual(MAX_INBOUND);
    expect(runA.maxActive).toBeLessThanOrEqual(MAX_ACTIVE);
  });

  it("enters only from the north, northeast or west, at the entry point", () => {
    expect(Object.keys(ENTRY_POINTS).sort()).toEqual(["north", "northeast", "west"]);
    for (const name of Object.keys(ENTRY_POINTS) as (keyof typeof ENTRY_POINTS)[]) {
      expect(entryXY(name).y).toBeGreaterThan(0);
    }
    for (const e of runA.events) {
      const atEntry = Object.values(ENTRY_POINTS).some((p) => {
        const q = uvToXY(p.u, p.v);
        return Math.hypot(e.ac.pos.x - q.x, e.ac.pos.y - q.y) < 1;
      });
      expect(atEntry).toBe(true);
      expect(e.ac.phase).toBe("inbound");
    }
  });

  it("every spawn is 5 NM or 1,000 ft from every other flying aircraft", () => {
    for (const e of runA.events) {
      const others = Object.values(e.after.aircraft).filter((a) => a.id !== e.ac.id);
      expect(clearOfTraffic(e.ac.pos, e.ac.altFt, others)).toBe(true);
    }
  });
});

describe("spawn rules", () => {
  const far = (i: number): XY => uvToXY(THRESHOLD_U - 30 * NM, 0 + i * 15 * NM);

  it("spacing: 5 NM or 1,000 ft apart is clear, closer is not, and ground traffic does not count", () => {
    const origin = { x: 0, y: 0 };
    expect(clearOfTraffic(origin, 4000, [jet("A", { x: 4 * NM, y: 0 }, 4000)])).toBe(false);
    expect(clearOfTraffic(origin, 4000, [jet("A", { x: 6 * NM, y: 0 }, 4000)])).toBe(true);
    expect(clearOfTraffic(origin, 5000, [jet("A", { x: 4 * NM, y: 0 }, 4000)])).toBe(true);
    expect(clearOfTraffic(origin, 4000, [jet("A", { x: 1 * NM, y: 0 }, 4000, "parked")])).toBe(true);
  });

  it("waits 30 seconds when all three entry points are blocked", () => {
    const blockers = (Object.keys(ENTRY_POINTS) as (keyof typeof ENTRY_POINTS)[]).map((n, i) =>
      jet(`B${i}`, entryXY(n), 4000, "airborne"),
    );
    const w: World = { ...createWorld("arrival", 3), tick: 100, nextSpawnTick: 100, aircraft: Object.fromEntries(blockers.map((a) => [a.id, a])) };
    const next = spawnTraffic(w);
    expect(Object.keys(next.aircraft).sort()).toEqual(["B0", "B1", "B2"]);
    expect(next.nextSpawnTick).toBe(100 + 300);
  });

  it("does not spawn with 3 inbound aircraft already", () => {
    const list = [0, 1, 2].map((i) => jet(`I${i}`, far(i), 4000, "inbound"));
    const w: World = { ...createWorld("arrival", 3), tick: 0, nextSpawnTick: 0, aircraft: Object.fromEntries(list.map((a) => [a.id, a])) };
    expect(Object.keys(spawnTraffic(w).aircraft)).toHaveLength(3);
  });

  it("does not spawn with 8 active aircraft already", () => {
    const list = Array.from({ length: MAX_ACTIVE }, (_, i) => jet(`X${i}`, far(i), 9000, "airborne"));
    const w: World = { ...createWorld("arrival", 3), tick: 0, nextSpawnTick: 0, aircraft: Object.fromEntries(list.map((a) => [a.id, a])) };
    expect(Object.keys(spawnTraffic(w).aircraft)).toHaveLength(MAX_ACTIVE);
  });

  it("keeps trying when all six gates are taken, and spawns again once a gate frees (plan problem 2)", () => {
    const template = createWorld("departure").aircraft.UAL1234;
    const parked = Array.from({ length: GATE_COUNT }, (_, i) => ({ ...template, id: `P${i}`, callsign: `P${i}`, node: `G${i + 1}`, phase: "parked" as const }));
    const w: World = { ...createWorld("arrival", 3), tick: 0, nextSpawnTick: 0, aircraft: Object.fromEntries(parked.map((a) => [a.id, a])) };
    const next = spawnTraffic(w);
    expect(next.nextSpawnTick).toBeGreaterThan(0);
    expect(Object.keys(next.aircraft)).toHaveLength(GATE_COUNT);
    const freed = { ...next, tick: next.nextSpawnTick!, aircraft: { ...next.aircraft, P0: { ...next.aircraft.P0, phase: "gone" as const } } };
    expect(Object.keys(spawnTraffic(freed).aircraft).length).toBeGreaterThanOrEqual(GATE_COUNT);
  });
});

describe("gates", () => {
  it("refuses a taxi to an occupied gate, in words", () => {
    const w = createWorld("departure");
    expect(gateOccupied(w, 3)).toBe(true);
    expect(gateRefusal(w, 3)).toBe("Unable, gate three is occupied.");
    expect(gateRefusal(w, 2)).toBeNull();
    expect(gateRefusal(w, 9)).toBeNull();
  });

  it("a taxiing aircraft takes the gate at the end of its route", () => {
    const template = createWorld("departure").aircraft.UAL1234;
    const w: World = {
      ...createWorld("arrival"),
      aircraft: { T: { ...template, id: "T", callsign: "T", phase: "taxiing", node: "APN_W", path: ["G5"] } },
    };
    expect(gateOccupied(w, 5)).toBe(true);
    expect(gateOccupied(w, 1)).toBe(false);
  });

  it("an aircraft parked two minutes after taxiing in becomes gone and frees the gate", () => {
    const template = createWorld("departure").aircraft.UAL1234;
    const taxiing: Aircraft = { ...template, id: "UAL9", callsign: "UAL9", phase: "taxiing", node: "G5", path: [], pos: NODES.G5.pos, altFt: 107 };
    let w: World = { ...createWorld("arrival"), aircraft: { UAL9: taxiing } };
    w = step(w);
    expect(w.aircraft.UAL9.phase).toBe("parked");
    expect(gateOccupied(w, 5)).toBe(true);
    w = run(w, GONE_PARKED_TICKS - 2);
    expect(w.aircraft.UAL9.phase).toBe("parked");
    w = run(w, 2);
    expect(w.aircraft.UAL9.phase).toBe("gone");
    expect(gateOccupied(w, 5)).toBe(false);
    expect(gateRefusal(w, 5)).toBeNull();
  });

  it("expireParked leaves aircraft that never arrived at a gate alone", () => {
    const w: World = { ...createWorld("departure"), tick: 10 * GONE_PARKED_TICKS };
    expect(expireParked(w)).toBe(w);
  });
});
