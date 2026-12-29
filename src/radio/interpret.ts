// Entry point for typed transmissions: strict rules first, then the game's own checks.
// Unclear transmissions are logged and change nothing. There is one desk: the category
// (Ground, Tower or Approach) is a label worked out from the words and the aircraft, not a permission.
import type { World, Aircraft } from "../sim/world";
import { logRadio } from "../sim/world";
import { INACTIVE } from "../sim/safety";
import { handleTyped, type CommandResult } from "./commands";
import { normalize, parseStandard } from "./rules";
import { categorize, type Position } from "./position";
import { parseAir, applyAir, closedTraffic } from "./air";

const POSITION: Record<Position, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };
export const UNCLEAR = "Not understood. Use standard phrasing, for example 'United 1234, pushback approved, expect runway 14'.";

const NUMBER = "(?:\\d+|zero|one|two|three|four|five|six|seven|eight|niner?|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)";
const AIRLINE_CALL = new RegExp(`^(united|ual|american|aal) ?(${NUMBER}(?: ${NUMBER})*)\\b`);
const TAIL_CALL = /^n ?\d+[a-z]{0,2}\b/;
const AIRLINES: Record<string, { name: string; code: string }> = {
  united: { name: "United", code: "UAL" }, ual: { name: "United", code: "UAL" },
  american: { name: "American", code: "AAL" }, aal: { name: "American", code: "AAL" },
};
const displayName = (id: string) => id.replace(/^UAL/, "United ").replace(/^AAL/, "American ");

// The words of the transmission, as the category rules read them.
export function bodyOf(raw: string): string {
  return normalize(raw).body.replace(/\btake off\b/g, "takeoff");
}

// A callsign was said but no such aircraft exists. Never fall back to the selected strip.
function unknownCallsign(w: World, raw: string): string | null {
  const { callsign, body } = normalize(raw);
  if (callsign) return w.aircraft[callsign] ? null : `${displayName(callsign)} is not an aircraft you are controlling.`;
  const flight = body.match(AIRLINE_CALL);
  if (flight) {
    const { name, code } = AIRLINES[flight[1]];
    const near = Object.keys(w.aircraft).filter((id) => id.startsWith(code));
    const hint = near.length === 1 ? ` Did you mean ${displayName(near[0])}?` : "";
    return `${name} ${flight[2]} is not an aircraft you are controlling.${hint}`;
  }
  const tail = body.match(TAIL_CALL);
  return tail ? `${tail[0].replace(" ", "").toUpperCase()} is not an aircraft you are controlling.` : null;
}

// Who is meant: a callsign in the text, else the selected aircraft (never swapped for another),
// else the only aircraft in the category the words point to. Otherwise nobody.
function resolveAircraft(w: World, raw: string, body: string, selectedId?: string): { ac?: Aircraft; named: boolean; category: Position } {
  const { callsign } = normalize(raw);
  if (callsign && w.aircraft[callsign]) return { ac: w.aircraft[callsign], named: true, category: categorize(body, w.aircraft[callsign]) };
  const selected = selectedId ? w.aircraft[selectedId] : undefined;
  if (selected) return { ac: selected, named: false, category: categorize(body, selected) };
  const category = categorize(body);
  const inCategory = Object.values(w.aircraft).filter((a) => categorize(body, a) === category);
  return { ac: inCategory.length === 1 ? inCategory[0] : undefined, named: false, category };
}

// The category a transmission would go out as. Display only; interpret() uses the same rule.
export function goesOutAs(w: World, raw: string, selectedId?: string): Position {
  return resolveAircraft(w, raw, bodyOf(raw), selectedId).category;
}

// "#delete <aircraft>", or "#delete" for the selected one: the controller removes an aircraft, typically to clear a
// ground conflict.
function deleteAircraft(w: World, key: string): CommandResult {
  const wanted = key.replace(/[\s.]+/g, "").toLowerCase();
  const ac = Object.values(w.aircraft).find((a) => a.id.toLowerCase() === wanted && !INACTIVE.includes(a.phase));
  if (!ac) {
    const message = key.trim() ? `No aircraft ${key.trim()}.` : "Which aircraft? Type #delete and its callsign, for example #delete N123AB.";
    return { world: logRadio(w, { channel: "tower", from: "System", text: message }), ok: false, message };
  }
  const removed = { ...ac, phase: "removed" as const, speedMs: 0, path: [] };
  const message = `${ac.id} removed.`;
  const next = { ...w, aircraft: { ...w.aircraft, [ac.id]: removed } };
  return { world: logRadio(next, { channel: "tower", from: "System", text: message }), ok: true, message };
}

