// Typed airborne instructions (plan 7.2 to 7.6, 8.5 to 8.7). Parsing turns the spoken words into values; checking
// refuses values and phases the aircraft cannot fly; applyAir changes the aircraft all or nothing.
// Headings, altitudes, speeds, "go around" and "fly runway heading" apply to flying aircraft. The approach
// phrases (ILS clearance, intercept, direct, cancel, missed approach) apply to an inbound aircraft only, and
// parseAir reads them only when called with approach = true. Pattern instructions apply in the traffic pattern.
// The game's 2,000 ft vectoring floor is a game value (plan 9.6), not a real minimum.
import type { World, Aircraft, InboundFlight, PatternState } from "../sim/world";
import { logRadio, goAround, RUNWAY_HEADING } from "../sim/world";
import { magToTrue, NM } from "../sim/flight";
import { xyToUV } from "../airport/kmfe";
import { THRESHOLD_U, FIX_NM, type FixId } from "../airport/procedures";
import { perfFor, LIGHT_PERF } from "../sim/perf";
import { baseLegPoint } from "../sim/approach";
import { answerTransit } from "../sim/transit";
import type { CommandResult } from "./commands";
import type { Position } from "./position";
import { readbackOf, altitudeSpoken, numberSpoken } from "./readback";

export type { FixId };
export type Side = "left" | "right";
export type LandingType = "touch_and_go" | "stop_and_go" | "low_approach" | "option";
export type TrafficDescription = { text: string };

export type AirKind =
  // Approach
  | { kind: "heading"; mag: number; turn?: Side }
  | { kind: "present_heading" }
  | { kind: "turn_degrees"; degrees: number; turn: Side }
  | { kind: "altitude"; feet: number; verb: "climb" | "descend" | "maintain"; untilEstablished?: boolean }
  | { kind: "speed"; value: number | "normal" | "slowest" | "present"; verb: "reduce" | "increase" | "maintain"; until?: { fix: FixId } | { mileFinal: number } }
  | { kind: "direct"; fix: FixId }
  | { kind: "intercept_localizer" }
  | { kind: "cleared_ils" }
  | { kind: "cancel_approach" }
  | { kind: "missed_approach" }
  // Tower and pattern
  | { kind: "takeoff"; runway: string }
  | { kind: "closed_traffic"; side: Side }
  | { kind: "traffic_side"; side: Side }
  | { kind: "enter"; leg: "downwind" | "base"; side: Side; runway: string }
  | { kind: "straight_in"; runway: string }
  | { kind: "resume_own" }
  | { kind: "frequency_approved" }
  | { kind: "extend_downwind" }
  | { kind: "short_approach" }
  | { kind: "turn_base"; side?: Side }
  | { kind: "orbit"; turn: Side; degrees: 270 | 360 }
  | { kind: "sequence"; number: number; follow?: TrafficDescription }
  | { kind: "follow"; text: string }   // a traffic remark; merged into the sequence before it
  | { kind: "landing"; type: LandingType; runway: string }
  | { kind: "full_stop" }
  | { kind: "continue" }
  | { kind: "go_around" }
  // Added in this stage
  | { kind: "runway_heading" }
  // Understood, no flight effect
  // Crossing the Class D without landing: permission, or "remain outside"
  | { kind: "transition"; approved: boolean; bound?: string }
  | { kind: "report"; position: string }
  | { kind: "info"; text: string }
  // A later part of a go-around that is not understood
  | { kind: "unknown" };

// `source` is the words of the clause, kept for refusals and readbacks.
export type AirInstruction = AirKind & { source?: string };

const LABEL: Record<Position, string> = { ground: "Ground", tower: "Tower", approach: "Approach" };
const FLYING = ["airborne", "go_around", "inbound", "transit"];
// What a crossing aircraft can be told; it is not landing, so approach and pattern instructions do not fit.
const TRANSIT_KINDS: AirKind["kind"][] = ["transition", "heading", "runway_heading", "altitude", "speed", "resume_own", "frequency_approved", "report"];
const CLOSED_TRAFFIC_NM = 15; // airborne entries (downwind, base, straight in) are accepted within this distance of the field
const FLYING_ALL = ["airborne", "go_around", "inbound", "pattern", "final"];
const GROUND_READY = ["holding_short", "ready_for_departure", "lined_up", "rolling"];
const MIN_VECTOR_FT = 2000; // game floor for inbound aircraft (plan 9.6)
// Altitude at lift-off in the sim, used as the field elevation (a game value).
const FIELD_FT = 107;
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const AIRLINE_PREFIX: Record<string, string> = { united: "UAL", american: "AAL" };

