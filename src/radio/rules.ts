// Strict phrasing rules. A transmission is understood only when the WHOLE sentence matches a known
// form. Anything else (unknown names, negations, conditionals) is unclear and changes nothing.
// Three outcomes: "ok" (standard phraseology the engine applies), "recognized" (standard phraseology
// the game does not simulate yet: understood, nothing issued), and "advisory" (an expectation).
import { parseRoute, splitCross, taxiwayName } from "./taxiways";
import { spokenNumbers } from "./spoken";
import { callsignIn } from "./callsigns";
import { recognize } from "./recognized";
import { parseAir, type AirInstruction } from "./air";
import { readbackOf } from "./readback";

export type ParseResult =
  | { status: "ok"; command: string; callsign: string | null; closed?: "left" | "right" }
  | { status: "advisory"; callsign: string | null }
  | { status: "recognized"; callsign: string | null; phrase: string }
  | { status: "air"; callsign: string | null; instructions: AirInstruction[]; phrase: string }
  | { status: "unclear" };

const RUNWAY_WORDS: [RegExp, string][] = [
  [/\bfourteen\b|\bone four\b/g, "14"],
  [/\beighteen\b|\bone eight\b/g, "18"],
  [/\bthirty two\b|\bthree two\b/g, "32"],
  [/\bthirty six\b|\bthree six\b/g, "36"],
];

// Runways that exist at KMFE, and the two that can be crossed.
const RUNWAY = "(14|18|32|36)";
const CROSSING_RUNWAY = "(18|36)";

// Lowercase, no punctuation (decimal points kept), numbers and runway words as digits, callsign
// taken from the front, or from the back when it comes last.
export function normalize(raw: string): { callsign: string | null; body: string } {
  let s = raw
    .toLowerCase()
    .replace(/(\d)\.(\d)/g, "$1@$2")
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[.!?]/g, "")
    .replace(/@/g, ".")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  s = s.replace(/\brwy\b/g, "runway").replace(/\btaxiway /g, "").replace(/\bplan runway /g, "expect runway ");
  s = spokenNumbers(s);

  let callsign: string | null = null;
  const front = callsignIn(s);
  if (front) {
    callsign = front.id;
    s = front.rest;
  }
  if (!callsign) {
    // "runway 14, cleared to land, American 2448": the callsign may come last.
    const cut = s.lastIndexOf(", ");
    if (cut > 0) {
      const hit = callsignIn(s.slice(cut + 2).trim());
      if (hit && hit.rest === "") {
        callsign = hit.id;
        s = s.slice(0, cut);
      }
    }
  }
  for (const [re, digits] of RUNWAY_WORDS) s = s.replace(re, digits);
  return { callsign, body: s.replace(/\s*,\s*/g, ", ").trim() };
}