export function interpret(w: World, raw: string, selectedId?: string): CommandResult {
  const del = /^\s*#delete\b(.*)$/i.exec(raw);
  if (del) return deleteAircraft(w, del[1].trim() || (selectedId ?? ""));
  const body = bodyOf(raw);
  const refuse = (channel: Position, message: string): CommandResult => {
    const said = logRadio(w, { channel, from: POSITION[channel], text: raw.trim() });
    return { world: logRadio(said, { channel, from: "System", text: message }), ok: false, message };
  };

  const unknown = unknownCallsign(w, raw);
  if (unknown) return refuse(categorize(body), unknown);

  const { ac, named, category } = resolveAircraft(w, raw, body, selectedId);
  if (!ac) return refuse(category, "Which aircraft? Say the callsign or select its strip.");

  const parsed = parseStandard(raw);
  // Typed airborne instructions. An air result always goes to applyAir. A single heading, altitude or speed
  // goes there only when the aircraft is flying; otherwise it keeps its recognized or unclear message.
  if (!raw.includes("?")) {
    const flying = ac.phase === "airborne" || ac.phase === "go_around" || ac.phase === "inbound" || ac.phase === "pattern" || ac.phase === "final";
    if (parsed.status === "air") return applyAir(w, ac.id, parsed.instructions, raw, category);
    // Approach and pattern phrases are read for any flying aircraft; applyAir refuses them when the phase is wrong (plan 9.6, 8.5).
    if (flying && (ac.phase === "inbound" || parsed.status === "recognized" || parsed.status === "unclear")) {
      const parts = parseAir(body, true);
      if (parts) return applyAir(w, ac.id, parts, raw, category);
    }
  }
  if (parsed.status === "ok") {
    const result = handleTyped(w, category, raw, ac.id, parsed.command);
    if (!result.ok) {
      // Say which other aircraft the instruction would suit, but never give it to that aircraft.
      if (!named) {
        const suits = Object.values(w.aircraft).filter((o) => o.id !== ac.id && handleTyped(w, category, raw, o.id, parsed.command).ok);
        if (suits.length === 1) {
          return { ...result, message: `${displayName(ac.id)} is ${ac.phase.replace(/_/g, " ")}, so that does not apply. Did you mean ${displayName(suits[0].id)}? Say the callsign or select its strip.` };
        }
      }
      return result;
    }
    // The category is a label: an accepted instruction leaves the pilot on the position it was spoken to,
    // unless the instruction itself changed the frequency (contact).
    let world = result.world;
    // Closed traffic said with the takeoff clearance: the aircraft joins the pattern at lift-off (plan 8.3).
    if (parsed.closed && world.aircraft[ac.id]) {
      world = { ...world, aircraft: { ...world.aircraft, [ac.id]: closedTraffic(world.aircraft[ac.id], parsed.closed) } };
    }
    const after = world.aircraft[ac.id];
    if (after && after.frequency === ac.frequency && after.frequency !== category) {
      world = { ...world, aircraft: { ...world.aircraft, [ac.id]: { ...after, frequency: category } } };
    }
    return { ...result, world };
  }
  if (parsed.status === "recognized") {
    const world = logRadio(w, { channel: category, from: POSITION[category], text: raw.trim() });
    const message = `Understood: ${parsed.phrase}. This is not simulated yet, so nothing was issued.`;
    return { world: logRadio(world, { channel: category, from: "System", text: message }), ok: false, message };
  }
  if (parsed.status === "advisory") {
    const world = logRadio(w, { channel: category, from: POSITION[category], text: raw.trim() });
    return { world, ok: false, message: "Advisory only. Nothing was issued." };
  }
  return refuse(category, unclearMessage(raw));
}

// Says why the transmission was not understood. Questions and negations each get their own reply.
function unclearMessage(raw: string): string {
  if (raw.includes("?")) return "That was a question, so nothing was issued. Say the instruction as a statement.";
  if (/\b(?:not|don't|do not|never|negative)\b/i.test(raw)) {
    return "Not understood. A negated instruction is never issued. Say what you want the aircraft to do.";
  }
  return UNCLEAR;
}
