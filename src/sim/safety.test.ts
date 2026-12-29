import { describe, it, expect } from "vitest";
import { createWorld, step, THRESHOLD_U, type Aircraft, type Phase, type World } from "./world";
import { checkRunwayEvents, checkSeparation } from "./safety";
import { NM } from "./flight";
import { uvToXY, xyToUV, type XY } from "../airport/kmfe";

// An airline jet at a position, flying at 210 kt on the runway heading.
function jet(id: string, pos: XY, altFt: number, phase: Phase = "inbound"): Aircraft {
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

const onRunwayAxis = (u: number, v: number): XY => uvToXY(u, v);
const losses = (w: World) => w.incidents.filter((i) => i.kind === "loss_of_separation");

describe("loss of separation", () => {
  // Two arrivals 2 NM apart across the approach course, at the same altitude, flying in parallel.
  function pairTwoMilesApart(): World {
    const u = THRESHOLD_U - 20 * NM;
    return {
      ...createWorld("arrival"),
      aircraft: {
        AAL1: jet("AAL1", onRunwayAxis(u, 0), 4000),
        AAL2: jet("AAL2", onRunwayAxis(u, 2 * NM), 4000),
      },
    };
  }

  it("two arrivals 2 NM apart at the same altitude give exactly one incident, not one per tick", () => {
    let w = pairTwoMilesApart();
    for (let i = 0; i < 200; i++) w = step(w);
    expect(losses(w)).toHaveLength(1);
    expect(losses(w)[0].aircraftIds.sort()).toEqual(["AAL1", "AAL2"]);
    expect(w.activePairs).toEqual(["AAL1|AAL2"]);
  });

  it("a pair clears only after 3.2 NM or 1,100 ft is regained, then records again on the next loss", () => {
    const u = THRESHOLD_U - 20 * NM;
    let w = step(pairTwoMilesApart());
    expect(losses(w)).toHaveLength(1);

    // still inside 3 NM: no new record
    w = step(w);
    expect(losses(w)).toHaveLength(1);

    // 3.5 NM apart: regained, the pair clears
    w = { ...w, aircraft: { ...w.aircraft, AAL2: { ...w.aircraft.AAL2, ...placed(onRunwayAxis(u, 3.5 * NM)) } } };
    w = step(w);
    expect(w.activePairs).toEqual([]);
    expect(losses(w)).toHaveLength(1);

    // back to 2 NM: a new loss is recorded
    w = { ...w, aircraft: { ...w.aircraft, AAL2: { ...w.aircraft.AAL2, ...placed(onRunwayAxis(u, 2 * NM)) } } };
    w = step(w);
    expect(losses(w)).toHaveLength(2);
  });

  it("a Skyhawk on downwind beside a jet on final gives no incident", () => {
    const ga = createWorld("ga").aircraft.N123AB;
    const sky: Aircraft = {
      ...ga,
      phase: "pattern",
      type: "C172",
      altFt: 1100,
      ...placed(onRunwayAxis(THRESHOLD_U - 2 * NM, 1 * NM)),
      pattern: { side: "left", leg: "downwind", remaining: 0, reported: [] },
    };
    const liner = jet("AAL2448", onRunwayAxis(THRESHOLD_U - 2 * NM, 0), 1100, "final");
    let w: World = { ...createWorld("arrival"), aircraft: { N123AB: sky, AAL2448: liner } };
    expect(checkSeparation(w).incidents.filter((i) => i.kind === "loss_of_separation")).toEqual([]);
    for (let i = 0; i < 50; i++) w = step(w);
    expect(w.incidents.filter((i) => i.kind === "loss_of_separation")).toEqual([]);
  });

  it("departures are not held to the 3 NM rule", () => {
    const u = THRESHOLD_U - 20 * NM;
    const a = jet("AAL1", onRunwayAxis(u, 0), 4000, "airborne");
    const b = jet("AAL2", onRunwayAxis(u, 1 * NM), 4000, "airborne");
    expect(checkSeparation({ ...createWorld("arrival"), aircraft: { AAL1: a, AAL2: b } }).incidents).toEqual([]);
  });
});

describe("mid-air", () => {
  it("two flying aircraft within 150 m and 200 ft are both removed, with one incident", () => {
    const u = THRESHOLD_U - 20 * NM;
    const a = jet("AAL1", onRunwayAxis(u, 0), 4000, "airborne");
    const b = jet("AAL2", onRunwayAxis(u, 100), 4100, "airborne");
    const out = checkSeparation({ ...createWorld("arrival"), aircraft: { AAL1: a, AAL2: b } });
    expect(out.aircraft.AAL1.phase).toBe("removed");
    expect(out.aircraft.AAL2.phase).toBe("removed");
    expect(out.incidents.map((i) => i.kind)).toEqual(["mid_air"]);
  });

  it("aircraft 200 ft apart vertically are not a mid-air", () => {
    const u = THRESHOLD_U - 20 * NM;
    const a = jet("AAL1", onRunwayAxis(u, 0), 4000, "airborne");
    const b = jet("AAL2", onRunwayAxis(u, 100), 4200, "airborne");
    const out = checkSeparation({ ...createWorld("arrival"), aircraft: { AAL1: a, AAL2: b } });
    expect(out.incidents).toEqual([]);
  });
});

describe("runway events guard", () => {
  it("an aircraft with no before entry does not throw", () => {
    const w = createWorld("arrival");
    const landing: Aircraft = { ...w.aircraft.AAL2448, id: "NEW", callsign: "NEW", phase: "landing" };
    const after: World = { ...w, aircraft: { ...w.aircraft, NEW: landing } };
    expect(() => checkRunwayEvents({ ...w, aircraft: {} }, after)).not.toThrow();
  });
});

// Position fields for an aircraft placed at a point.
function placed(p: XY): Pick<Aircraft, "pos" | "u" | "v"> {
  const { u, v } = xyToUV(p);
  return { pos: p, u, v };
}
