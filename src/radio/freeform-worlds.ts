// Test support: one small world for each aircraft state named in freeform-phrases.txt, so a loosely worded command
// can be tried in the state where its accepted form works. Used only by the tests.
import { createWorld, step, THRESHOLD_U, RUNWAY_HEADING, type Aircraft, type World } from "../sim/world";
import { HOLD_FOR_RUNWAY, uvToXY } from "../airport/kmfe";
import { TRANSIT } from "../sim/flights";
import { TRANSIT_ALT_FT, transitEntry } from "../sim/transit";
import { KT } from "../sim/flight";
import { interpret } from "./interpret";

export interface Scene {
  w: World;
  id: string;        // the selected aircraft
  callsign: string;  // how the tests address it
}

const until = (w: World, pred: (w: World) => boolean): World => {
  let x = w;
  for (let i = 0; i < 12000 && !pred(x); i++) x = step(x);
  if (!pred(x)) throw new Error("the test world never reached the wanted state");
  return x;
};
const patch = (w: World, id: string, p: Partial<Aircraft>): World => ({ ...w, aircraft: { ...w.aircraft, [id]: { ...w.aircraft[id], ...p } } });
const say = (w: World, text: string, id: string): World => {
  const r = interpret(w, text, id);
  if (!r.ok) throw new Error(`test world: "${text}" was refused: ${r.message}`);
  return r.world;
};
const at = (u: number, v: number) => ({ pos: uvToXY(u, v), u, v });

// American 1522 at gate three, asking for push and start.
function atGate(): World {
  const w = createWorld("departure");
  const { UAL1234, ...others } = w.aircraft;
  return { ...w, aircraft: { ...others, AAL1522: { ...UAL1234, id: "AAL1522", callsign: "AAL1522", spoken: "American fifteen twenty-two" } }, radio: [] };
}
const jet = (w: World): Scene => ({ w, id: "AAL1522", callsign: "American 1522" });
const light = (w: World): Scene => ({ w, id: "N123AB", callsign: "Skyhawk 123AB" });
const arrival = (w: World): Scene => ({ w, id: "AAL2448", callsign: "American 2448" });

const pushed = (): World => until(say(atGate(), "pushback approved, expect runway 14", "AAL1522"), (x) => x.aircraft.AAL1522.phase === "ready_to_taxi");
const taxiing = (): World => say(pushed(), "taxi to runway 14 via A", "AAL1522");
const atHold = (): World => until(taxiing(), (x) => x.aircraft.AAL1522.phase === "ready_for_departure");
const linedUp = (): World => until(say(atHold(), "line up and wait runway 14", "AAL1522"), (x) => !x.aircraft.AAL1522.path.length && x.aircraft.AAL1522.speedMs === 0);
const rolling = (): World => step(say(linedUp(), "cleared for takeoff runway 14", "AAL1522"));
const crossing = (): World =>
  until(say(createWorld("ga"), "taxi to runway 14 via C2, C, A", "N123AB"), (x) => x.aircraft.N123AB.phase === "crossing_hold");
const inbound = (): World => {
  const w = createWorld("shift");
  return patch({ ...w, aircraft: { AAL2448: w.aircraft.AAL2448 } }, "AAL2448", {
    phase: "inbound", frequency: "approach", altFt: 4000, ...at(THRESHOLD_U - 24000, 3000), headingDeg: 90, speedMs: 200 * KT, approachCleared: false, flight: { calls: [] },
  });
};
const circuit = (leg: "downwind" | "base", u: number, v: number): World =>
  patch(createWorld("ga"), "N123AB", { phase: "pattern", frequency: "tower", altFt: 1100, ...at(u, v), pattern: { side: "left", leg, remaining: 0, reported: [] } });

const BUILD: Record<string, () => Scene> = {
  parked: () => jet(atGate()),
  pushing: () => jet(say(atGate(), "pushback approved", "AAL1522")),
  ready_to_taxi: () => jet(pushed()),
  taxiing: () => jet(taxiing()),
  held: () => jet(patch(taxiing(), "AAL1522", { held: true })),
  ready: () => jet(atHold()),
  lined_up: () => jet(linedUp()),
  rolling: () => jet(rolling()),
  airborne: () => jet(until(rolling(), (x) => x.aircraft.AAL1522.phase === "airborne" && x.aircraft.AAL1522.altFt > 1600)),
  ga_ready_to_taxi: () => light(createWorld("ga")),
  ga_taxiing: () => light(say(createWorld("ga"), "taxi to runway 14 via C2, C, A, cross runway 18 at C2", "N123AB")),
  crossing_hold: () => light(crossing()),
  ga_ready: () => light(patch(createWorld("ga"), "N123AB", { phase: "ready_for_departure", frequency: "tower", node: HOLD_FOR_RUNWAY["14"] })),
  ga_airborne: () => light(patch(createWorld("ga"), "N123AB", { phase: "airborne", frequency: "tower", altFt: 2000, ...at(THRESHOLD_U - 10000, 6000), headingDeg: 180, speedMs: 100 * KT })),
  ga_vacated: () => light(patch(createWorld("ga"), "N123AB", { phase: "vacated", frequency: "ground", node: "A3J", path: [] })),
  pattern: () => light(circuit("downwind", THRESHOLD_U - 200, 1500)),
  pattern_base: () => light(circuit("base", THRESHOLD_U - 1500, 900)),
  inbound: () => arrival(inbound()),
  inbound_cleared: () => arrival(patch(inbound(), "AAL2448", { approachCleared: true, flight: { calls: [], localizer: "armed" } })),
  final: () => arrival(patch(createWorld("arrival"), "AAL2448", { headingDeg: RUNWAY_HEADING })),
  final_cleared: () => arrival(patch(createWorld("arrival"), "AAL2448", { landingCleared: true })),
  vacated: () => arrival(patch(createWorld("arrival"), "AAL2448", { phase: "vacated", frequency: "ground", node: "A3J", path: [], speedMs: 0 })),
  transit: () => {
    const base = createWorld("departure");
    const ac: Aircraft = {
      ...Object.values(base.aircraft)[0], id: TRANSIT.callsign, callsign: TRANSIT.callsign, spoken: TRANSIT.spoken, type: TRANSIT.type,
      node: "", path: [], pendingRequest: false, phase: "transit", frequency: "tower", ...transitEntry("east"), u: 0, v: 0,
      altFt: TRANSIT_ALT_FT, speedMs: 46, transit: { to: "east" },
    };
    return { w: { ...base, aircraft: { [TRANSIT.callsign]: ac } }, id: TRANSIT.callsign, callsign: TRANSIT.callsign };
  },
};

const built = new Map<string, Scene>();
export const STATES = Object.keys(BUILD);
// The world for a state. Worlds are never changed in place, so each is built once.
export function scene(state: string): Scene {
  const have = built.get(state);
  if (have) return have;
  const make = BUILD[state];
  if (!make) throw new Error(`no test world for state "${state}"`);
  const made = make();
  built.set(state, made);
  return made;
}