// Remarks change nothing about the instruction, so they are removed before matching. A remark may run on for several
// words, but never over an instruction: "due to traffic hold short of runway 18" is not a remark.
const REMARKS = [
  /(?<!^expect .*) due to [^,]*$/,
  /^wind [^,]*, /,
  /(?<=^go around), you appear.*$/,
  /, caution wake turbulence(?:, departing [^,]*)?$/,
  /, traffic.*$/,
  /, (?:wind|altimeter|no delay|without delay|not in sight|equipment standing by)[^,]*/g,
  /^number (?:one|two|three|\d)(?: following [^,]*)?, /,
  /, number (?:one|two|three|\d)(?: following [^,]*)?/g,
];
const INSTRUCTION = /\b(?:cleared|cross|line up|taxi|hold (?:short|position)|go around|turn|climb|descend|maintain|contact|squawk|expect|cancel|disregard|correction|don't|not(?! in sight))\b/;

function stripInformation(body: string): string {
  const s = body
    .replace(/^(?:mcallen )?(?:ground|tower|approach|departure), /, "")
    .replace(/^(?:good (?:morning|afternoon|evening|day)|hello|hi|hey), /, "")
    .replace(/\btake off\b/g, "takeoff")
    .replace(/cleared for immediate takeoff/g, "cleared for takeoff")
    .replace(/ full length\b/g, "")
    .replace(/(?<!^taxi) (?:without|no) delay$/, "")
    .replace(/^cleared to taxi to /, "taxi to ")
    .replace(/^runway (\d\d),? taxi via /, "taxi to runway $1 via ")
    .replace(/^at (.+?), cross runway (\d\d)$/, "cross runway $2 at $1")
    .replace(/^cleared to cross /, "cross ")
    .replace(/^you(?:'re| are) /, "");
  return REMARKS.reduce((text, remark) => text.replace(remark, (said) => (INSTRUCTION.test(said) ? said : "")), s);
}

// "runway 14, cleared to land" means the same as "cleared to land runway 14".
function reorderRunway(body: string): string {
  const m = body.match(/^runway (\d\d),? (line up and wait|cleared for takeoff|cleared to land)$/);
  return m ? `${m[2]} runway ${m[1]}` : body;
}

// "left closed traffic approved" with a takeoff clearance: the takeoff is a string command, the closed traffic
// is carried alongside it and set on the aircraft by interpret().
const CLOSED = /(?:^|, )(?:(?:make|request) )?(left|right) closed traffic(?: approved)?(?=, |$)/;

function parseCore(raw: string): ParseResult {
  const { callsign, body: spoken0 } = normalize(raw);
  const closedMatch = spoken0.match(CLOSED);
  const closed = closedMatch ? (closedMatch[1] as "left" | "right") : undefined;
  const spoken = closedMatch ? spoken0.replace(CLOSED, "").replace(/^, /, "").trim() : spoken0;
  if (closed && !spoken) {
    return { status: "air", callsign, instructions: [{ kind: "closed_traffic", side: closed, source: `${closed} closed traffic` }], phrase: `${closed} closed traffic` };
  }
  const body = reorderRunway(stripInformation(spoken));
  const withCallsign = (cmd: string) => (callsign ? `${callsign}, ${cmd}` : cmd);
  const ok = (cmd: string): ParseResult => ({ status: "ok", callsign, command: withCallsign(cmd), ...(closed ? { closed } : {}) });
  const unclear: ParseResult = { status: "unclear" };

  let m = body.match(new RegExp(`^(?:(?:cleared to|you can|you're cleared to) push(?: now)?|(?:pushback|push|start and push|push and start|push back and start) approved)(?:, expect runway ${RUNWAY})?$`));
  if (m) return ok("push and start approved");

  // Taxi that stops short of a taxiway. Understood, but the engine cannot stop there yet, so nothing is issued.
  m = body.match(/^taxi to runway (14|18|32|36) via (.+), hold short (?:of )?([a-z0-9 ]+)$/);
  if (m && !m[3].startsWith("runway")) {
    const sc = splitCross(m[2]);
    const t = taxiwayName(m[3]);
    if (!sc || sc.cross || !t) return unclear;
    return { status: "recognized", callsign, phrase: `Taxi to runway ${m[1]} via ${sc.route.join(", ")}, hold short of ${t}` };
  }

  // Taxi to a hold, optionally with one named crossing and a hold short.
  m = body.match(new RegExp(`^taxi to runway ${RUNWAY} via (.+?)(?:, cross runway ${CROSSING_RUNWAY}(?: at ([a-z0-9 ]+))?)?(?:, hold short(?: of)? runway ${RUNWAY}(?: at ([a-z0-9 ]+))?)?$`));
  if (m) {
    const [, rw, viaText, crossRw, crossAt, holdRw, holdAt] = m;
    if (holdAt !== undefined && !taxiwayName(holdAt)) return unclear;
    const line = `hold short runway ${holdRw ?? rw}${holdAt ? ` at ${taxiwayName(holdAt)}` : ""}`;
    const sc = splitCross(viaText);
    if (!sc || sc.cross) return unclear;
    const route = sc.route;
    let cross = "";
    if (crossRw) {
      const at = crossAt === undefined ? null : taxiwayName(crossAt);
      if (crossAt !== undefined && (!at || !["C1", "C2", "D"].includes(at))) return unclear;
      cross = `, cross runway ${crossRw}${at ? ` at ${at}` : ""}`;
    }
    if (holdRw && holdRw !== rw) {
      // "Hold short of runway 18" on the way: the aircraft stops there until it is cleared to cross.
      if (!cross && ["18", "36"].includes(holdRw)) return ok(`taxi to runway ${rw} via ${route.join(", ")}, ${line}`);
      // Understood, but no taxiway crosses the other runway.
      return { status: "recognized", callsign, phrase: `Taxi to runway ${rw} via ${route.join(", ")}${cross}, hold short runway ${holdRw}` };
    }
    return ok(`taxi to runway ${rw} via ${route.join(", ")}${cross}, ${line}`);
  }

  // G-HOLDSHORT: said by itself.
  m = body.match(new RegExp(`^hold short(?: of)? runway ${RUNWAY}(?: at ([a-z0-9 ]+))?$`));
  if (m) {
    const at = m[2] === undefined ? null : taxiwayName(m[2]);
    return m[2] !== undefined && !at ? unclear : ok(`hold short runway ${m[1]}${at ? ` at ${at}` : ""}`);
  }

  m = body.match(new RegExp(`^cross runway ${CROSSING_RUNWAY}(?: at ([a-z0-9 ]+))?$`));
  if (m) {
    const at = m[2] === undefined ? null : taxiwayName(m[2]);
    if (m[2] !== undefined && (!at || !["C1", "C2", "D"].includes(at))) return unclear;
    return ok(`cross runway ${m[1]}${at ? ` at ${at}` : ""}`);
  }

  m = body.match(new RegExp(`^(line up and wait|cleared for takeoff|cleared to land) runway ${RUNWAY}$`));
  if (m) return ok(`${m[1]} runway ${m[2]}`);

  if (/^(?:hold position|hold your position|stop|stop there|stop taxi)$/.test(body)) return ok("hold position");
  if (/^(?:continue taxi|continue taxiing|resume taxi)$/.test(body)) return ok("continue taxiing");
  if (/^hold for [a-z]+(?: [a-z]+){0,3}$/.test(body)) return ok("hold position");
  if (/^taxi without delay$/.test(body)) return ok("taxi without delay");
  if (/^(?:hold your push|hold push|hold at the gate|stop your push)$/.test(body)) return ok("hold push");
  if (/^approved as requested$/.test(body)) return ok("approved as requested");
  // A-MISSED: a missed approach is a go-around.
  if (/^(?:execute )?missed approach$/.test(body)) return ok("go around");
  // T-STRAIGHT: the aircraft is already on the straight-in final, so this only acknowledges.
  // "turn base" is not here: it is a pattern instruction in air.ts (plan 8.5), refused before abeam the numbers.
  if (/^make straight in(?: runway 14)?$/.test(body)) return ok("make straight in runway 14");
  // G-RWYCHANGE: a new runway and route, while taxiing.
  const rwch = body.match(/^change to runway (14|18|32|36), taxi via (.+)$/);
  if (rwch && parseRoute(rwch[2])) return ok(`change to runway ${rwch[1]}, taxi via ${parseRoute(rwch[2])!.join(", ")}`);
  // G-TAXIPLACE: from the runway to the gate or ramp.
  // General aviation: the flight school stand. "GA", "general aviation", and "ramp" all mean it here.
  const ga = body.match(/^taxi to (?:the )?(?:(?:general aviation|ga) (?:parking|ramp)|flight school|ramp) via (.+?)(?:, (cross|hold short)(?: of)? runway (18|36)(?: at ([a-z0-9 ]+))?)?$/);
  if (ga && parseRoute(ga[1]) && (ga[4] === undefined || taxiwayName(ga[4]))) {
    const line = ga[2] ? `, ${ga[2]} runway ${ga[3]}${ga[4] ? ` at ${taxiwayName(ga[4])}` : ""}` : "";
    return ok(`taxi to flight school via ${parseRoute(ga[1])!.join(", ")}${line}`);
  }
  const numbered = body.match(/^taxi to gate (1|2|3|4|5|6|one|two|three|four|five|six) via (.+)$/);
  if (numbered && parseRoute(numbered[2])) {
    const n = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6" }[numbered[1]] ?? numbered[1];
    return ok(`taxi to gate ${n} via ${parseRoute(numbered[2])!.join(", ")}`);
  }
  const gate = body.match(/^taxi to (?:the )?(?:gate|parking|ramp) via (.+)$/);
  if (gate && parseRoute(gate[1])) return ok(`taxi to gate via ${parseRoute(gate[1])!.join(", ")}`);
  if (body === "cancel landing clearance") return ok("cancel landing clearance");
  if (/^(?:continue holding|keep holding|hold in position)$/.test(body)) return ok("continue holding");
  if (body === "start approved") return ok("start approved");
  // G-REROUTE: a new route to the same hold, while taxiing. Only the route is given.
  const reroute = body.match(/^(?:revised taxi, |change your route, )?(?:taxi )?via (.+)$/);
  if (reroute && parseRoute(reroute[1])) return ok(`taxi via ${parseRoute(reroute[1])!.join(", ")}`);
  // C-CONTACT: "contact tower", "contact McAllen Tower 118.5", "contact tower, 118.5". The name prefix and
  // the frequency are understood and dropped; the engine only needs the position.
  const contact = body.match(/^contact (?:mcallen )?(ground|tower|approach)(?:,? \d{3}\.\d{1,3})?$/);
  if (contact) return ok(`contact ${contact[1]}`);
  // C-CONTACT departure: the frequency (126.55) is understood and dropped, as for the other positions.
  const contactDeparture = body.match(/^contact departure(?:,? \d{3}\.\d{1,3})?$/);
  if (contactDeparture) return ok("contact departure");

  if (/^(?:stop, )?cancel takeoff clearance$/.test(body) || /^abort takeoff$/.test(body)) return ok("cancel takeoff clearance");
  if (/^go around$|^going around$/.test(body)) return ok("go around");

  if (new RegExp(`^expect runway ${RUNWAY}$`).test(body)) return { status: "advisory", callsign };

  // T-LAHSO: a landing clearance with a hold short is refused whole, never reduced to a plain clearance.
  if (/cleared to land/.test(body) && /hold short/.test(body)) return unclear;

  // Typed airborne instructions (air.ts). Two or more parts are an air result here. A single part stays
  // recognized, and interpret() applies it when the aircraft is flying.
  if (!raw.includes("?")) {
    const parts = parseAir(spoken);
    if (parts && parts.length > 1 && !closed) {
      const text = parts.map(readbackOf).join(", ");
      return { status: "air", callsign, instructions: parts, phrase: text.charAt(0).toUpperCase() + text.slice(1) };
    }
  }

  const phrase = recognize(body);
  if (phrase) return { status: "recognized", callsign, phrase };

  return unclear;
}

export function parseStandard(raw: string): ParseResult {
  const r = parseCore(raw);
  // A question grants nothing. It may still be a recognized request for information.
  if (raw.includes("?") && (r.status === "ok" || r.status === "advisory")) return { status: "unclear" };
  return r;
}
