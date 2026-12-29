// Entry point for typed transmissions: the strict rules first, then the same words read freely (freeform.ts), and
// always the game's own checks. A transmission that is not understood is logged and changes nothing.
// There is one desk: the category (Ground, Tower or Approach) is a label worked out from the words and the aircraft,
// not a permission.
import type { World, Aircraft } from "../sim/world";
import { logRadio } from "../sim/world";
import { INACTIVE } from "../sim/safety";
import { handleTyped, type CommandResult } from "./commands";
import { normalize, parseStandard } from "./rules";
import { categorize, type Position } from "./position";
import { parseAir, applyAir, closedTraffic } from "./air";
import { readFreeform } from "./freeform";
import { recognizeWithoutCommas } from "./recognized";
import { displayName } from "./callsigns";

const POSITION: Record<Position, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };
// What an aircraft is doing, for the reply "… is parked, so that does not apply."
const DOING: Partial<Record<Aircraft["phase"], string>> = {
  crossing_hold: "holding short of a runway", holding_short: "holding short of the runway", rolling: "taking off", vacated: "clear of the runway",
  go_around: "going around", pattern: "in the traffic pattern", final: "on final", transit: "only crossing the area",
};
const FLYING: Aircraft["phase"][] = ["airborne", "go_around", "inbound", "pattern", "final", "transit"];

// The words of the transmission, as the category rules read them.
export function bodyOf(raw: string): string {
  return normalize(raw).body.replace(/\btake off\b/g, "takeoff");
}

// Who is meant: a callsign in the text, else the selected aircraft (never swapped for another),
// else the only aircraft in the category the words point to. Otherwise nobody.
function resolveAircraft(w: World, raw: string, body: string, selectedId?: string): { ac?: Aircraft; named: boolean; category: Position } {
  const { callsign } = normalize(raw);
  if (callsign) return { ac: w.aircraft[callsign], named: true, category: categorize(body, w.aircraft[callsign]) };
  const selected = selectedId ? w.aircraft[selectedId] : undefined;
  if (selected) return { ac: selected, named: false, category: categorize(body, selected) };
  const category = categorize(body);
  const inCategory = Object.values(w.aircraft).filter((a) => categorize(body, a) === category);
  return { ac: inCategory.length === 1 ? inCategory[0] : undefined, named: false, category };
}

