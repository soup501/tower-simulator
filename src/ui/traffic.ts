// Display facts per aircraft, derived labels, and clearly marked sample traffic.
import type { World, Aircraft } from "../sim/world";
import { INACTIVE } from "../sim/safety";
import { awaitingTransit, insideClassD } from "../sim/transit";
import { NODES, GATE_LABELS, findEdge, spokenTaxiway, spokenRunway, uvToXY, type XY } from "../airport/kmfe";

export type FlightInfo = { route: string; squawk: string; kind: string };

const FIXED_INFO: Record<string, FlightInfo> = {
  UAL1234: { route: "MFE → IAH", squawk: "4312", kind: "Departure" },
  AAL2448: { route: "DFW → MFE", squawk: "5243", kind: "Arrival" },
  N123AB: { route: "Flight school · VFR", squawk: "1200", kind: "Departure" },
  N218VT: { route: "VFR eastbound", squawk: "1200", kind: "Transit" },
  AAL1522: { route: "DFW → MFE", squawk: "2215", kind: "Arrival" },
  UAL678: { route: "MFE → IAH", squawk: "3761", kind: "Departure" },
  AAL2928: { route: "MFE ↔ DFW", squawk: "2241", kind: "Airline" },
  AAL3764: { route: "MFE ↔ PHX", squawk: "2367", kind: "Airline" },
  AAL617: { route: "MFE ↔ DFW", squawk: "2274", kind: "Airline" },
  UAL391: { route: "MFE ↔ IAH", squawk: "3715", kind: "Airline" },
  UAL1840: { route: "MFE ↔ IAH", squawk: "3742", kind: "Airline" },
  N55QQ: { route: "Flight school · VFR", squawk: "1200", kind: "Training" },
  N44HV: { route: "Flight school · VFR", squawk: "1200", kind: "Training" },
  N81RT: { route: "Crossing · VFR", squawk: "1200", kind: "Transit" },
  N73MC: { route: "Visitor · VFR", squawk: "1200", kind: "Visitor" },
};

// Shown for an aircraft with no entry, so the strip list and radio panel never crash on an unknown id.
export const UNKNOWN_FLIGHT_INFO: FlightInfo = { route: "Route unknown", squawk: "----", kind: "Unknown" };

// Lookup by id that never fails: an unknown id gets UNKNOWN_FLIGHT_INFO.
export const FLIGHT_INFO: Record<string, FlightInfo> = new Proxy({} as Record<string, FlightInfo>, {
  get: (_t, key) => (typeof key === "string" && Object.prototype.hasOwnProperty.call(FIXED_INFO, key) ? FIXED_INFO[key] : UNKNOWN_FLIGHT_INFO),
});

// Not simulated: shown so the desk reads like the design. Always tagged SAMPLE in the UI.
export const SAMPLE_TRANSIT: { id: string; type: string; pos: XY; headingDeg: number; altFt: number } = {
  id: "N218VT", type: "PA28", pos: uvToXY(1500, 6800), headingDeg: 90, altFt: 2100,
};

const PHASE_TEXT: Record<Aircraft["phase"], string> = {
  parked: "Parked",
  pushing: "Push and start approved",
  ready_to_taxi: "Ready to taxi",
  taxiing: "Taxiing",
  crossing_hold: "Holding short · crossing",
  holding_short: "Holding short",
  ready_for_departure: "Ready for departure",
  lined_up: "Line up and wait",
  rolling: "Takeoff",
  airborne: "Airborne",
  final: "Final RWY 14",
  landing: "Landing roll",
  exiting: "Exiting runway",
  vacated: "Clear of runway",
  go_around: "Going around",
  rejecting: "Rejected takeoff",
  disabled: "Disabled · collision",
  removed: "Removed",
  inbound: "Inbound",
  transit: "Crossing",
  pattern: "In the traffic pattern",
  gone: "Left the area",
};

const LEG_TEXT: Record<NonNullable<Aircraft["pattern"]>["leg"], string> = {
  upwind: "upwind", crosswind: "crosswind", downwind: "downwind", base: "base", final_turn: "turning final",
};

// Heading as three digits and altitude with a thousands separator, for status lines.
const heading3 = (deg: number) => String(Math.round(deg) % 360).padStart(3, "0");
const feet = (ft: number) => `${Math.round(ft).toLocaleString("en-US")} ft`;

