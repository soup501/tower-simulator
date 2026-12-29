import { type Family, cap, whole } from "./shared";

// Phrases for all frequencies (catalog §5), plus the standalone information clauses from §4.
// Numbers may arrive as digits or as spoken digit words ("one four zero at niner"); both read the same.

const FREQ: Record<string, string> = { tower: "118.5", ground: "121.8", departure: "126.55", approach: "126.55" };
const POS = "(tower|ground|departure|approach)";
const FREQ_RE = String.raw`(\d{3}\.\d+)`;
const WORD: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", niner: "9" };
const DW = Object.keys(WORD).join("|");
const ALTW = `${DW}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|thousand|hundred`;
const NUMW = String.raw`(?:\d+|(?:${DW})(?: (?:${DW}))*)`;
const NATO = "alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|india|juliett?|kilo|lima|mike|november|oscar|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|x ?ray|yankee|zulu";

// Traffic description parts, built from known words only (no instruction words can fit).
const TYPE = String.raw`(?:(?:a|an|the) )?(?:cessna|skyhawk|piper|cirrus|citation|boeing|airbus|embraer|american|united|southwest|e\d{3}|a\d{3}|\d{3})(?: \d{3})?`;
const POSN = String.raw`(?:(?:on )?(?:(?:the )?(?:base|downwind|crosswind|final|runway|ramp|taxiway)|${NUMW} miles? final)|holding short)`;
const ALT = String.raw`(?:at |and )?(?:\d{3,5}|(?:${ALTW})(?: (?:${ALTW}))*)`;
const PART = `(?:(?:${TYPE})(?: ${POSN})?|${POSN}|${NUMW} o ?'?clock|${NUMW} miles?|(?:north|south|east|west)(?:east|west)?bound|${ALT})`;
const LIST = `${PART}(?:, ${PART})*`;

const digits = (s: string): string => s.split(" ").map((w) => WORD[w] ?? w).join("");
const fixed = (text: string) => (): string => text;

// "contact tower 118.5" -> "Contact Tower, 118.5". A frequency must belong to that position.
const contact = (verb: string) => (m: RegExpMatchArray): string | null => {
  const pos = m[1];
  const freq = m[2];
  if (freq !== undefined && Math.abs(Number(freq) - Number(FREQ[pos])) > 1e-9) return null;
  return `${verb} ${cap(pos)}${freq !== undefined ? `, ${FREQ[pos]}` : ""}`;
};

const wind = (m: RegExpMatchArray): string | null => {
  const dir = digits(m[1]);
  const spd = digits(m[2]);
  const gust = m[3] === undefined ? "" : digits(m[3]);
  if (!/^\d{3}$/.test(dir) || Number(dir) > 360 || !/^\d{1,3}$/.test(spd)) return null;
  if (gust && !/^\d{1,3}$/.test(gust)) return null;
  return `Wind ${dir} at ${spd}${gust ? ` gusts ${gust}` : ""}`;
};

const altimeter = (m: RegExpMatchArray): string | null => {
  const v = m[1].includes(".") ? m[1].replace(".", "") : digits(m[1]);
  return /^\d{4}$/.test(v) && Number(v) >= 2800 && Number(v) <= 3100 ? `Altimeter ${v}` : null;
};

export const FAMILIES: Family[] = [
  [new RegExp(String.raw`^contact (?:mcallen )?${POS}(?:,? ${FREQ_RE})?$`), contact("Contact")],
  [new RegExp(String.raw`^(?:switch|over) to ${POS}$`), contact("Contact")],
  [new RegExp(String.raw`^${POS} now(?:,? ${FREQ_RE})?$`), contact("Contact")],
  [new RegExp(String.raw`^monitor (?:mcallen )?${POS}(?:,? ${FREQ_RE})?$`), contact("Monitor")],
  [/^remain this frequency$|^stay with me$|^stay on this frequency$/, fixed("Remain this frequency")],
  [/^frequency change approved$|^change to advisory frequency approved$/, fixed("Frequency change approved")],
  [new RegExp(String.raw`^stand ?by(?:, (${NUMW}) minutes?)?$`), (m) => (m[1] ? `Stand by, ${digits(m[1])} minutes` : "Stand by")],
  [/^(?:roger|copy|copied)$/, fixed("Roger")],
  [/^approved as requested$/, fixed("Approved as requested")],
  [/^(?:unable(?:, (?!.*\b(?:not|dont|never|cleared|cross|taxi|line up|disregard)\b)(.+))?|negative)$/, (m) => (m[1] ? `Unable, ${m[1]}` : "Unable")],
  [/^(?:say again(?: all after (\w+))?|repeat your last)$/, (m) => (m[1] ? `Say again all after ${m[1]}` : "Say again")],
  [/^read back (hold(?: short)? instructions|the clearance)$/, (m) => (m[1].startsWith("hold") ? "Read back hold instructions" : "Read back the clearance")],
  [/^(?:readback correct|that is correct)$/, fixed("Readback correct")],
  [/^(?:verify|confirm) (runway (?:14|18|32|36)|clearance|position|squawk|speed)$/, (m) => cap(`verify ${m[1]}`)],
  [/^(?:say|advise) intentions$|^what are your intentions$/, fixed("Say intentions")],
  [/^(?:say position|what'?s your position)$/, fixed("Say position")],
  [/^(?:how do you hear me|radio check)$/, fixed("How do you hear me?")],
  [new RegExp(String.raw`^information (${NATO}) current(?:, advise when you have (${NATO}))?$`), (m) => `Information ${cap(m[1])} current${m[2] ? `, advise when you have ${cap(m[2])}` : ""}`],
  [new RegExp(String.raw`^verify you have information (${NATO})$`), (m) => `Verify you have information ${cap(m[1])}`],
  [new RegExp(String.raw`^wind (?:check )?(${NUMW}) at (${NUMW})(?: gusts (${NUMW}))?$`), wind],
  [/^wind calm$/, fixed("Wind calm")],
  [new RegExp(String.raw`^(?:mcallen )?altimeter (\d{2}\.\d{2}|${NUMW})$`), altimeter],
  [new RegExp(String.raw`^traffic(?:, ${LIST})?$`), whole],
  [/^traffic holding in position$|^traffic will depart prior to your arrival$/, whole],
  [/^traffic no (?:factor|longer observed)$/, fixed("Traffic no factor")],
  [/^report traffic in sight$/, whole],
  [/^do you have it in sight$/, fixed("Do you have it in sight?")],
  [new RegExp(String.raw`^caution wake turbulence(?:, (?:departing )?${LIST})?$`), whole],
  [new RegExp(String.raw`^number ${NUMW}(?:, (?:following|follow) ${LIST})?$`), whole],
  [/^(?:expect|anticipate|plan on|plan) (runway (?:14|18|32|36)|ils runway (?:14|32) approach)$/, (m) => `Expect ${m[1].replace("ils", "ILS")}`],
  [/^disregard(?:, that was for another aircraft)?$/, whole],
];
