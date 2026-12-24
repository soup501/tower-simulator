// Display facts per aircraft, derived labels, and clearly marked sample traffic.
import type { World, Aircraft } from "../sim/world";
import { NODES, findEdge, spokenTaxiway, spokenRunway, uvToXY, type XY } from "../airport/kmfe";

export const FLIGHT_INFO: Record<string, { route: string; squawk: string; kind: string }> = {
  UAL1234: { route: "MFE → IAH", squawk: "4312", kind: "Departure" },
  AAL2448: { route: "DFW → MFE", squawk: "5243", kind: "Arrival" },
  N123AB: { route: "Flight school · VFR", squawk: "1200", kind: "Departure" },
  N218VT: { route: "VFR eastbound", squawk: "1200", kind: "Transit" },
};

// Not simulated: shown so the desk reads like the design. Always tagged SAMPLE in the UI.
export const SAMPLE_TRANSIT: { id: string; type: string; pos: XY; headingDeg: number; altFt: number } = {
  id: "N218VT", type: "PA28", pos: uvToXY(1500, 6800), headingDeg: 90, altFt: 2100,
};

const PHASE_TEXT: Record<Aircraft["phase"], string> = {
  parked: "Gate 3A · Push requested",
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
  removed: "Removed after collision",
};

export function statusText(a: Aircraft): string {
  if (a.phase === "final") return a.landingCleared ? "Cleared to land" : "Final · awaiting landing clearance";
  return PHASE_TEXT[a.phase];
}

export const isAirborne = (a: Aircraft) => a.phase === "airborne" || a.phase === "final" || a.phase === "go_around";

// Frequency on which a pilot call is still waiting for the controller, if any.
export function pendingOn(a: Aircraft): "ground" | "tower" | null {
  if (a.phase === "parked" || a.phase === "ready_to_taxi" || a.phase === "crossing_hold") return "ground";
  if (a.phase === "ready_for_departure" || (a.phase === "final" && !a.landingCleared)) return "tower";
  return null;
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
    default:
      return "";
  }
}

export function clockText(tick: number): string {
  const total = 14 * 3600 + 10 * 60 + Math.floor(tick / 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 3600) % 24)}:${p(Math.floor(total / 60) % 60)}`;
}
