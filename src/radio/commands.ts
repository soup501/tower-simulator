// Typed radio input. The player is the controller. Pilots make requests and read back;
// only the engine changes aircraft state, and only when the instruction is valid for that state.
import type { World, Aircraft } from "../sim/world";
import { logRadio, goAround, EXIT_U } from "../sim/world";
import { findEdge, edgeKey, HOLD_FOR_RUNWAY, findRoute, spokenTaxiway, spokenRunway, RWY14_ENTRY, type NodeId } from "../airport/kmfe";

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

type Channel = "ground" | "tower" | "approach";

// Who the instruction is for: an explicit callsign wins, then the selected strip if it is on this
// frequency, then the only aircraft on the frequency. Never guess between two.
function pickAircraft(w: World, channel: Channel, text: string, selectedId?: string): Aircraft | undefined {
  const named = [
    /1234|united|twelve thirty.?four/.test(text) && w.aircraft.UAL1234,
    /2448|american|forty.?eight/.test(text) && w.aircraft.AAL2448,
    /123ab|one two three alpha bravo|skyhawk|cessna/.test(text) && w.aircraft.N123AB,
  ].filter(Boolean) as Aircraft[];
  if (named.length) return named.length === 1 ? named[0] : undefined;
  const onFreq = Object.values(w.aircraft).filter((a) => a.frequency === channel);
  return onFreq.find((a) => a.id === selectedId) ?? (onFreq.length === 1 ? onFreq[0] : undefined);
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

const RUNWAY_WORDS: Record<string, string> = {
  "one four": "14", fourteen: "14", "one eight": "18", eighteen: "18",
  "three two": "32", "thirty two": "32", "three six": "36", "thirty six": "36",
};

function runwayOf(text: string): string | null {
  const m = text.match(new RegExp(`runway (\\d{2}|${Object.keys(RUNWAY_WORDS).join("|")})`));
  if (!m) return null;
  return RUNWAY_WORDS[m[1]] ?? m[1];
}

function holdRunwayId(node: NodeId): string | null {
  return Object.entries(HOLD_FOR_RUNWAY).find(([, n]) => n === node)?.[0] ?? null;
}

const POSITION: Record<Channel, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };

// `command` is the standard-phraseology form produced by rules.ts; it is what the engine matches.
export function handleTyped(w: World, channel: Channel, raw: string, selectedId?: string, command?: string): CommandResult {
  const text = (command ?? raw).trim().toLowerCase().replace(/\s+/g, " ");
  let world = logRadio(w, { channel, from: POSITION[channel], text: raw.trim() });
  if (channel === "approach") return reject(world, "Valley Approach control is not simulated yet.", channel);
  const ac = pickAircraft(w, channel, text, selectedId);
  if (!ac) return reject(world, "Which aircraft? Say the callsign or select its strip.", channel);

  // Pilots make requests. Typing one is not an instruction.
  if (/\brequest\b/.test(text)) {
    return reject(world, "You are the controller. The pilot calls in requests. Approve or instruct them.");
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
    const crossingsOnRoute = route.slice(1)
      .map((node, i) => findEdge(route[i], node)!)
      .filter((e) => e.kind === "crossing");
    const crossText = text.match(/cross (.*)$/);
    let authorized = ac.authorizedCrossings;
    let crossReadback = "";
    if (crossText) {
      const crossRw = runwayOf(crossText[1]);
      const cleared = crossingsOnRoute.filter((e) => crossRw && e.runway!.split("/").includes(crossRw));
      if (!cleared.length) return rejectWithPilot(world, ac, "Unable, that runway crossing is not on this route.");
      authorized = [...authorized, ...cleared.map((e) => edgeKey(e.a, e.b))];
      crossReadback = `cross runway ${spokenRunway(crossRw!)}, `;
    }
    world = setAircraft(world, ac.id, { phase: "taxiing", path: route.slice(1), routeNames: via, speedMs: 0, authorizedCrossings: authorized });
    world = logRadio(world, {
      channel,
      from: ac.callsign,
      text: `Taxi to runway ${spokenRunway(rw!)} via ${via.map(spokenTaxiway).join(", ")}, ${crossReadback}hold short runway ${spokenRunway(rw!)}, ${ac.spoken}.`,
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
    if (ac.phase !== "final") return reject(world, "Aircraft is not on the final approach.");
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
    return { world, ok: true, message: "Cleared for takeoff. Aircraft rolling." };
  }

  // Tower: landing clearance for an established arrival.
  if (channel === "tower" && /land/.test(text)) {
    if (ac.phase !== "final") return reject(world, "Aircraft is not on the final approach.");
    if (runwayOf(text) !== "14") return rejectWithPilot(world, ac, "Unable, only runway one four is in use.");
    world = setAircraft(world, ac.id, { landingCleared: true });
    world = logRadio(world, { channel, from: ac.callsign, text: `Cleared to land runway one four, ${ac.spoken}.`, aircraftId: ac.id });
    return { world, ok: true, message: "Landing clearance issued and read back." };
  }

  return reject(world, "Not understood on this frequency.");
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

