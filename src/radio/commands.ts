// Typed radio input. The player is the controller. Pilots make requests and read back;
// only the engine changes aircraft state, and only when the instruction is valid for that state.
import type { World, Aircraft } from "../sim/world";
import { logRadio, goAround, EXIT_U } from "../sim/world";
import { findEdge, edgeKey, NODES, HOLD_FOR_RUNWAY, findRoute, spokenTaxiway, spokenRunway, RWY14_ENTRY, type NodeId } from "../airport/kmfe";
import { gateRefusal } from "../sim/spawn";
import type { Position } from "./position";
import { normalize } from "./rules";
import { applyAir } from "./air";

export interface CommandResult {
  world: World;
  message: string;
  ok: boolean;
}

const PHONETIC: Record<string, string> = { alpha: "A", bravo: "B", charlie: "C", delta: "D", echo: "E" };
const NUMBERS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4" };

// "charlie two" -> "c2", "alpha three" -> "a3"
function joinTaxiwayNames(text: string): string {
  return text.replace(/\b(alpha|charlie) (one|two|three|four)\b/g, (_, l: string, d: string) => `${PHONETIC[l].toLowerCase()}${NUMBERS[d]}`);
}

type Channel = Position;

// Who the instruction is for: an explicit callsign wins, then the selected aircraft, whatever it is doing.
// Never guess between two.
function pickAircraft(w: World, channel: Channel, raw: string, selectedId?: string): Aircraft | undefined {
  // A callsign said in the transmission wins. An unknown callsign resolves to nobody, never to the selected aircraft.
  const { callsign } = normalize(raw);
  if (callsign) return w.aircraft[callsign];
  // A bare type name ("Skyhawk, line up and wait") is the registration's only spoken form in some transmissions.
  const bare = raw.trim().toLowerCase().match(/^(skyhawk|cessna)\b/);
  if (bare) return w.aircraft.N123AB;
  if (selectedId && w.aircraft[selectedId]) return w.aircraft[selectedId];
  // Without a selection, the only aircraft on this position's frequency.
  const onFreq = Object.values(w.aircraft).filter((a) => a.frequency === channel);
  return onFreq.length === 1 ? onFreq[0] : undefined;
}

// Taxiway names the controller listed after "via", phonetics mapped to letters. Returns null if none.
function parseVia(text: string): string[] | null {
  const m = joinTaxiwayNames(text).match(/\bvia (.+?)(?:,? hold short|,? (?:and )?cross|$)/);
  if (!m) return null;
  const tokens = m[1]
    .split(/,| and |\s+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== "taxiway")
    .map((t) => PHONETIC[t] ?? t.toUpperCase());
  return tokens.length ? tokens : null;
}

// Where a route meets this runway[ at this taxiway]: the crossings there, as the keys used in authorizedCrossings. The hold
// at the runway the route leads to counts as well, and is no crossing. Null when the route does not go there.
function linesAhead(route: NodeId[], runway: string, at?: string | null): string[] | null {
  const legs = route.slice(1).map((node, i) => findEdge(route[i], node)!);
  const lines = legs.filter((e, i) => (!at || e.name.toLowerCase() === at.toLowerCase())
    && (e.kind === "crossing" ? e.runway!.split("/").includes(runway) : i === legs.length - 1 && route[i + 1] === HOLD_FOR_RUNWAY[runway]));
  return lines.length ? lines.filter((e) => e.kind === "crossing").map((e) => edgeKey(e.a, e.b)) : null;
}
const spokenLine = (runway: string, at?: string): string => `runway ${spokenRunway(runway)}${at ? ` at ${spokenTaxiway(at.toUpperCase())}` : ""}`;

const RUNWAY_WORDS: Record<string, string> = {
  "one four": "14", fourteen: "14", "one eight": "18", eighteen: "18",
  "three two": "32", "thirty two": "32", "three six": "36", "thirty six": "36",
};

function runwayOf(text: string): string | null {
  const m = text.match(new RegExp(`runway (\\d{2}|${Object.keys(RUNWAY_WORDS).join("|")})`));
  if (!m) return null;
  return RUNWAY_WORDS[m[1]] ?? m[1];
}

// Final approach, or the base and final-turn legs of a pattern: where a landing clearance or go-around applies.
function onFinalPath(ac: Aircraft): boolean {
  if (ac.phase === "inbound") return ac.flight?.base !== undefined; // told to fly a base leg: landing can be cleared from base
  return ac.phase === "final" || (ac.phase === "pattern" && (ac.pattern?.leg === "base" || ac.pattern?.leg === "final_turn"));
}