// Contradictions in any part refuse the whole transmission, even after a go-around (plan 7.6).
const CONTRADICTION = /\b(?:disregard|not|don't|correction)\b/;
const CLEARED = /\bcleared\b/;
// A new instruction may start after a comma-less space: "turn left heading 180 descend and maintain 2000".
// "maintain" is not a split word, so "descend and maintain" and "climb and maintain" stay whole.
const SPLIT_BEFORE = / (?=(?:turn|fly|descend|climb|reduce|increase|make|report|cleared|go around|going around|extend|resume|follow)\b)/;

type Step = { ac: Aircraft; text?: string };
// followId is stored on the pattern (plan 8.6). The sim does not read it yet; see the report.
type PatternWithFollow = PatternState & { followId?: string };

function numOf(t: string): number | undefined {
  if (/^\d+$/.test(t)) return Number(t);
  return NUMBER_WORDS[t];
}

// "until fator", "until five mile final" (plan 7.2).
function untilOf(t: string): { fix: FixId } | { mileFinal: number } | null {
  const f = t.match(/^(fator|missi|lobic)$/);
  if (f) return { fix: f[1].toUpperCase() as FixId };
  const m = t.match(/^(\S+) mile final$/);
  const n = m ? numOf(m[1]) : undefined;
  return n !== undefined ? { mileFinal: n } : null;
}

// The approach phrases of plan 7.2 and 9.6. Only read when the aircraft is inbound.
function approachClauseOf(source: string): AirInstruction | null {
  // The runway is optional here: clauseOf has already stripped a trailing "runway 14".
  if (/^cleared (?:for (?:the )?)?ils(?: (?:runway )?(?:one four|14))?(?: approach)?$/.test(source)) return { kind: "cleared_ils", source };
  if (/^intercept the (?:runway 14 )?localizer$/.test(source)) return { kind: "intercept_localizer", source };
  if (/^(?:make|request) (?:a )?straight in(?: approach)?$/.test(source)) return { kind: "straight_in", runway: "14", source };
  if (/^(?:resume own navigation|proceed on course)$/.test(source)) return { kind: "resume_own", source };
  if (/^frequency change approved$/.test(source)) return { kind: "frequency_approved", source };
  if (source === "cancel approach clearance") return { kind: "cancel_approach", source };
  if (/^(?:execute )?missed approach$/.test(source)) return { kind: "missed_approach", source };
  const d = source.match(/^(?:cleared )?direct (fator|missi|lobic)$/);
  if (d) return { kind: "direct", fix: d[1].toUpperCase() as FixId, source };
  // "descend and maintain 2000 until established on the localizer" and its climb form, or just "maintain".
  const u = source.match(/^(?:(descend|climb) and )?maintain (\d+) until established(?: on the localizer)?$/);
  if (u) return { kind: "altitude", feet: Number(u[2]), verb: u[1] === "descend" ? "descend" : u[1] === "climb" ? "climb" : "maintain", untilEstablished: true, source };
  return null;
}

// One clause of a transmission. The text may still carry a leading or trailing "runway 14".
function clauseOf(text: string, approach: boolean): AirInstruction {
  const source = text.replace(/^runway 14 /, "").replace(/ runway 14$/, "");
  const as = (k: AirKind): AirInstruction => ({ ...k, source });
  if (approach) {
    const a = approachClauseOf(source);
    if (a) return a;
  }
  if (/^(?:go around|going around)$/.test(source)) return as({ kind: "go_around" });
  // Class D transitions. Whole phrases only, so "transition not approved" is never an approval.
  if (/^(?:(?:class (?:delta|d) |(?:east|west)bound )?transition(?: (?:east|west)bound)?(?: through the class (?:delta|d)(?: airspace)?)? approved|(?:cleared (?:to (?:enter|transition|cross)|into|through)|proceed through)(?: the)?(?: mcallen)?(?: class)? (?:delta|d)(?: airspace)?|cleared to transition)(?: (?:east|west)bound)?$/.test(source)) {
    return as({ kind: "transition", approved: true, bound: source.match(/\b(east|west)bound\b/)?.[1] });
  }
  if (/^remain outside(?: of)?(?: the)?(?: mcallen)?(?: class)? (?:delta|d)(?: airspace)?(?: and stand ?by)?$/.test(source)) return as({ kind: "transition", approved: false });
  if (source === "fly runway heading") return as({ kind: "runway_heading" });
  let m = source.match(/^(?:turn (left|right) |(left|right) )?(?:fly )?heading (\d+)$/);
  if (m) {
    // Three digits only: "heading 90" and "heading 0" are refused by the value check.
    return as({ kind: "heading", mag: m[3].length === 3 ? Number(m[3]) : NaN, turn: (m[1] ?? m[2]) as Side | undefined });
  }
  m = source.match(/^(climb and maintain|descend and maintain|climb to|descend to|maintain) (\d+)$/);
  if (m) {
    const verb = m[1].startsWith("climb") ? "climb" : m[1].startsWith("descend") ? "descend" : "maintain";
    return as({ kind: "altitude", feet: Number(m[2]), verb });
  }
  m = source.match(/^(reduce speed to|increase speed to) (\d+)(?: knots)?(?: until (.+))?$/) ?? source.match(/^(maintain) (\d+) knots(?: until (.+))?$/);
  if (m) {
    const until = m[3] === undefined ? undefined : untilOf(m[3]);
    if (m[3] !== undefined && !until) return as({ kind: "unknown" });
    const verb = m[1].startsWith("reduce") ? "reduce" : m[1].startsWith("increase") ? "increase" : "maintain";
    return as({ kind: "speed", value: Number(m[2]), verb, until: until ?? undefined });
  }
  if (source === "resume normal speed") return as({ kind: "speed", value: "normal", verb: "maintain" });

  // Traffic pattern (plan 8.5 to 8.7).
  if (source === "extend downwind" || source === "extend your downwind") return as({ kind: "extend_downwind" });
  // "runway 14" is stripped from the end of a clause, so "for" may be left dangling.
  m = source.match(/^(?:turn|make|enter) (?:a )?(left |right )?base(?: for)?$/);
  if (m) return as({ kind: "turn_base", side: m[1] ? (m[1].trim() as Side) : undefined });
  if (/^make (?:a )?short approach$/.test(source)) return as({ kind: "short_approach" });
  m = source.match(/^make (?:a )?(left|right) (360|270)(?: turns?)?$/);
  if (m) return as({ kind: "orbit", turn: m[1] as Side, degrees: Number(m[2]) as 270 | 360 });
  m = source.match(/^make (?:a )?(left|right) traffic$/);
  if (m) return as({ kind: "traffic_side", side: m[1] as Side });
  m = source.match(/^(left|right) closed traffic(?: approved)?$/);
  if (m) return as({ kind: "closed_traffic", side: m[1] as Side });
  // "closed traffic" with no side is left traffic, the default (plan 8.4).
  if (/^closed traffic(?: approved)?$/.test(source)) return as({ kind: "closed_traffic", side: "left" });
  // An airborne aircraft may ask to enter the downwind (plan 8.3). The runway suffix is already stripped by clauseOf.
  m = source.match(/^enter (left|right) downwind$/);
  if (m) return as({ kind: "closed_traffic", side: m[1] as Side });
  m = source.match(/^number (\w+)$/);
  if (m && numOf(m[1]) !== undefined) return as({ kind: "sequence", number: numOf(m[1])! });
  m = source.match(/^follow (.+)$/);
  if (m) return as({ kind: "follow", text: m[1] });
  m = source.match(/^report (.+)$/);
  if (m) return as({ kind: "report", position: m[1] });
  if (source === "continue") return as({ kind: "continue" });
  m = source.match(/^cleared (touch[ -]and[ -]go|stop[ -]and[ -]go|low approach|(?:for )?(?:the )?option)$/);
  if (m) {
    const word = m[1];
    const type: LandingType = /^touch/.test(word) ? "touch_and_go" : /^stop/.test(word) ? "stop_and_go" : /^low/.test(word) ? "low_approach" : "option";
    return as({ kind: "landing", type, runway: "14" });
  }
  if (/^(?:make this a |make it a )?full stop$/.test(source)) return as({ kind: "full_stop" });
  return as({ kind: "unknown" });
}

// The typed instructions in a transmission, or null when it is not one. `body` is the normalized words
// before stripInformation, so sequence numbers and traffic remarks are still there. `approach` is true for an
// inbound aircraft: the approach phrases are read, and "cleared" is not a contradiction unless a go-around is
// in the transmission.
export function parseAir(body: string, approach = false): AirInstruction[] | null {
  const s = body
    .replace(/^(?:mcallen )?(?:ground|tower|approach|departure), /, "")
    .replace(/^(?:good (?:morning|afternoon|evening|day)|hello|hi|hey), /, "")
    .replace(/\brunway 14, /g, "runway 14 ")
    .trim();
  if (!s || CONTRADICTION.test(s)) return null;
  const clauses = s
    .split(/,\s*(?:then\s+)?|\s+then\s+/)
    .flatMap((c) => c.split(SPLIT_BEFORE))
    .map((c) => c.trim())
    .filter((c) => c && c !== "runway 14");
  if (!clauses.length) return null;

  // A traffic remark is merged into the number before it: "number two, follow the 737".
  const parts: AirInstruction[] = [];
  for (const c of clauses.map((x) => clauseOf(x, approach))) {
    if (c.kind === "follow") {
      const last = parts[parts.length - 1];
      if (last?.kind === "sequence" && !last.follow) {
        parts[parts.length - 1] = { ...last, follow: { text: c.text }, source: `${last.source}, ${c.source}` };
        continue;
      }
    }
    parts.push(c);
  }

  // A go-around is only allowed first; a later part that is not understood is allowed only after it (plan 7.6).
  const goAt = parts.findIndex((p) => p.kind === "go_around");
  if (goAt > 0) return null;
  if (goAt >= 0 && CLEARED.test(s)) return null;
  if (goAt < 0 && parts.some((p) => p.kind === "unknown" || p.kind === "follow")) return null;

  // Two different headings, altitudes or speeds in one transmission conflict.
  const count = (k: AirKind["kind"]) => parts.filter((p) => p.kind === k).length;
  if (count("heading") > 1 || count("altitude") > 1 || count("speed") > 1) return null;
  if (count("runway_heading") > 1 || (count("runway_heading") && count("heading"))) return null;
  if (count("landing") > 1 || count("traffic_side") > 1 || count("closed_traffic") > 1) return null;
  return parts;
}

// Matches a traffic description to one flying aircraft other than `selfId`: a type ("737", "E175", "skyhawk"),
// or an airline ("united", "american"). Only the first word is used, so "737 three mile final" matches the 737.
export function matchTraffic(w: World, selfId: string, text: string): string[] {
  const key = text.toLowerCase().replace(/^the /, "").split(" ")[0];
  return Object.values(w.aircraft)
    .filter((a) => a.id !== selfId && FLYING_ALL.includes(a.phase))
    .filter((a) => {
      const prefix = AIRLINE_PREFIX[key];
      if (prefix) return a.callsign.startsWith(prefix);
      if (key === "skyhawk" || key === "cessna") return a.type.toLowerCase() === "c172";
      return /\d/.test(key) && a.type.toLowerCase().includes(key);
    })
    .map((a) => a.id);
}

// Why the controller's value cannot be flown, or null when it can (plan 7.4). Pure value checks.
export function refusal(ins: AirInstruction, ac: Aircraft): string | null {
  switch (ins.kind) {
    case "heading": {
      const mag = ins.mag === 0 ? 360 : ins.mag;
      return Number.isInteger(mag) && mag >= 1 && mag <= 360 ? null : "that heading is not valid";
    }
    case "altitude": {
      if (!(ins.feet >= 1500 && ins.feet <= 17000 && ins.feet % 100 === 0)) return "that altitude is not available";
      if (ac.phase === "inbound" && ins.verb !== "climb" && ins.feet < MIN_VECTOR_FT) return "minimum vectoring altitude is two thousand";
      // A climb must be above the aircraft, a descent below it (plan 9.6).
      const cur = Math.round(ac.altFt);
      if (!FLYING.includes(ac.phase)) return null;
      if (ins.verb === "climb" && ins.feet < cur) return `that altitude is below you, you are at ${altitudeSpoken(cur)}`;
      if (ins.verb === "descend" && ins.feet > cur) return `that altitude is above you, you are at ${altitudeSpoken(cur)}`;
      return null;
    }
    case "speed": {
      if (ins.value === "normal") return null;
      const light = perfFor(ac.type) === LIGHT_PERF;
      const [lo, hi] = light ? [60, 110] : [130, 250];
      const v = Number(ins.value);
      return v >= lo && v <= hi ? null : "that speed is not available for this aircraft";
    }
    case "unknown":
      return "that is not understood";
    case "cleared_ils":
      // On final the ILS clearance is an acknowledgement only; it never changes the landing clearance (plan 8.5).
      if (ac.phase === "final") return null;
      return approachRefusal(ins, ac);
    case "intercept_localizer":
    case "direct":
    case "cancel_approach":
    case "missed_approach":
      return approachRefusal(ins, ac);
    default:
      return null;
  }
}

// Approach instructions need an inbound aircraft. A clearance or intercept is refused once past MISSI unless
// the aircraft is established (plan 9.6). A cancel needs something to cancel.
function approachRefusal(ins: AirInstruction, ac: Aircraft): string | null {
  if (ac.phase !== "inbound") return "you are not inbound";
  const distM = THRESHOLD_U - xyToUV(ac.pos).u;
  if ((ins.kind === "cleared_ils" || ins.kind === "intercept_localizer") && distM < FIX_NM.MISSI * NM && !ac.flight?.established) {
    return "you are past MISSI";
  }
  if (ins.kind === "cancel_approach" && !ac.approachCleared && !ac.flight?.localizer) return "you have no approach clearance";
  return null;
}

// Whether the aircraft can do this instruction in its present phase (plan 9.6 and 8.3 to 8.7). Values are
// checked by refusal(). Returns the reason, or null.
function phaseRefusal(ins: AirInstruction, ac: Aircraft): string | null {
  const pat = ac.pattern;
  if (ac.phase === "transit" && !TRANSIT_KINDS.includes(ins.kind)) return "we are only crossing, not landing";
  switch (ins.kind) {
    case "transition": {
      const answer = answerTransit(ac, ins.approved);
      if ("reason" in answer) return answer.reason;
      // "Eastbound transition approved" to an aircraft that is going west is a mistake to point out.
      return ins.bound && ins.bound !== ac.transit!.to ? `we are ${ac.transit!.to}bound` : null;
    }
    case "heading":
    case "runway_heading":
    case "altitude":
    case "speed": {
      // Speed limits until a fix or mile final are not simulated (out of scope).
      if (ins.kind === "speed" && ins.until) return "fix" in ins.until ? "speed until fix is not simulated" : "speed until mile final is not simulated";
      if (FLYING.includes(ac.phase)) return null;
      if (ac.phase === "final") return ac.altFt - FIELD_FT < 1000 ? "on short final" : null;
      if (ac.phase === "pattern") return "you are in the traffic pattern";
      return "you are not airborne";
    }
    case "closed_traffic":
      if (GROUND_READY.includes(ac.phase) || ac.phase === "taxiing") return null;
      // An airborne aircraft within 15 NM of the field may join the closed traffic on downwind (plan 8.3). Jets too.
      if (ac.phase === "airborne") return Math.hypot(ac.pos.x, ac.pos.y) > CLOSED_TRAFFIC_NM * NM ? "you are too far from the airport for closed traffic" : null;
      if (ac.phase === "pattern") return "you are already in the traffic pattern";
      return "closed traffic is only approved before takeoff or within six miles of the field";
    case "traffic_side":
      if (GROUND_READY.includes(ac.phase)) return pat ? null : "closed traffic is not approved";
      if (ac.phase === "go_around" && pat) return null;
      if (ac.phase === "pattern") return pat && (pat.leg === "upwind" || pat.leg === "crosswind") ? null : "it is too late in the circuit to change the traffic";
      return "you are not in the traffic pattern";
    case "extend_downwind":
      if (ac.phase !== "pattern") return "you are not in the traffic pattern";
      return pat && (pat.leg === "crosswind" || pat.leg === "downwind") ? null : "it is too late to extend the downwind";
    case "turn_base":
      if (ac.phase === "inbound") return ins.side ? null : "turn base needs a side on approach";
      if (ac.phase === "airborne") return Math.hypot(ac.pos.x, ac.pos.y) > CLOSED_TRAFFIC_NM * NM ? "you are too far from the airport for a base entry" : null;
      if (ac.phase !== "pattern" || pat?.leg !== "downwind") return "you are not on downwind";
      return xyToUV(ac.pos).u > THRESHOLD_U ? "not yet abeam the numbers" : null;
    case "short_approach":
      if (ac.phase !== "pattern") return "you are not in the traffic pattern";
      return pat && (pat.leg === "upwind" || pat.leg === "crosswind" || pat.leg === "downwind") ? null : "it is too late for a short approach";
    case "straight_in":
      if (ac.phase === "airborne") return Math.hypot(ac.pos.x, ac.pos.y) > CLOSED_TRAFFIC_NM * NM ? "you are too far from the airport for a straight-in approach" : null;
      if (ac.phase === "inbound" || ac.phase === "final") return null;
      return ac.phase === "pattern" ? "you are in the traffic pattern" : "you are not airborne";
    case "orbit":
      if (ac.phase === "inbound" || (ac.phase === "pattern" && pat?.leg !== "final_turn")) return "orbits are not simulated yet";
      return "you are not in a position for an orbit";
    case "sequence":
      if (!ins.follow) return null;
      return ac.phase === "pattern" ? null : "you are not in the traffic pattern";
    case "continue":
      return ac.phase === "pattern" || ac.phase === "final" ? null : "you are not on final or in the pattern";
    case "landing": {
      // Jets decline touch-and-go, stop-and-go and the option (plan 8.7). Stop-and-go and low approach are not simulated.
      if (perfFor(ac.type) !== LIGHT_PERF && ins.type !== "low_approach") return "full stop";
      if (ins.type === "stop_and_go" || ins.type === "low_approach") return "that clearance is not simulated yet";
      const inPosition = ac.phase === "final" || (ac.phase === "pattern" && ["downwind", "base", "final_turn"].includes(pat?.leg ?? "")) || (ac.phase === "inbound" && ac.flight?.base !== undefined);
      if (!inPosition) return "you are not in position for that clearance";
      return ins.type === "touch_and_go" || ins.type === "option" ? (pat ? null : "you are not in the traffic pattern") : null;
    }
    case "full_stop":
      return ac.phase === "final" || ac.phase === "pattern" ? null : "you are not in the traffic pattern";
    default:
      return null;
  }
}

// Established on the final, or on the localizer (plan 9.6): a heading cancels the approach clearance.
function established(a: Aircraft): boolean {
  return a.phase === "final" || (a.phase === "inbound" && a.flight?.established === true);
}

// Inbound aircraft: the same instructions set the approach state that approach.ts flies from (plan 9.6).
// A new heading or a direct cancels a captured localizer; an approach clearance is kept and re-armed.
function applyInbound(a: Aircraft, ins: AirInstruction): Aircraft {
  const f: InboundFlight = a.flight ?? { calls: [] };
  const assigned = f.assigned ?? {};
  const withFlight = (patch: Partial<InboundFlight>, extra: Partial<Aircraft> = {}): Aircraft => ({ ...a, ...extra, flight: { ...f, ...patch } });
  const dropCapture = f.localizer === "captured" ? (a.approachCleared ? "armed" : undefined) : f.localizer;
  switch (ins.kind) {
    case "heading":
      return withFlight({ localizer: dropCapture, directTo: undefined, missed: false, base: undefined, baseTo: undefined, assigned: { ...assigned, headingDeg: magToTrue(ins.mag === 0 ? 360 : ins.mag), turn: ins.turn } });
    case "runway_heading":
      return withFlight({ localizer: dropCapture, directTo: undefined, missed: false, base: undefined, baseTo: undefined, assigned: { ...assigned, headingDeg: RUNWAY_HEADING, turn: undefined } });
    case "altitude":
      return withFlight({ assigned: { ...assigned, altFt: ins.feet } });
    case "speed":
      return withFlight({ assigned: { ...assigned, speedKt: ins.value === "normal" ? undefined : Number(ins.value) } });
    case "turn_base":
      return withFlight({ localizer: dropCapture, directTo: undefined, missed: false, base: ins.side, baseTo: ins.side ? baseLegPoint(ins.side, a.type) : undefined });
    case "landing":
      // Cleared to land from base (the pilot was told to fly the base leg) or on final; the approach itself still has to be flown.
      return { ...a, landingCleared: true, landingType: ins.type };
    case "direct":
      return withFlight({ localizer: dropCapture, directTo: ins.fix, missed: false, base: undefined, baseTo: undefined });
    case "cleared_ils":
    case "straight_in":
      return withFlight({ localizer: f.localizer === "captured" ? "captured" : "armed", missed: false }, { approachCleared: true });
    case "intercept_localizer":
      return withFlight({ localizer: f.localizer === "captured" ? "captured" : "armed" });
    case "cancel_approach":
      return withFlight({ localizer: undefined }, { approachCleared: false });
    case "missed_approach":
      return withFlight({ localizer: undefined, missed: true, directTo: "MISSI", assigned: { ...assigned, altFt: 2000 } }, { approachCleared: false });
    default:
      return a;
  }
}

// A heading given to an established aircraft cancels its approach clearance and returns it to inbound (plan 9.6).
function cancelForHeading(a: Aircraft, ins: AirInstruction): Step {
  const was = a.approachCleared === true || a.phase === "final";
  const n = applyInbound({ ...a, phase: "inbound" }, ins);
  const flight: InboundFlight = { ...n.flight!, localizer: undefined, established: a.phase === "final" ? false : n.flight?.established };
  return { ac: { ...n, phase: "inbound", approachCleared: false, flight }, text: was ? `${readbackOf(ins)}, approach clearance cancelled` : undefined };
}

// The aircraft's closed traffic: it joins the pattern on upwind at lift-off (sim reads ac.pattern for the side).
export function closedTraffic(a: Aircraft, side: Side): Aircraft {
  const pat: PatternState = a.pattern ?? { side, leg: "upwind", remaining: 0, reported: [] };
  return { ...a, wantsClosedTraffic: true, closedTrafficRequested: undefined, pattern: { ...pat, side } };
}

// Pattern, landing and traffic instructions (plan 8.3 to 8.7).
function applyPattern(a: Aircraft, ins: AirInstruction, w: World): Step {
  const pat = a.pattern;
  switch (ins.kind) {
    case "extend_downwind":
      return { ac: { ...a, pattern: { ...pat!, extend: true, holdBase: true } } };
    case "turn_base": {
      // Starts the base turn now and clears the extension and any followed traffic.
      const next: PatternWithFollow = { ...pat!, extend: false, holdBase: false, leg: "base" };
      delete next.followId;
      return { ac: { ...a, pattern: next }, text: `${pat!.side} base` };
    }
    case "short_approach":
      return { ac: { ...a, pattern: { ...pat!, short: true } } };
    case "traffic_side":
      return { ac: { ...a, pattern: { ...pat!, side: ins.side } } };
    case "closed_traffic":
      if (a.phase === "taxiing") {
        // Asked for before holding short: pending until the tower approves it, and read back as a request (plan 8.3).
        return { ac: { ...a, closedTrafficRequested: ins.side }, text: `${ins.side} closed traffic, requesting takeoff` };
      }
      if (a.phase === "airborne") {
        // Joins on the downwind. The sim changes the phase to pattern once it is within 6 NM with a pattern (world.ts).
        const joined: Aircraft = { ...a, wantsClosedTraffic: true, pattern: { side: ins.side, leg: "downwind", remaining: 0, reported: [] } };
        return { ac: joined, text: `entering ${ins.side} downwind runway one four` };
      }
      return { ac: closedTraffic(a, ins.side) };
    case "sequence": {
      if (!ins.follow) return { ac: a };
      const hits = matchTraffic(w, a.id, ins.follow.text);
      if (hits.length !== 1) return { ac: a, text: `number ${numberSpoken(ins.number)}, negative contact` };
      const next: PatternWithFollow = { ...pat!, followId: hits[0] };
      return { ac: { ...a, pattern: next }, text: `number ${numberSpoken(ins.number)}, traffic in sight` };
    }
    case "landing": {
      const touchy = ins.type === "touch_and_go" || ins.type === "option";
      const phrase = ins.type === "touch_and_go" ? "touch and go" : ins.type === "option" ? "the option" : ins.type.replace(/_/g, " ");
      return {
        ac: { ...a, landingCleared: true, landingType: ins.type, pattern: touchy && pat ? { ...pat, remaining: Math.max(pat.remaining, 1) } : pat },
        text: `runway one four, cleared ${phrase}`,
      };
    }
    case "full_stop": {
      const type = a.landingType === "touch_and_go" || a.landingType === "option" ? "land" : a.landingType;
      return { ac: { ...a, landingType: type, pattern: pat ? { ...pat, remaining: 0 } : pat } };
    }
    default:
      // report, continue and an information-only number: nothing changes
      return { ac: a };
  }
}

function applyOne(a: Aircraft, ins: AirInstruction, w: World): Step {
  if (ins.kind === "transition") {
    const answer = answerTransit(a, ins.approved);
    return { ac: "ac" in answer ? answer.ac : a };
  }
  // On approach a base turn is a vector to the base leg; in the pattern it starts the base turn.
  if ((ins.kind === "turn_base" || ins.kind === "landing" || ins.kind === "straight_in") && a.phase === "inbound") return { ac: applyInbound(a, ins) };
  // An airborne aircraft asked for a base leg or a straight-in joins the approach as an arrival (plan 9.5).
  if ((ins.kind === "turn_base" || ins.kind === "straight_in") && a.phase === "airborne") {
    const joined: Aircraft = { ...a, phase: "inbound", frequency: "approach", pattern: undefined, wantsClosedTraffic: undefined, target: undefined, approachCleared: false, flight: { calls: [] } };
    return { ac: applyInbound(joined, ins) };
  }
  if (ins.kind === "resume_own") {
    if (a.phase === "inbound" && a.flight) {
      const f = a.flight;
      return { ac: { ...a, flight: { ...f, assigned: undefined, directTo: undefined, base: undefined, baseTo: undefined } } };
    }
    return { ac: { ...a, target: undefined } };
  }
  if (ins.kind === "frequency_approved") return { ac: a, text: "frequency change approved" };
  if (ins.kind === "straight_in" && a.phase !== "inbound") return { ac: a, text: "straight in" };
  switch (ins.kind) {
    case "extend_downwind":
    case "turn_base":
    case "short_approach":
    case "traffic_side":
    case "closed_traffic":
    case "sequence":
    case "report":
    case "continue":
    case "landing":
    case "full_stop":
      return applyPattern(a, ins, w);
  }
  if ((ins.kind === "heading" || ins.kind === "runway_heading") && established(a)) return cancelForHeading(a, ins);
  if (a.phase === "inbound") return { ac: applyInbound(a, ins) };
  // On final the ILS clearance records the approach clearance and changes no landing clearance (plan 8.5).
  if (ins.kind === "cleared_ils" && a.phase === "final") return { ac: { ...a, approachCleared: true } };
  const t = a.target ?? {};
  switch (ins.kind) {
    case "heading":
      return { ac: { ...a, target: { ...t, headingDeg: magToTrue(ins.mag === 0 ? 360 : ins.mag), turn: ins.turn } } };
    case "runway_heading":
      return { ac: { ...a, target: { ...t, headingDeg: RUNWAY_HEADING, turn: undefined } } };
    case "altitude":
      return { ac: { ...a, target: { ...t, altFt: ins.feet } } };
    case "speed":
      return { ac: { ...a, target: { ...t, speedKt: ins.value === "normal" ? undefined : Number(ins.value) } } };
    default:
      return { ac: a };
  }
}

// Applies the instructions to one aircraft, all or nothing (plan 7.5). Each part is checked against the
// aircraft as changed so far. A refused part leaves the aircraft exactly as it was and the pilot says unable.
// A go-around at the start is always flown; later refused parts are reported as "Going around, unable ...".
export function applyAir(w: World, aircraftId: string, instructions: AirInstruction[], raw: string, position: Position): CommandResult {
  const ac = w.aircraft[aircraftId];
  let world = logRadio(w, { channel: position, from: LABEL[position], text: raw.trim() });
  const refuse = (reason: string): CommandResult => {
    const text = `Unable, ${reason}, ${ac.spoken}.`;
    return { world: logRadio(world, { channel: position, from: ac.callsign, text, aircraftId }), ok: false, message: text };
  };

  // "execute missed approach" on an aircraft that is not inbound is a go-around (plan 8.4, 9.6).
  const list: AirInstruction[] = instructions.map((ins) =>
    ins.kind === "missed_approach" && ac.phase !== "inbound" ? { kind: "go_around", source: ins.source } : ins,
  );
  const goFirst = list[0]?.kind === "go_around";
  let copy: Aircraft = { ...ac };
  const done: string[] = [];
  const unable: string[] = [];
  for (const ins of list) {
    if (ins.kind === "go_around") {
      const onBaseOrFinalTurn = copy.phase === "pattern" && (copy.pattern?.leg === "base" || copy.pattern?.leg === "final_turn");
      if (copy.phase !== "final" && !onBaseOrFinalTurn) return refuse("you are not on the final approach");
      copy = goAround(copy);
      done.push("going around");
      continue;
    }
    const reason = phaseRefusal(ins, copy) ?? refusal(ins, copy);
    if (reason) {
      if (!goFirst) return refuse(reason);
      unable.push(ins.source ?? readbackOf(ins));
      continue;
    }
    const step = applyOne(copy, ins, w);
    copy = step.ac;
    done.push(step.text ?? readbackOf(ins));
  }

  const text = goFirst && unable.length
    ? `Going around, unable ${unable.join(", ")}, ${ac.spoken}.`
    : `${done.join(", ").replace(/^./, (c) => c.toUpperCase())}, ${ac.spoken}.`;
  world = { ...world, aircraft: { ...world.aircraft, [aircraftId]: copy } };
  world = logRadio(world, { channel: position, from: ac.callsign, text, aircraftId });
  return { world, ok: true, message: text };
}