export function statusText(a: Aircraft): string {
  const established = a.phase === "inbound" || a.phase === "final" ? a.flight?.established === true : false;
  if (a.phase === "inbound") {
    if (established) return "ILS 14 · established";
    return `Inbound · heading ${heading3(a.headingDeg)} · ${feet(a.altFt)}`;
  }
  if (a.phase === "final") {
    if (a.landingCleared) return "Cleared to land";
    return established ? "ILS 14 · established" : "Final · awaiting landing clearance";
  }
  if (a.phase === "pattern" && a.pattern) {
    const side = a.pattern.side === "left" ? "Left" : "Right";
    const cleared = a.landingCleared && a.landingType === "touch_and_go" ? " · cleared touch-and-go" : "";
    return `${side} ${LEG_TEXT[a.pattern.leg]}${cleared}`;
  }
  if (a.phase === "transit" && a.transit) {
    const t = a.transit;
    if (t.done || t.leaving) return "Leaving the area";
    if (t.cleared) return insideClassD(a) ? "Crossing the Class D" : "Cleared to cross the Class D";
    return t.told ? "Told to remain outside the Class D" : "Requests to cross the Class D";
  }
  if (a.phase === "parked") {
    const gate = GATE_LABELS[a.node];
    return `${gate ? `Gate ${gate}` : "Ramp"} · ${a.pendingRequest ? "Push requested" : "Parked"}`;
  }
  return PHASE_TEXT[a.phase];
}

export const isAirborne = (a: Aircraft) =>
  a.phase === "airborne" || a.phase === "final" || a.phase === "go_around" || a.phase === "pattern" || a.phase === "inbound" || a.phase === "transit";

// Aircraft that have left the area, or were removed, stay in the world for the record but are not shown or worked.
export const isGone = (a: Aircraft) => INACTIVE.includes(a.phase);

// The aircraft still in the area, in the world's order.
export function activeAircraft(w: World): Record<string, Aircraft> {
  return Object.fromEntries(Object.entries(w.aircraft).filter(([, a]) => !isGone(a)));
}

// How many aircraft have left the area.
export function goneCount(w: World): number {
  return Object.values(w.aircraft).filter(isGone).length;
}

// The next aircraft after fromId (wrapping) that is still in the area; "" when none is left.
export function nextActiveAircraft(w: World, fromId: string): string {
  const ids = Object.keys(w.aircraft);
  const start = ids.indexOf(fromId);
  for (let i = 1; i <= ids.length; i++) {
    const id = ids[(start + i + ids.length) % ids.length];
    if (id !== fromId && !isGone(w.aircraft[id])) return id;
  }
  return "";
}

// Position on which a pilot call is still waiting for the controller, if any.
// A parked aircraft is calling only when it has asked for pushback.
export function pendingOn(a: Aircraft): "ground" | "tower" | null {
  if ((a.phase === "parked" && a.pendingRequest) || a.phase === "ready_to_taxi" || a.phase === "crossing_hold") return "ground";
  if (a.phase === "ready_for_departure" || (a.phase === "final" && !a.landingCleared) || awaitingTransit(a)) return "tower";
  return null;
}

// Aircraft with a call waiting, longest wait first. A call waits since the aircraft last spoke.
export function waitingCalls(w: World): { id: string; on: "ground" | "tower" }[] {
  const lastSpoke = (id: string) => w.radio.reduce((t, r) => (r.aircraftId === id ? Math.max(t, r.tick) : t), -1);
  return Object.values(activeAircraft(w))
    .map((a) => ({ id: a.id, on: pendingOn(a), since: lastSpoke(a.id) }))
    .filter((c): c is { id: string; on: "ground" | "tower"; since: number } => c.on !== null)
    .sort((x, y) => x.since - y.since)
    .map(({ id, on }) => ({ id, on }));
}

// Sample voice transcript: a valid next instruction for the selected aircraft.
export function sampleInstruction(w: World, id: string): string {
  const a = w.aircraft[id];
  if (!a) return "";
  const who = a.spoken;
  switch (a.phase) {
    case "parked":
      return `${who}, push and start approved, expect runway one four.`;
    case "ready_to_taxi":
      return `${who}, taxi to runway 14 via ${a.type === "C172" ? "Charlie two, Charlie, Alpha" : "Alpha"}, hold short runway 14.`;
    case "crossing_hold": {
      const e = a.path.length ? findEdge(a.node, a.path[0]) : undefined;
      return e && NODES[e.a] ? `${who}, cross runway ${spokenRunway("18")} at ${spokenTaxiway(e.name)}.` : "";
    }
    case "ready_for_departure":
      return `${who}, runway 14, cleared for takeoff.`;
    case "lined_up":
      return `${who}, runway 14, cleared for takeoff.`;
    case "final":
      return a.landingCleared ? "" : `${who}, runway 14, cleared to land.`;
    case "transit":
      return awaitingTransit(a) ? `${who}, transition approved, maintain 2000.` : "";
    case "inbound":
      // Vector onto the localizer and clear the approach (plan 9.5), or slow down once cleared.
      return a.approachCleared
        ? `${who}, reduce speed to 170.`
        : `${who}, turn left heading 165, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170.`;
    case "pattern":
      // Plan 8.5 phrases for the circuit: a cleared circuit is told to continue; otherwise clear a touch-and-go.
      return a.landingCleared
        ? `${who}, runway 14, continue.`
        : `${who}, runway 14, cleared touch and go.`;
    default:
      return "";
  }
}

export function clockText(tick: number): string {
  const total = 14 * 3600 + 10 * 60 + Math.floor(tick / 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 3600) % 24)}:${p(Math.floor(total / 60) % 60)}`;
}