function holdRunwayId(node: NodeId): string | null {
  return Object.entries(HOLD_FOR_RUNWAY).find(([, n]) => n === node)?.[0] ?? null;
}

const POSITION: Record<Channel, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };

// `command` is the standard-phraseology form produced by rules.ts; it is what the engine matches.
export function handleTyped(w: World, channel: Channel, raw: string, selectedId?: string, command?: string): CommandResult {
  const text = (command ?? raw).trim().toLowerCase().replace(/\s+/g, " ");
  let world = logRadio(w, { channel, from: POSITION[channel], text: raw.trim() });
  // With a `command`, interpret() has already worked out who is meant, whatever the raw words begin with.
  const ac = command && selectedId ? w.aircraft[selectedId] : pickAircraft(w, channel, raw, selectedId);
  if (!ac) return reject(world, "Which aircraft? Say the callsign or select its strip.", channel);

  // Pilots make requests. Typing one is not an instruction.
  if (/\brequest\b/.test(text)) {
    return reject(world, "You are the controller. The pilot calls in requests. Approve or instruct them.");
  }

  // Hold position, resume, and contact: changes one aircraft's state, nothing else.
  // Only this aircraft's own callsign is taken off the front. Any other first part is part of the instruction.
  const callPrefix = `${ac.callsign.toLowerCase()}, `;
  const verb = text.startsWith(callPrefix) ? text.slice(callPrefix.length) : text;
  // Default: "approved as requested" grants the open pushback request, and only that.
  if (verb === "approved as requested") {
    if (ac.phase !== "parked" || !ac.pendingRequest) return reject(world, "No pending pushback request from this aircraft.");
    world = setAircraft(world, ac.id, { phase: "pushing", speedMs: 0, pendingRequest: false });
    world = logRadio(world, { channel, from: ac.callsign, text: `Push and start approved, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Pushback approved as requested." };
  }
  if (verb === "hold push") {
    if (ac.phase !== "pushing") return reject(world, "Aircraft is not pushing.");
    world = setAircraft(world, ac.id, { phase: "parked", speedMs: 0 });
    world = logRadio(world, { channel, from: ac.callsign, text: `Holding push, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Push stopped." };
  }
  // T-STRAIGHT: acknowledged only; the aircraft is already on final. "turn base" is an air.ts instruction (plan 8.5).
  if (verb === "make straight in runway 14") {
    // An airborne aircraft within reach is cleared for a straight-in approach (air.ts). On final it is only acknowledged.
    if (ac.phase === "airborne" || ac.phase === "inbound") return applyAir(w, ac.id, [{ kind: "straight_in", runway: "14", source: "make straight in" }], raw, channel);
    if (ac.phase !== "final") return reject(world, "Aircraft is not on final.");
    world = logRadio(world, { channel, from: ac.callsign, text: `Straight in, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Acknowledged." };
  }
  // G-RWYCHANGE: new runway and route while taxiing. A new route also ends "hold position".
  const rwch = verb.match(/^change to runway (14|18|32|36), taxi via (.+)$/);
  if (rwch) {
    if (ac.phase !== "taxiing") return reject(world, "Aircraft is not taxiing.");
    const newRw = rwch[1];
    const hold = HOLD_FOR_RUNWAY[newRw];
    if (newRw === "18" && ac.type !== "C172") return rejectWithPilot(world, ac, "Unable, runway one eight is not available to our operation.");
    const via = parseVia(verb);
    const route = hold && via ? findRoute(ac.node, hold, via) : null;
    if (!route) return rejectWithPilot(world, ac, `Unable, I cannot get to runway ${spokenRunway(newRw)} via that route.`);
    world = setAircraft(world, ac.id, { path: route.slice(1), routeNames: via!, held: false });
    world = logRadio(world, { channel, from: ac.callsign, text: `Change to runway ${spokenRunway(newRw)}, taxi via ${via!.map(spokenTaxiway).join(", ")}, hold short runway ${spokenRunway(newRw)}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: `Runway ${newRw} taxi route changed.` };
  }
  // G-HOLDSHORT, said by itself. An aircraft stops at every runway it has no clearance to cross, so this takes a crossing
  // clearance back. It must not be on the crossing already.
  const line = verb.match(/^hold short runway (\d\d)(?: at (\w+))?$/);
  if (line) {
    if (ac.phase !== "taxiing") return reject(world, "Aircraft is not taxiing.");
    const [, rw, at] = line;
    const leftNode = Math.hypot(ac.pos.x - NODES[ac.node].pos.x, ac.pos.y - NODES[ac.node].pos.y) > 0.1;
    if (leftNode && linesAhead([ac.node, ...ac.path.slice(0, 1)], rw)?.length) return rejectWithPilot(world, ac, `Unable, we are already crossing ${spokenLine(rw)}.`);
    const stops = linesAhead([ac.node, ...ac.path], rw, at);
    if (!stops) return rejectWithPilot(world, ac, `Unable, ${spokenLine(rw, at)} is not on this route.`);
    world = setAircraft(world, ac.id, { authorizedCrossings: ac.authorizedCrossings.filter((key) => !stops.includes(key)) });
    world = logRadio(world, { channel, from: ac.callsign, text: `Hold short ${spokenLine(rw, at)}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Hold short issued and read back." };
  }
  // General aviation (flight school stand), reached from the runway.
  const ga = verb.match(/^taxi to flight school via .+?(?:, (cross|hold short) runway (\d\d)(?: at (\w+))?)?$/);
  if (ga) {
    if (ac.phase !== "vacated") return reject(world, "Aircraft is not clear of the runway.");
    const via = parseVia(verb);
    const route = via ? findRoute(ac.node, "FS" as NodeId, via) : null;
    if (!route) return rejectWithPilot(world, ac, "Unable, I cannot get to the flight school via that route.");
    const [, order, rw, at] = ga;
    const lines = rw ? linesAhead(route, rw, at) : [];
    if (!lines || (rw && !lines.length)) return rejectWithPilot(world, ac, `Unable, ${spokenLine(rw, at)} is not on that route.`);
    const authorizedCrossings = order === "cross" ? [...ac.authorizedCrossings, ...lines] : ac.authorizedCrossings.filter((key) => !lines.includes(key));
    world = setAircraft(world, ac.id, { phase: "taxiing", path: route.slice(1), routeNames: via!, frequency: "ground", speedMs: 0, authorizedCrossings });
    world = logRadio(world, { channel, from: ac.callsign, text: `Taxi to the flight school via ${via!.map(spokenTaxiway).join(", ")}${order ? `, ${order} ${spokenLine(rw, at)}` : ""}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Taxi to the flight school." };
  }
  // G-TAXIPLACE: from the runway to a numbered gate.
  const gateNo = verb.match(/^taxi to gate ([1-6]) via (.+)$/);
  if (gateNo || /^taxi to gate via /.test(verb)) {
    if (!gateNo) return reject(world, "Which gate? Say the gate number, one to six.");
    if (ac.phase !== "vacated") return reject(world, "Aircraft is not clear of the runway.");
    // Plan 10.4: a gate taken by a parked or taxiing aircraft refuses the taxi.
    const taken = gateRefusal(world, Number(gateNo[1]));
    if (taken) return rejectWithPilot(world, ac, taken);
    const gateNode = `G${gateNo[1]}` as NodeId;
    const via = parseVia(verb);
    const route = via ? findRoute(ac.node, gateNode, via) : null;
    if (!route) return rejectWithPilot(world, ac, "Unable, I cannot get to the gate via that route.");
    world = setAircraft(world, ac.id, { phase: "taxiing", path: route.slice(1), routeNames: via!, frequency: "ground", speedMs: 0 });
    world = logRadio(world, { channel, from: ac.callsign, text: `Taxi to gate ${gateNo[1]} via ${via!.map(spokenTaxiway).join(", ")}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: `Taxi to gate ${gateNo[1]}.` };
  }
  // T-CANCELLAND: withdraw a landing clearance before touchdown.
  if (verb === "cancel landing clearance") {
    if (ac.phase !== "final" || !ac.landingCleared) return reject(world, "No landing clearance to cancel.");
    world = setAircraft(world, ac.id, { landingCleared: false });
    world = logRadio(world, { channel, from: ac.callsign, text: `Landing clearance cancelled, continue, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Landing clearance cancelled." };
  }
  // T-CONTHOLD: hold where you are, no state change.
  if (verb === "continue holding") {
    if (!["lined_up", "ready_for_departure", "holding_short", "crossing_hold"].includes(ac.phase)) return reject(world, "Aircraft is not holding.");
    world = logRadio(world, { channel, from: ac.callsign, text: `Continue holding, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Continue holding." };
  }
  // G-START: start only, not a push.
  if (verb === "start approved") {
    if (ac.phase !== "pushing") return reject(world, "Start is for an aircraft that is pushing.");
    world = logRadio(world, { channel, from: ac.callsign, text: `Start approved, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Start approved." };
  }
  // G-REROUTE: replace the rest of the route, keeping the same runway hold. It also ends "hold position".
  if (verb.startsWith("taxi via ")) {
    if (ac.phase === "ready_to_taxi") return reject(world, `Which runway? For example "taxi to runway 14 ${verb.slice("taxi ".length)}".`);
    if (ac.phase !== "taxiing" || !ac.path.length) return reject(world, "Aircraft is not taxiing.");
    const hold = ac.path[ac.path.length - 1];
    const via = parseVia(verb);
    const route = via ? findRoute(ac.node, hold, via) : null;
    if (!route) return rejectWithPilot(world, ac, "Unable, I cannot give you that route.");
    world = setAircraft(world, ac.id, { path: route.slice(1), routeNames: via!, held: false });
    world = logRadio(world, { channel, from: ac.callsign, text: `Taxi via ${via!.map(spokenTaxiway).join(", ")}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Route changed." };
  }
  if (verb === "taxi without delay") {
    if (ac.phase !== "taxiing") return reject(world, "Aircraft is not taxiing.");
    world = logRadio(world, { channel, from: ac.callsign, text: `Expediting, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Expediting. Nothing else changes." };
  }
  if (verb === "hold position" || /^hold for [a-z]+/.test(verb)) {
    if (ac.phase !== "taxiing") return reject(world, "Aircraft is not taxiing.");
    world = setAircraft(world, ac.id, { held: true });
    world = logRadio(world, { channel, from: ac.callsign, text: `Holding position, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Holding position." };
  }
  if (verb === "continue taxiing") {
    if (!ac.held) return reject(world, "Aircraft is not holding.");
    world = setAircraft(world, ac.id, { held: false });
    world = logRadio(world, { channel, from: ac.callsign, text: `Continue taxi, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Continuing taxi." };
  }
  const contact = verb.match(/^contact (ground|tower|approach|departure)$/);
  if (contact) {
    // Departure is not a simulated position: the aircraft is handed to approach (126.55), and the
    // readback still says Departure. Aircraft.frequency only takes ground, tower or approach.
    const label = contact[1] === "departure" ? "Departure" : POSITION[contact[1] as Channel];
    const to: Channel = contact[1] === "departure" ? "approach" : (contact[1] as Channel);
    if (ac.frequency === to) {
      world = logRadio(world, { channel, from: ac.callsign, text: `Already with ${label}, ${ac.spoken}.`, aircraftId: ac.id });
      return { world, ok: true, message: `Already with ${label}.` };
    }
    world = setAircraft(world, ac.id, { frequency: to });
    world = logRadio(world, { channel, from: ac.callsign, text: `${label === "Departure" ? "Departure" : `Over to ${label}`}, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: `Contact ${contact[1]}.` };
  }

  // Ground: push and start.
  if (channel === "ground" && /push/.test(text) && /approved|approve|cleared/.test(text)) {
    if (ac.phase !== "parked") return reject(world, "Pushback does not apply in this state.");
    world = setAircraft(world, ac.id, { phase: "pushing", speedMs: 0 });
    world = logRadio(world, {
      channel,
      from: ac.callsign,
      text: `Push and start approved, expect runway one four, ${ac.spoken}.`,
      aircraftId: ac.id,
    });
    return { world, ok: true, message: "Push and start approved." };
  }

  // Ground: taxi to a runway hold via named taxiways.
  if (channel === "ground" && /taxi/.test(text)) {
    if (ac.phase !== "ready_to_taxi") {
      return reject(world, ac.phase === "pushing" ? "Aircraft has not called ready to taxi yet." : "Aircraft is not ready to taxi.");
    }
    const rw = runwayOf(text);
    const hold = rw ? HOLD_FOR_RUNWAY[rw] : undefined;
    if (!hold) return rejectWithPilot(world, ac, `Unable, say the runway to taxi to.`);
    const via = parseVia(text);
    if (!via) return rejectWithPilot(world, ac, `Unable, the taxi needs a route, say 'via' and the taxiways.`);
    if (rw === "18" && ac.type !== "C172") {
      return rejectWithPilot(world, ac, "Unable, runway one eight is not available to our operation.");
    }
    const route = findRoute(ac.node, hold, via);
    if (!route) {
      return rejectWithPilot(world, ac, `Unable, I cannot get to runway ${spokenRunway(rw!)} via ${via.map(spokenTaxiway).join(", ")}.`);
    }
    // A crossing clearance may be included with the taxi instruction. It must be on the route.
    const crossText = text.match(/cross (.*?)(?:,? hold short|$)/);
    let authorized = ac.authorizedCrossings;
    let crossReadback = "";
    if (crossText) {
      const crossRw = runwayOf(crossText[1]);
      const cleared = crossRw && linesAhead(route, crossRw, taxiNameIn(crossText[1]));
      if (!cleared || !cleared.length) return rejectWithPilot(world, ac, "Unable, that runway crossing is not on this route.");
      authorized = [...authorized, ...cleared];
      crossReadback = `cross runway ${spokenRunway(crossRw!)}, `;
    }
    // "Hold short of runway 18" on the way to runway 14: it stops at that crossing until it is cleared to cross.
    const [, short = rw!, at] = text.match(/hold short runway (\d\d)(?: at (\w+))?$/) ?? [];
    const stops = linesAhead(route, short, at);
    if (!stops) return rejectWithPilot(world, ac, `Unable, ${spokenLine(short, at)} is not on this route.`);
    if (short !== rw) authorized = authorized.filter((key) => !stops.includes(key));
    world = setAircraft(world, ac.id, { phase: "taxiing", path: route.slice(1), routeNames: via, speedMs: 0, authorizedCrossings: authorized });
    world = logRadio(world, {
      channel,
      from: ac.callsign,
      text: `Taxi to runway ${spokenRunway(rw!)} via ${via.map(spokenTaxiway).join(", ")}, ${crossReadback}hold short ${spokenLine(short, at)}, ${ac.spoken}.`,
      aircraftId: ac.id,
    });
    return { world, ok: true, message: "Taxi clearance issued and read back." };
  }

  // Ground: runway crossing clearance, given separately from the taxi route.
  if (channel === "ground" && /cross/.test(text)) {
    if (ac.phase !== "crossing_hold") return reject(world, "Aircraft is not holding short of a runway crossing.");
    const rw = runwayOf(text);
    const nextEdge = ac.path.length ? findEdge(ac.node, ac.path[0]) : undefined;
    const crossName = taxiNameIn(text);
    if (!nextEdge || nextEdge.kind !== "crossing" || (rw && !nextEdge.runway!.split("/").includes(rw)) || (crossName && crossName !== nextEdge.name)) {
      return rejectWithPilot(world, ac, "Unable, that crossing is not ahead of you; say the runway and the taxiway.");
    }
    const key = edgeKey(nextEdge.a, nextEdge.b);
    world = setAircraft(world, ac.id, { phase: "taxiing", authorizedCrossings: [...ac.authorizedCrossings, key] });
    world = logRadio(world, {
      channel,
      from: ac.callsign,
      text: `Cross runway ${spokenRunway(rw ?? nextEdge.runway!.split("/")[0])} at ${spokenTaxiway(nextEdge.name)}, ${ac.spoken}.`,
      aircraftId: ac.id,
    });
    return { world, ok: true, message: "Crossing cleared and read back." };
  }

  // Tower: send an arrival around.
  if (channel === "tower" && /go(ing)?.?around/.test(text)) {
    if (!onFinalPath(ac)) return reject(world, "Aircraft is not on the final approach.");
    world = setAircraft(world, ac.id, goAround(ac));
    world = logRadio(world, { channel, from: ac.callsign, text: `Going around, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Going around. Left traffic back to the runway 14 final." };
  }

  // Tower: cancel a takeoff clearance. Must come before the takeoff clearance match.
  if (channel === "tower" && /cancel.*take.?off|abort|stop.*(takeoff|immediately)/.test(text)) {
    if (ac.phase !== "rolling") return reject(world, "There is no takeoff clearance to cancel.");
    if (ac.path.length || ac.speedMs === 0) {
      // not rolling yet: withdraw the clearance, the aircraft finishes lining up and waits
      world = setAircraft(world, ac.id, { phase: "lined_up" });
      world = logRadio(world, { channel, from: ac.callsign, text: `Takeoff clearance cancelled, holding in position, ${ac.spoken}.`, aircraftId: ac.id });
      return { world, ok: true, message: "Takeoff clearance cancelled." };
    }
    const stopRoom = ac.speedMs * ac.speedMs / 5; // braking at 2.5 m/s²
    if (ac.u + stopRoom > EXIT_U) return rejectWithPilot(world, ac, "Unable, too fast to stop, continuing takeoff,");
    world = setAircraft(world, ac.id, { phase: "rejecting", rejected: true });
    world = logRadio(world, { channel, from: ac.callsign, text: `Stopping, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Takeoff rejected. Aircraft will exit at Alpha three." };
  }

  // Tower: line up and wait (optional).
  if (channel === "tower" && /line up/.test(text)) {
    const rw = runwayOf(text);
    if (ac.phase !== "ready_for_departure" || holdRunwayId(ac.node) !== rw || rw !== "14") {
      return reject(world, ac.phase === "holding_short" ? "Aircraft has not called ready for departure yet." : "Aircraft is not holding short of that runway.");
    }
    world = setAircraft(world, ac.id, { phase: "lined_up", path: RWY14_ENTRY });
    world = logRadio(world, { channel, from: ac.callsign, text: `Runway ${spokenRunway(rw ?? "14")}, line up and wait, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Line up and wait issued. No takeoff permission yet." };
  }

  // Tower: takeoff clearance, from the holding point or while lined up.
  if (channel === "tower" && /takeoff/.test(text)) {
    const rw = runwayOf(text);
    if (ac.phase !== "ready_for_departure" && ac.phase !== "lined_up") {
      return reject(world, "Takeoff clearance needs the aircraft holding short or lined up.");
    }
    if (holdRunwayId(ac.node) !== rw) return reject(world, "That is not the runway the aircraft is holding for.");
    if (rw !== "14") return rejectWithPilot(world, ac, "Unable, only runway one four is modeled for takeoff.");
    // from the hold it first taxis onto the runway; if already lining up it keeps its remaining path
    world = setAircraft(world, ac.id, { phase: "rolling", path: ac.phase === "lined_up" ? ac.path : RWY14_ENTRY });
    world = logRadio(world, { channel, from: ac.callsign, text: `Runway ${spokenRunway("14")}, cleared for takeoff, ${ac.spoken}.`, aircraftId: ac.id });
    // Closed traffic asked for earlier and not approved: the pilot reads it back, and departs without it (never granted silently).
    if (ac.closedTrafficRequested && !ac.wantsClosedTraffic) {
      world = logRadio(world, { channel, from: ac.callsign, text: `Cleared for takeoff, requesting closed traffic, ${ac.spoken}.`, aircraftId: ac.id });
    }
    return { world, ok: true, message: "Cleared for takeoff. Aircraft rolling." };
  }

  // Tower: landing clearance for an established arrival.
  if (channel === "tower" && /land/.test(text)) {
    if (!onFinalPath(ac)) return reject(world, "Aircraft is not on the final approach.");
    if (runwayOf(text) !== "14") return rejectWithPilot(world, ac, "Unable, only runway one four is in use.");
    world = setAircraft(world, ac.id, { landingCleared: true });
    world = logRadio(world, { channel, from: ac.callsign, text: `Cleared to land runway one four, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Landing clearance issued and read back." };
  }

  return reject(world, "Not understood in this state.");
}

function taxiNameIn(text: string): string | null {
  const m = joinTaxiwayNames(text).match(/\bat (alpha|charlie|delta|[acd]\d?)\b/);
  if (!m) return null;
  return PHONETIC[m[1]] ?? m[1].toUpperCase();
}

function rejectWithPilot(world: World, ac: Aircraft, pilotText: string): CommandResult {
  const w = logRadio(world, { channel: ac.frequency, from: ac.callsign, text: `${pilotText} ${ac.spoken}.`, aircraftId: ac.id });
  return { world: w, ok: false, message: pilotText };
}

function reject(world: World, message: string, channel: Channel = world.radio[world.radio.length - 1]?.channel ?? "ground"): CommandResult {
  const w = logRadio(world, { channel, from: "System", text: message });
  return { world: w, ok: false, message };
}

function setAircraft(w: World, id: string, patch: Partial<Aircraft>): World {
  return { ...w, aircraft: { ...w.aircraft, [id]: { ...w.aircraft[id], ...patch } } };
}