// The category a transmission would go out as. Display only; interpret() uses the same rule.
export function goesOutAs(w: World, raw: string, selectedId?: string): Position {
  const read = readFreeform(w, raw, selectedId);
  const words = read.ok ? read.say[0] : raw;
  return resolveAircraft(w, words, bodyOf(words), read.id ?? selectedId).category;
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

const notSimulated = (phrase: string): string => `Understood: ${phrase}. This is not simulated yet, so nothing was issued.`;

// `understood`: the words were standard phraseology, whether or not the instruction could be carried out.
// `partly`: a go-around was flown, but words after it were not understood.
type Issued = CommandResult & { understood: boolean; partly?: boolean };

export function interpret(w: World, raw: string, selectedId?: string): CommandResult {
  const del = /^\s*#delete\b(.*)$/i.exec(raw);
  if (del) return deleteAircraft(w, del[1].trim() || (selectedId ?? ""));

  const strict = issue(w, raw, raw, selectedId);
  if (strict.ok && !strict.partly) return strict;
  // Not standard, or not possible as it was said. Freely read it may still be one accepted command.
  const read = readFreeform(w, raw, selectedId);
  if (read.ok) {
    const free = issueAll(w, read.say, raw, read.id ?? selectedId, read.named);
    if (free.ok || !strict.understood) {
      const reworded = read.reworded && !free.message.startsWith("Understood");
      return reworded ? { ...free, message: `Understood as "${read.say.join(", ")}". ${free.message}` } : free;
    }
  }
  if (strict.understood || read.ok) return strict;
  const ac = read.id ? w.aircraft[read.id] : undefined;
  const channel = categorize(bodyOf(raw), ac);
  const phrase = ac && read.unplaced ? recognizeWithoutCommas(bodyOf(raw)) : null;
  const message = phrase ? notSimulated(phrase) : read.message;
  const world = logRadio(w, { channel, from: POSITION[channel], text: raw.trim() });
  return { world: logRadio(world, { channel, from: "System", text: message }), ok: false, message };
}

// Issues several sentences to one aircraft in order, all or nothing. The player spoke once, so the log has one line of it.
function issueAll(w: World, sentences: string[], said: string, id: string | undefined, named: boolean): Issued {
  let world = w;
  const messages: string[] = [];
  for (const sentence of sentences) {
    const r = issue(world, sentence, said, id, { named });
    const spoken = world.radio.length; // where this sentence logged the player's words
    if (!r.ok) return { ...r, world: { ...w, radio: [...w.radio, ...r.world.radio.slice(spoken)], nextRadioId: r.world.nextRadioId } };
    world = messages.length ? { ...r.world, radio: r.world.radio.filter((_, i) => i !== spoken) } : r.world;
    messages.push(r.message);
  }
  return { world, ok: true, understood: true, message: messages.join(" ") };
}

// Issues one sentence that must be in standard form. `said` is what the log shows: the player's own words.
// `reading`: the sentence comes from readFreeform(), so its wording is right even when it does not suit the aircraft.
function issue(w: World, sentence: string, said: string, selectedId?: string, reading?: { named: boolean }): Issued {
  const body = bodyOf(sentence);
  const { ac, named, category } = resolveAircraft(w, sentence, body, selectedId);
  const nothing = (message: string, understood: boolean, logged = true): Issued => {
    const world = logRadio(w, { channel: category, from: POSITION[category], text: said.trim() });
    return { world: logged ? logRadio(world, { channel: category, from: "System", text: message }) : world, ok: false, understood, message };
  };
  if (!ac) return nothing("Which aircraft? Say the callsign or select its strip.", false);
  const doesNotApply = `${displayName(ac.id)} is ${DOING[ac.phase] ?? ac.phase.replace(/_/g, " ")}, so that does not apply.`;
  const air = (parts: Parameters<typeof applyAir>[2]): Issued => ({
    ...applyAir(w, ac.id, parts, said, category), understood: true, partly: parts.some((p) => p.kind === "unknown"),
  });

  // "approved as requested" answers the pilot who asked to cross
  if (ac.phase === "transit" && body === "approved as requested") return air([{ kind: "transition", approved: true }]);

  const parsed = parseStandard(sentence);
  // Typed airborne instructions. An air result always goes to applyAir. A single heading, altitude or speed
  // goes there only when the aircraft is flying; otherwise it keeps its recognized or unclear message.
  if (!sentence.includes("?")) {
    if (parsed.status === "air") return air(parsed.instructions);
    // Approach and pattern phrases are read for any flying aircraft; applyAir refuses them when the phase is wrong (plan 9.6, 8.5).
    if (FLYING.includes(ac.phase) && (ac.phase === "inbound" || parsed.status === "recognized" || parsed.status === "unclear")) {
      const parts = parseAir(body, true);
      if (parts) return air(parts);
    }
  }
  if (parsed.status === "ok") {
    const result = handleTyped(w, category, said, ac.id, parsed.command);
    if (!result.ok) {
      // Say which other aircraft the instruction would suit, but never give it to that aircraft.
      if (!named && !reading?.named) {
        const suits = Object.values(w.aircraft).filter((o) => o.id !== ac.id && handleTyped(w, category, said, o.id, parsed.command).ok);
        if (suits.length === 1) {
          return { ...result, understood: true, message: `${doesNotApply} Did you mean ${displayName(suits[0].id)}? Say the callsign or select its strip.` };
        }
      }
      return { ...result, understood: true };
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
    return { ...result, understood: true, world };
  }
  if (parsed.status === "recognized") return nothing(notSimulated(parsed.phrase), true);
  if (parsed.status === "advisory") return nothing("Advisory only. Nothing was issued.", true, false);
  return nothing(reading ? doesNotApply : "Not understood.", false);
}
