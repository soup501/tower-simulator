// Reads a freely worded command as one the game already accepts (freeform-commands-plan.md, sections 5 to 7).
// "you can push and start, plan on one four" becomes "pushback approved, expect runway 14".
//
//   words.ts        typed text -> plain words                        (stage 1)
//   callsigns.ts    who is meant                                     (stage 2)
//   PARTS           words -> parts, in any order, no word left over  (stage 3)
//   COMMANDS        parts -> one accepted command                    (stage 4)
//
// Nothing here changes an aircraft. The result is a standard sentence, and interpret.ts sends it through the same strict
// rules and game checks as a typed one. To accept another wording, add it to its line in PARTS.
import type { Aircraft, World } from "../sim/world";
import { INACTIVE } from "../sim/safety";
import { findEdge, HOLD_FOR_RUNWAY } from "../airport/kmfe";
import { tidy, tidyWord, spelled, slips, BASIC_WORDS, NEGATIONS, CONDITIONS, ADVICE } from "./words";
import { hearCallsign, displayName, CALLSIGN_WORDS } from "./callsigns";
import { KNOWN_TAXIWAYS, CROSSING_AT } from "./taxiways";

const RUNWAYS = ["14", "18", "32", "36"];
const ARRIVAL_RUNWAY = "14";
const FREQUENCY: Record<string, string> = { tower: "118.5", ground: "121.8", departure: "126.55", approach: "126.55" };

// ----------------------------------------------------------------------------------------------------- the parts

// Wordings are written as: word | word      one or the other
//                          (this | that)    one of these
//                          [this | that]    one of these, or nothing
//                          <runway>         a value, see VALUES
// Upper-case names in ${} are wordings used in several places.
const AIRSPACE = "[the | our | my | your] [mcallen] ([class] delta [airspace] | class delta | airspace)";
const MODEL = "737 | 738 | 739 | 747 | 757 | 767 | 777 | 787 | 319 | 320 | 321 | a319 | a320 | a321 | b737 | b738 | e135 | e145 | e170 | e175 | e190 | crj | c172 | 172 | 182";
const CRAFT = `(cessna | skyhawk | piper | cirrus | citation | boeing | airbus | embraer | learjet | helicopter | jet | airliner | aircraft | airplane | plane | arrival | departure | ${MODEL}) [${MODEL}] | (american | united | southwest) [<number>] [${MODEL}]`;
const FINAL = "[on | at] [a | the] [short | long] [<number>] [miles] final";
const ASKED = "(transition | request | permission | entry | crossing)";
const DIRECTION = "northbound | southbound | eastbound | westbound | north | south | east | west | northeast | northwest | southeast | southwest";

// Only C1, C2 and D lead across a runway, so a bare name after the runway is the crossing only for those.
const CROSSING_POINT = "(at | on | via) [taxiway] <taxiway> | <crossing>";

// What other traffic is doing. It never holds an instruction word, so it cannot hide one.
const TRAFFIC = [
  `[a | an | the | another | your | other] ${`(${CRAFT})`}`,
  `${FINAL} | <number> miles [out | away | ahead | (${DIRECTION})] | <number> oclock [position] | ${DIRECTION}`,
  "on [the | a] [left | right] (base | downwind | crosswind | upwind) | on [the] (runway | ramp | taxiway | field) | on <runway>",
  "holding [in position | position | short [of <runway>]] | (departing | landing | arriving | crossing | inbound | outbound | rolling | taxiing | exiting) [<runway> | [the] runway]",
  "behind you | ahead [of you] | in front of you | (to | on | off) your (left | right) | in sight | not in sight | no factor | no longer observed | [at] <altitude> [feet]",
  "will (depart | land | hold | be departing) [(prior to | before | ahead of) (your arrival | you)]",
].join(" | ");

const REASON = "[the | your | other] [crossing | landing | departing | arriving | inbound | outbound | departure | arrival] traffic | wake [turbulence] | spacing | sequence | sequencing | separation | weather";

// Kind of part, and its wordings. "a+b" gives two parts at once.
// An order ("push", "cross runway 18", "land runway 14") is an instruction by itself. The part "noun" marks a wording
// that only names the action ("crossing runway 18", "for takeoff", "to land"): it needs a word of permission as well.
const PARTS: [string, string][] = [
  // Words that carry no instruction
  ["filler", "please | thanks | thank you | ok | alright | uh | um | er | sir | maam | hey | hi | hello | roger | copy | affirm | affirmative | yes | yeah | the | and | then | also | now | so | well | over | attention | instead | sure | certainly | of course | got it | understood | great | perfect | sorry | no (problem | worries) | (hi | hello | hey) there | just | captain | folks | guys | kindly | again | all good | for you | you are next | [i] (repeat | say again)"],
  ["filler", "[on | along] (the | your) way [there | back | over] | on the way"],
  ["filler", "good (morning | afternoon | evening | day | night) | have a (good | safe | nice | great) (day | one | flight | night | trip) | safe (flight | travels) | fly safe | enjoy (your | the) flight | welcome [back] [to mcallen] | see you | so long | bye [bye] | goodbye | good (bye | luck) | cheers | take care"],
  ["filler", "(thanks | thank you) for (waiting | holding | your (patience | help)) | sorry (for | about) the (wait | delay) | (nice | good | great) (landing | job) | today | for now | at this time | at the moment | i (want | need) you to | (i would | id) like you to"],
  ["filler", "[this is] mcallen (ground | tower | approach | departure) | this is (ground | tower | approach | departure) | ground | tower"],
  ["info", "wind [is] [from] <number> [degrees] at <number> [knots] [(gusts | gusting) [to] <number> [knots]] | wind [is] calm | calm wind"],
  ["info", "[mcallen] altimeter [is] <number> | information <taxiway> [is] [current]"],
  ["info", `[your | there is] [(${DIRECTION})] traffic [ahead [of you]] [is] [<traffic>] | caution wake turbulence [from | for | behind] [<traffic>] | equipment [is] standing by | not in sight | [at | from] [the] full length`],
  ["info", "(it | everything | [the] runway | <runway> | traffic) is (clear | cleared) | all (clear | cleared)"],
  ["info", `(due to | because of | for) (${REASON}) [<traffic>] | (due to | because of) <traffic>`],
  ["info", "i will call [your | the] base [turn]"],
  ["info", `[you are] radar (contact | identified) [<number> miles (${DIRECTION}) of [the] (field | airport | mcallen)]`],
  // Where the aircraft is, and what a turn is for. Both are said around instructions, and are none themselves.
  ["place", `[you are] [now] <number> miles (from | (${DIRECTION}) of) [the] (<fix> | field | airport | runway | mcallen)`],
  ["vectors", "(vector | vectors) [to | for] [the] ([<runway>] (ils | localizer | final) [approach] [course] [[to | for] <runway>] [final] [approach [course]] | <runway> | approach | traffic | spacing | sequence | sequencing | separation | weather)"],
  // The pilot does this without being told.
  ["call_ready", "(advise | call | report | say | let me know | give (me | us) a call) [me | us | ground | tower] [back] [when | once] [you are] ready [(to | for) [the] (taxi | departure | takeoff)] | (contact | monitor) [the] (tower | ground) (when | once) [you are] ready [(to | for) [the] (taxi | departure | takeoff)] | call [me | us | ground] for [the | your] taxi [clearance]"],
  ["call_clear", `(advise | call | report | say | let me know) [me | us | ground | tower | approach] [back] [when | once] [you are] (clear | cleared | leaving | out | outside) [of] [${AIRSPACE} | [the] runway | <runway>]`],

  // Permission, and words that go with an instruction. After "next" an instruction must follow: "cleared to" alone says nothing.
  ["approved", "[you are | is | are] (approved | granted | authorized) [to | for] | (i | we) (approve | authorize)"],
  ["cleared", "[you are] cleared | go ahead"],
  ["cleared+next", "[you are] cleared (to | for) | you (can | may) [now] | go ahead (and | with) | [you are] (good | ok | set | all set | free | welcome) to | [you are] all (clear | cleared) (to | for) | feel free to | [you are] [a] go for | you have [the | your | my] (permission | clearance | approval) (to | for)"],
  ["permission", "[the | your] (permission | clearance | request) [to | for]"],
  ["requested", "[your] request [is] (approved | granted) | (approved | proceed) as requested | [i | we] approve [the | your] request"],
  ["discretion", "at (your | pilots) discretion | when ready | when you are ready | whenever you are ready"],
  ["expedite", "[with] (no | without | minimum) delay | expedite | immediately | immediate | quickly | promptly | right away | right now | faster | hurry [up] | speed it up"],
  ["runway", "[for | on | onto | to | at | from | use | using | toward | towards | up to | down to | all the way [up | down] to | to get to] [the] <runway> [[is] (in use | active)] [[for] departure] | (runway in use | active runway) [is] <runway>"],
  ["expect", "[you (can | may | should | will)] (expect | expecting | plan | planning | anticipate) [on | for] [departure | departing] [from | on] <runway> [for (departure | takeoff)] | <runway> [is] expected"],
  ["expect_approach", "expect [the | an | your] [(vector | vectors) [to | for] [the]] [<runway>] (ils | visual | localizer) [approach] [[to | for] <runway>] [approach]"],
  ["departure_runway", "[your] departure [runway] [is | will be] <runway>"],
  ["expect", "(it | that | you) will be [departing | using | going | leaving | taking off] [from | on | off | out of] <runway> | it is <runway> | [the | your] runway (is | will be) <runway> | [you are] departing [from | on] <runway>"],

  // At the gate
  ["push", "(push | pushback) [now]"],
  ["push+noun", "(to | your | the) (push | pushback | pushing [back]) [now] | pushing [back] [now]"],
  ["push+cleared", "(begin | commence | start) [your | the] (push | pushback | pushing [back]) | (proceed | continue) with [your | the] (push | pushback)"],
  ["from_gate", "(from | off) [the | your] (gate | stand) [[number] <gate>]"],
  ["push_direction", `(face | facing | tail | nose) [to] [the] (${DIRECTION})`],
  ["start", "[to] start [up] [your | the] [engine] | engine start [up]"],
  ["hold_push", "(hold | stop | cancel | abort) [the | your] (push | pushback | pushing [back]) [clearance] | (hold | stay | remain | wait) at [the | your] (gate | stand) [[number] <gate>]"],

  // Taxi
  ["expedite+taxi", "expedite [your | the] (taxi | taxiing)"],
  ["taxi", "(taxi | proceed) [back | out] [to] | (begin | commence | start) [your | the] (taxi | taxiing) [to] | (go | get | head | move | drive | make your way) [back | over | out | up | down] to | back to"],
  ["to_hold", "[to] [the] (holding (point | position) | hold short line) [of | for]"],
  ["route+via", "(via | on | using | use | by | along | through | take | follow | up | down | by way of) <route>"],
  ["route", "<route>"],
  ["reroute", "(new | revised | amended) (route | taxi | taxi route) [is] | (change | amend) your (route | taxi) [to] | reroute"],
  ["change_runway", "(change | switch) [now] to <runway> | (change | switch) runway to <runway> | runway change [to] <runway> | new <runway>"],
  ["some_runway", "[to | for | on | onto] [the] (runway | active)"],
  ["gate", "[to | for | into] [the | your] (gate | stand) [number] <gate> | (park | parking) (at | on | in) (gate | stand) [number] <gate> | your (gate | stand) (is | will be) [gate] [number] <gate>"],
  ["some_gate", "[to] [the | your] (gate | parking | terminal)"],
  ["school", "[to] [the] ([flight] school | (ga | general aviation) (ramp | parking) | ramp)"],
  ["cross", `(cross [over] | (go | taxi | proceed | head) across) [the] <runway> [${CROSSING_POINT}] | at [taxiway] <taxiway> cross <runway> | <runway> cross [${CROSSING_POINT}] | cross ${CROSSING_POINT} [on] <runway>`],
  ["cross+noun", `(crossing | to cross | across) [the] <runway> [${CROSSING_POINT}]`],
  ["cross_only", `cross [the | that | this] [runway] [${CROSSING_POINT}]`],
  ["cross_only+noun", `([your] crossing | to cross) [the | that | this] [runway] [${CROSSING_POINT}]`],
  ["hold_short", "[and] [to] (hold | [continue | keep | remain] holding) short [of | at | for] [[the] <runway> [(at | on) [taxiway] <taxiway>] | [taxiway] <taxiway> | the runway]"],
  ["hold", "(hold | stop | halt) [your] [position | taxi | taxiing] | (hold | stop | wait | stay) [it] [right] (there | here | where you are) | hold it | wait | hold on | stay put | (do not | dont) move | cancel [your | the] taxi [clearance]"],
  ["keep_holding", "(continue | keep | remain) (hold | holding) [position | in position] | (continue | keep on) to hold | hold in position"],
  ["continue_taxi", "(continue | resume) [your | the] (taxi | taxiing) | keep (taxiing | moving | rolling) | (continue | start | get) moving [again] | get going | move along | resume"],
  ["go", "you can (go | move) [now | again] | off you go"],
  ["until", "until [i | we] (advised | advise | further notice | further advised | call you | call you back) | i will (call | advise) you [back]"],

  // Runway
  ["line_up", "line up [and (wait | hold)] [in position] [on] | line up [on] <runway> and (wait | hold) [there] | line up wait | (enter | (taxi | get | pull | move | roll | go) (on | onto)) [the] <runway> and (wait | hold) [there]"],
  ["takeoff", "[immediate] takeoff [on | from] | depart [on | from] | (start | begin) [your | the] takeoff [roll] [on | from]"],
  ["takeoff+noun", "(to | for) [an] [immediate] takeoff [on | from] | for [an] [immediate] departure [on | from] | to depart [on | from]"],
  ["takeoff+cleared", "you have [the | your] takeoff clearance"],
  ["land", "land [on]"],
  ["land+noun", "to land [on] | [for] landing [on]"],
  ["land+cleared", "you have [the | your] landing clearance"],
  ["closed", "[make | with | fly] [<side>] closed traffic | closed traffic <side> | (remain | stay) in the [traffic] pattern"],
  ["cancel_takeoff", "(cancel | abort | reject | stop | discontinue) [the | your | that] takeoff [clearance | roll] | takeoff [clearance] [is] cancelled"],
  ["cancel_landing", "cancel [the | your | that] (landing clearance | clearance to land) | landing clearance [is] cancelled"],
  ["some_cancel", "cancel [the | your | that] [landing | clearance]"],
  ["abort", "abort | reject"],
  ["go_around", "[execute | do | make | perform] [a | the] (go [back] around | go round | going around | ga) | (do not | dont) land [and] go around | (abort | discontinue | abandon) [the | your] (landing | approach) | break off [the | your] approach | pull up"],

  // In the air
  ["contact", "(contact | call | switch [over | back] [to] | change [over | back] to | change frequency to | go [over | back] to | over to | back to | (talk | speak) to | check in with | switch [your] frequency to) [mcallen] [the] <station> [control] [frequency] [[on | at] [<frequency>] | now] | <station> (now | [on | at] <frequency>)"],
  ["heading", "[turn | come | go | fly] [to the] <side> [turn] [to | onto] [a | the] heading [of | to] <heading> [degrees] | [turn | come | go] [to the] <side> [turn] [to | onto] <heading_bare> [degrees]"],
  ["heading", "[make | start | take] [a] <side> [turn] [to | onto] [a] [heading] [of] <heading_bare> [degrees] | [make | start] [a] <side> turn [to | onto] [a] heading [of] <heading> [degrees]"],
  ["heading", "[fly | turn | turn to | steer | new] [a | the | your] heading [of | to | is] <heading> [degrees] [<side> turn] | (change | set) [your] heading to <heading> [degrees] | steer <heading_bare> [degrees]"],
  ["turn", "[turn | come | go] [to the] <side> [turn] | [make | start] [a] <side> turn | turn [to]"],
  ["bad_heading", "[turn | come | go] <side> [turn] [to] <number> [degrees] | [turn | come | go] [<side>] [to] heading [of] <number>"],
  ["runway_heading", "[fly | maintain | continue [on] | stay on | keep] [the] runway heading"],
  ["climb", "(climb | go up) [now] [up] [to | and maintain | maintain | to and maintain | and climb to] <altitude> [feet] [and maintain] | [go | come | get | (take | bring) it] [back] up to <altitude> [feet] [and maintain] | (start | begin) [your | the] climb [up] to <altitude> [feet] | (increase | raise) [your] altitude to <altitude> [feet] | (keep climbing | continue [your] (climb | climbing)) [up] [to] <altitude> [feet]"],
  ["descend", "(descend | descent) [now] [down] [to | and maintain | maintain | to and maintain] <altitude> [feet] [and maintain] | [go | come | drop | get | (take | bring) it] [back] down to <altitude> [feet] [and maintain] | (start | begin) [your | the] descent [down] to <altitude> [feet] | (decrease | reduce | lower) [your] altitude to <altitude> [feet] | (keep descending | continue [your] (descent | descending)) [down] [to] <altitude> [feet] | (drop | lower) to <altitude> [feet]"],
  ["maintain", "maintain [altitude | at] <altitude> [feet] | (stay | remain | level [off | out]) at <altitude> [feet] | go to <altitude> [feet] | [new] altitude [of | is] <altitude> [feet] | stop [your | the] (climb | descent) at <altitude> [feet]"],
  ["maintain+discretion", "(climb | descend) at (your | pilots) discretion [to | and maintain | maintain] <altitude> [feet]"],
  ["no_altitude", "(climb | descend) [to | and maintain | maintain] [<number>]"],
  ["established", "until [you are] (established [on [the] (localizer | ils | approach | final [approach course])] | (on | joining | intercepting) [the] (localizer | ils | final [approach course]))"],
  ["slow", "(reduce | decrease | slow [down]) [your | it] [speed] [down] [to] <speed> [knots] | bring (it | [your | the] speed) [back] down to <speed> [knots]"],
  ["fast", "(increase | accelerate | speed up) [your] [speed] [to] <speed> [knots] | speed it up to <speed> [knots] | bring (it | [your | the] speed) [back] up to <speed> [knots]"],
  ["speed", "[maintain | fly | keep | hold | set] [a | your] speed [of | at | to] <speed> [knots] | [maintain | fly | keep | do] [at] <speed> knots"],
  ["bare_number", "(maintain | fly) <number>"],
  ["normal_speed", "[resume | maintain] [your] normal speed"],
  ["direct", "[proceed | fly | go | turn | head] direct [to] <fix> | (proceed | go | fly | head) (to | for | toward | towards) <fix>"],
  ["localizer", "[to] (intercept | join | capture | track | get on) [the] ([<runway>] localizer | ils)"],
  ["ils", "[do | fly | take | make | execute] [the | an] [straight in] ils [approach] | [the | your] approach"],
  ["straight_in", "[make | fly | do] [a] straight in [approach | landing]"],
  ["cancel_approach", "cancel [the | your | that] (ils [approach] | approach) [clearance] | approach [clearance] [is] cancelled"],
  ["missed", "[execute | fly | go | perform | make] [the | a | your] [published] missed [approach]"],
  ["own_navigation", "[resume] [your] own navigation | [proceed | resume] on course"],
  ["change_frequency", "[advisory] frequency change | change frequency | change to advisory [frequency]"],

  // Traffic pattern
  ["downwind", "[enter | join | make | fly | turn] [a | the | your] <side> downwind [leg] [for]"],
  ["base", "[enter | join | make | fly | turn | proceed] [a | the | your] <side> base [leg | turn] [for] | (enter | join | make | turn | start | begin) [a | the | your] base [leg | turn] [for] | [your] base [turn] [now]"],
  ["extend", "extend | (extend | continue | stay on | remain on | keep flying | keep going) [on] [the | your] downwind [leg] | (fly | go) [a (little | bit)] (further | farther | longer) [out]"],
  ["short_approach", "[make | fly | do] [a] short approach"],
  ["traffic_side", "[make | fly | with] <side> traffic"],
  ["touch_and_go", "[for | a | for a] touch and go"],
  ["stop_and_go", "[for | a | for a] stop and go"],
  ["low_approach", "[for | a | for a] low (approach | pass)"],
  ["option", "[for] [the] option"],
  ["full_stop", "[this time] [make] [this | it | that | this one | that one] [be | will be] [a | to a] full stop [landing | only] [this time]"],
  ["sequence", "[you are] number <number> [to land | for landing | for departure | for takeoff | in line] [(following | follow | behind | after) <traffic>]"],
  ["report", "report <position>"],
  ["continue", "continue [inbound] | keep coming | keep going | carry on"],
  ["continue_approach", "continue [the | your] approach"],

  // Class D crossing
  ["transition", `[your | the] [${AIRSPACE}] transition [(through | across | of | into) ${AIRSPACE} | ${AIRSPACE}] | (into | through | across) ${AIRSPACE} | [your | the] ((crossing | entry) (through | across | of | into | to) ${AIRSPACE} | ${AIRSPACE} (crossing | entry))`],
  ["transition+cleared", `(enter | cross | transit) [through] ${AIRSPACE} | (enter | cross | transit | go | pass | fly | come | proceed) [<bound>] (into | through | across) ${AIRSPACE}`],
  ["enter", "enter | [your | the] entry | [to] transit | through"],
  ["enter+cleared", "(go | pass | fly) through | come [on] (in | through)"],
  ["bound", "[to] [go | fly | head | proceed | continue] <bound>"],
  ["at_altitude", "at <altitude> [feet]"],
  ["outside", `(remain | stay | hold | keep | wait) (outside | clear | cleared | out) [[of] ${AIRSPACE}] [and (standby | wait | hold)] | avoid ${AIRSPACE} | (go | fly) around ${AIRSPACE}`],
  ["denied", `[your | the] [${ASKED}] [is] (denied | refused | disapproved | not (approved | granted | available | possible)) | unable [to approve] [${ASKED} | your ${ASKED} | that | it] | [i | we] (cannot | cant) approve (that | it | this | [your | the] ${ASKED}) | negative | no [${ASKED}] | not (yet | now | right now) | (do not | dont) (enter | cross | transit | come in) [${AIRSPACE}] | you (cannot | cant | may not) (enter | cross | transit | (come | go) (in | through)) [${AIRSPACE}] [right now | now | yet]`],
];

const POSITION = `midfield [left | right] [downwind] | abeam | [left | right] (downwind | base | crosswind) | ${FINAL} | established [on the localizer] | turning (base | final) | (fator | missi | lobic) | [the] (field | airport | traffic | runway) in sight`;

// An instruction to stop may end in a reason in any words ("there is a truck ahead"), as long as none of them could be
// an instruction, a condition or a place to hold.
const REMARK_START = new Set("because for due too there that is you the a an another traffic company i we runway aircraft airplane plane someone vehicle vehicles truck car tug people person workers debris object wildlife animal animals bird birds dog dogs deer coyote emergency".split(" "));
// "Do not cross, there is a lot of traffic" gives a reason. "Do not cross the ramp" is about something else.
const REASON_START = new Set(["because", "there", "traffic", "too", "i", "we"]);
const NOT_IN_REMARK = new Set([...NEGATIONS, ...CONDITIONS, ...ADVICE, ...`cleared clear approved authorized cross taxi land takeoff depart line push pushback
start hold short turn left right heading climb descend maintain contact call switch report direct intercept join enter extend follow continue resume reduce increase speed slow cancel
cancelled abort disregard correction via proceed expedite squawk ident transition number gate go going around instead or but except unable clearance knots feet base downwind published pattern radial fator missi lobic outside airspace`.split(/\s+/)]);

const HARMLESS_IN_REMARK = new Set(["behind you", "right now", "right here", "right there", "right in", "right ahead", "right behind", "right next"]);

// ------------------------------------------------------------------------------------------- matching the wordings

type Values = Partial<Record<"runway" | "taxiway" | "gate" | "heading" | "altitude" | "speed" | "number" | "side" | "bound" | "fix" | "station" | "traffic" | "position" | "frequency" | "start", string>> & { route?: string[] };
interface Part extends Values { kind: string }
type Hit = [end: number, values: Values];
type Node = string | { value: string } | { options: Node[][]; optional: boolean };

// Every word the mapper knows. compile() adds the words of the wordings.
export const WORDS = new Set<string>([...BASIC_WORDS, ...CALLSIGN_WORDS, "left", "right", "fator", "missi", "lobic", "tower", "ground", "departure", "approach", "taxiway", "runway"]);

// Turns a wording into the choices it stands for, and learns its words.
function compile(wording: string): Node[][] {
  const tokens = wording.match(/<\w+>|\w+|[[\]()|]/g)!;
  let i = 0;
  const choices = (): Node[][] => {
    const all: Node[][] = [[]];
    for (; i < tokens.length && !/[\])]/.test(tokens[i]); i++) {
      const t = tokens[i];
      const here = all[all.length - 1];
      if (t === "|") all.push([]);
      else if (t === "[" || t === "(") {
        i++;
        here.push({ options: choices(), optional: t === "[" });
      } else if (t[0] === "<") here.push({ value: t.slice(1, -1) });
      else {
        WORDS.add(t);
        here.push(...spelled(t).map(tidyWord));
      }
    }
    return all;
  };
  return choices();
}

// Two values are only stricter ways to read another one.
const STORED_AS: Record<string, string> = { heading_bare: "heading", crossing: "taxiway" };

// Every place where these nodes can end, reading from each of `hits`.
function follow(nodes: Node[], words: string[], hits: Hit[]): Hit[] {
  for (const node of nodes) {
    hits = hits.flatMap(([i, v]): Hit[] => {
      if (typeof node === "string") return words[i] === node ? [[i + 1, v]] : [];
      if ("value" in node) return VALUES[node.value](words, i).map(([end, x]) => [end, { ...v, [STORED_AS[node.value] ?? node.value]: x }]);
      const inside = node.options.flatMap((o) => follow(o, words, [[i, v]]));
      return node.optional ? [...inside, [i, v]] : inside;
    });
    if (!hits.length) break;
  }
  return hits;
}

// A number may be typed or spoken in pieces ("1 4", "1 80"): every way to join the digits from here on.
function digits(words: string[], i: number): [end: number, number: string][] {
  const found: [number, string][] = [];
  let said = "";
  for (let k = i; k < words.length && /^\d+$/.test(words[k]) && said.length + words[k].length <= 5; k++) {
    said += words[k];
    found.push([k + 1, said]);
  }
  return found;
}
const isTaxiway = (w: string | undefined): boolean => /^[a-z]\d?$/.test(w ?? "");
const oneOf = (...list: string[]) => (words: string[], i: number): [number, string][] => (list.includes(words[i]) ? [[i + 1, words[i]]] : []);
const phrase = (wording: string, more = false) => {
  const options = compile(wording);
  return (words: string[], i: number): [number, string][] => {
    const ends = new Set<number>();
    const read = (from: number) => {
      for (const [end] of options.flatMap((o) => follow(o, words, [[from, {}]]))) {
        if (end === from || ends.has(end)) continue;
        ends.add(end);
        if (more) read(end);
      }
    };
    read(i);
    return [...ends].map((end) => [end, words.slice(i, end).join(" ")]);
  };
};

const WAY = phrase("eastbound | westbound | [to the] (east | west) | [from] [the] (east to [the] west | west to [the] east)");

const VALUES: Record<string, (words: string[], i: number) => [number, string | string[]][]> = {
  // Any runway number after the word "runway", so that "runway 15" gets its own reply. Alone, only the real ones.
  runway: (w, i) => (w[i] === "runway" ? digits(w, i + 1).filter(([, n]) => n.length <= 2) : digits(w, i).filter(([, n]) => RUNWAYS.includes(n))),
  taxiway: (w, i) => (isTaxiway(w[i]) ? [[i + 1, w[i].toUpperCase()]] : []),
  route: (w, i) => {
    const names: string[] = [];
    const found: [number, string[]][] = [];
    for (let k = i; k < w.length; k++) {
      if (names.length) while (["and", "then", "to", "on", "onto"].includes(w[k])) k++;
      if (w[k] === "taxiway") k++;
      if (!isTaxiway(w[k])) break;
      const name = w[k].toUpperCase();
      if (names[names.length - 1] !== name) names.push(name);
      found.push([k + 1, [...names]]);
    }
    return found;
  },
  crossing: (w, i) => (CROSSING_AT.includes((w[i] ?? "").toUpperCase()) ? [[i + 1, w[i].toUpperCase()]] : []),
  gate: (w, i) => digits(w, i).filter(([, n]) => n.length <= 2),
  // "heading 90" can only be 090, but "heading 18" may be 180 with a digit missing.
  heading: (w, i) => digits(w, i).flatMap(([end, n]): [number, string][] => (n.length === 3 ? [[end, n]] : n.length === 2 && Number(n) > 36 ? [[end, `0${n}`]] : [])),
  heading_bare: (w, i) => digits(w, i).filter(([, n]) => n.length === 3 && Number(n) <= 360),
  altitude: (w, i) => digits(w, i).filter(([, n]) => Number(n) >= 1000),
  speed: (w, i) => digits(w, i).filter(([, n]) => n.length >= 2 && n.length <= 3),
  number: (w, i) => (/^\d+\.\d+$/.test(w[i] ?? "") ? [[i + 1, w[i]]] : digits(w, i)),
  side: oneOf("left", "right"),
  fix: oneOf("fator", "missi", "lobic"),
  // "westbound", "to the west", "from east to west"
  bound: (w, i) => WAY(w, i).map(([end, said]) => [end, /(east|west)(?:bound)?$/.exec(said)![1]]),
  station: oneOf("tower", "ground", "departure", "approach"),
  // "118.5", or "point eight" for ground
  frequency: (w, i) => (/^\d{3}\.\d+$/.test(w[i] ?? "") ? [[i + 1, w[i]]] : w[i] === "point" && /^\d+$/.test(w[i + 1] ?? "") ? [[i + 2, `121.${w[i + 1]}`]] : []),
  traffic: phrase(TRAFFIC, true),
  position: phrase(POSITION),
};

// The words a wording can begin with, so that it is only tried where one of them stands. "*" is any word: it begins with a value.
const canBeEmpty = (nodes: Node[]): boolean => nodes.every((n) => typeof n !== "string" && "options" in n && (n.optional || n.options.some(canBeEmpty)));
function beginnings(nodes: Node[]): string[] {
  const found: string[] = [];
  for (const node of nodes) {
    if (typeof node === "string") return [...found, node];
    if ("value" in node) return [...found, "*"];
    found.push(...node.options.flatMap(beginnings));
    if (!canBeEmpty([node])) break;
  }
  return found;
}
const WORDINGS = PARTS.map(([kinds, wording]) => ({ kinds: kinds.split("+"), options: compile(wording).map((nodes) => ({ nodes, first: new Set(beginnings(nodes)) })) }));
// These say that something is missing, so any complete reading of the same words is better.
const INCOMPLETE = ["turn", "bad_heading", "no_altitude", "bare_number", "cross_only", "some_gate", "some_runway", "some_cancel", "noun"];

// Every shortest way to cover all the words with parts, or the place where that stops being possible.
function cover(words: string[], remarks: boolean): { ways: Part[][] } | { stuckAt: number } {
  const n = words.length;
  type Tile = { end: number; parts: Part[]; cost: number };
  const tiles: Tile[][] = words.map((_, i) => {
    const seen = new Map<string, Tile>();
    for (const { kinds, options } of WORDINGS) {
      for (const [end, values] of options.flatMap((o) => (o.first.has(words[i]) || o.first.has("*") ? follow(o.nodes, words, [[i, {}]]) : []))) {
        if (end === i) continue;
        const parts = kinds.map((kind) => ({ kind, ...values }));
        seen.set(`${end} ${JSON.stringify(parts)}`, { end, parts, cost: kinds.some((k) => INCOMPLETE.includes(k)) ? 1.1 : 1 });
      }
    }
    // The remark is a last resort, so it costs more than any reading of the same words. Known words before it ("for now")
    // are worth more than a longer remark, but not one that only cuts "traffic" off "traffic is heavy".
    if (remarks && i > 0 && REMARK_START.has(words[i]) && !words.slice(i).some((w, k) => NOT_IN_REMARK.has(w) && !HARMLESS_IN_REMARK.has(`${w} ${words[i + k + 1]}`))) {
      seen.set("remark", { end: n, parts: [{ kind: "remark", start: words[i] }], cost: 100 + 0.7 * (n - i) });
    }
    return [...seen.values()];
  });

  const least: number[] = Array(n + 1).fill(Infinity);
  least[n] = 0;
  for (let i = n - 1; i >= 0; i--) for (const t of tiles[i]) least[i] = Math.min(least[i], t.cost + least[t.end]);
  if (least[0] === Infinity) {
    const reached = new Set([0]);
    for (let i = 0; i < n; i++) if (reached.has(i)) for (const t of tiles[i]) reached.add(t.end);
    return { stuckAt: Math.max(...reached) };
  }
  const ways = new Map<string, Part[]>();
  const walk = (i: number, parts: Part[]) => {
    if (i === n) {
      ways.set(JSON.stringify(parts), parts);
      return;
    }
    for (const t of tiles[i]) if (ways.size < 50 && Math.abs(t.cost + least[t.end] - least[i]) < 0.01) walk(t.end, [...parts, ...t.parts.filter((p) => p.kind !== "filler" && p.kind !== "info")]);
  };
  walk(0, []);
  return { ways: [...ways.values()] };
}

// ---------------------------------------------------------------------------------------------------- the commands

// What is wrong with a command, and the same command said in full, if that is known.
class Fault { constructor(readonly text: string, readonly example?: string) {} }
const fault = (text: string, example?: string) => new Fault(text, example);
const runwayMissing = (example?: string) => fault("the runway is missing", example);
const ROUTE_MISSING = fault("the taxi route is missing");
const NOTHING_SAID = fault("there is no instruction in it");
const NOTHING_CLEARED = fault("say what is cleared");
const NEGATED = fault("a negated instruction is never issued");
const ADVISORY = fault("an expectation is not an instruction");
const CONTRADICTION = fault("these instructions contradict each other");

// The parts that say which runway an instruction is about.
const RUNWAY_OF = ["runway", "expect", "departure_runway", "line_up", "localizer", "vectors"];

// The parts of one transmission, by kind.
class Found {
  constructor(readonly parts: Part[], readonly ac?: Aircraft) {}
  get phase(): string { return this.ac?.phase ?? ""; }
  has(...kinds: string[]): boolean { return this.parts.some((p) => kinds.includes(p.kind)); }
  get(kind: string): Part | undefined { return this.parts.find((p) => p.kind === kind); }
  get permitted(): boolean { return this.has("approved", "cleared", "requested"); }
  // The action was only named, and nobody gave permission for it.
  get onlyNamed(): boolean { return this.has("noun") && !this.permitted; }
  // The runway the instruction is about. Runways inside a crossing or a hold short belong to those.
  get runway(): string | undefined { return this.parts.find((p) => p.runway && RUNWAY_OF.includes(p.kind))?.runway; }
  // The taxi route. It may be given in pieces: "via C2, cross runway 18, then C and A".
  get taxiways(): string[] {
    const names = this.parts.filter((p) => p.kind === "route").flatMap((p) => p.route!);
    return names.filter((name, i) => name !== names[i - 1]);
  }
  get route(): string | undefined { return this.taxiways.join(", ") || undefined; }
  // The runway and the taxiways that were said are still ahead on the route the aircraft has.
  get onItsRoute(): boolean {
    const { path = [], routeNames = [] } = this.ac ?? {};
    let from = 0;
    return (!this.runway || path.includes(HOLD_FOR_RUNWAY[this.runway])) && this.taxiways.every((name) => (from = routeNames.indexOf(name, from) + 1) > 0);
  }
  // The free words at the end, if there are any, give a reason.
  get reasoned(): boolean { return REASON_START.has(this.get("remark")?.start ?? "because"); }
  // The way an aircraft crosses the Class D.
  get bound(): string | undefined { return this.parts.find((p) => p.bound)?.bound; }
  get crossing(): string {
    const c = this.get("cross");
    return c ? `, cross runway ${c.runway}${c.taxiway ? ` at ${c.taxiway}` : ""}` : "";
  }
}

interface Command {
  any: string;       // at least one of these parts
  with?: string;     // these may be there as well; any other part rules the command out
  say: (f: Found) => string | Fault;
}

const OUTSIDE = "remain outside the class delta";
const HOLDING = ["crossing_hold", "holding_short", "ready_for_departure", "lined_up"];
const IN_THE_AIR = ["airborne", "go_around", "inbound", "pattern", "final", "transit"];
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const notCleared = (example?: string) => fault('it does not say "cleared" or "approved"', example);
// The gate in "push off gate 3" must be the gate it is at.
const otherGate = (f: Found, kind: string) => {
  const gate = f.get(kind)?.gate;
  return gate && f.phase === "parked" && f.ac!.node !== `G${gate}` ? fault(`it is not at gate ${gate}`) : undefined;
};

const COMMANDS: Command[] = [
  { any: "push", with: "noun start approved cleared requested runway expect departure_runway discretion expedite from_gate call_ready push_direction", say: (f) => {
    if (f.has("push_direction")) return fault("the direction of a push is not simulated");
    return otherGate(f, "from_gate") ?? (f.onlyNamed ? notCleared() : `pushback approved${f.runway ? `, expect runway ${f.runway}` : ""}`);
  } },
  { any: "start", with: "approved cleared requested discretion expedite call_ready", say: () => "start approved" },
  { any: "approved requested", with: "cleared runway expect departure_runway", say: (f) => {
    if (!f.runway) return "approved as requested";
    return f.phase === "parked" && !f.has("cleared") ? `pushback approved, expect runway ${f.runway}` : fault("say what is approved");
  } },
  { any: "hold_push", with: "hold expedite remark until", say: (f) => otherGate(f, "hold_push") ?? "hold push" },

  { any: "taxi route reroute", with: "via runway to_hold hold_short cross noun approved cleared expedite call_ready continue continue_taxi", say: (f) => {
    const { route, crossing } = f;
    // "Cross runway 18, then taxi to runway 14 via C and A": at the crossing it has that route already.
    if (f.phase === "crossing_hold" && crossing && !f.onlyNamed) {
      return f.onItsRoute ? crossing.slice(2) : fault("it cannot get a new route while it holds short of a runway", crossing.slice(2));
    }
    const short = f.get("hold_short");
    const runway = f.runway ?? short?.runway;
    // "Taxi" is enough to let a held aircraft go on.
    if (f.ac?.held && f.parts.every((p) => p.kind === "taxi")) return "continue taxiing";
    if (!f.has("taxi", "via", "reroute")) return fault(`say what to do on taxiway ${route}`);
    if (!route) return IN_THE_AIR.includes(f.phase) ? NOTHING_SAID : ROUTE_MISSING;
    if (f.phase === "vacated" && !runway) return fault("say where to taxi to");
    if (!runway) return f.phase === "taxiing" && !short && !crossing ? `taxi via ${route}` : runwayMissing(`taxi to runway ${ARRIVAL_RUNWAY} via ${route}`);
    // A hold short of anything else is passed on as it was said: the strict rules know it and say it is not simulated.
    const until = !short || (!short.taxiway && (short.runway ?? runway) === runway) ? ""
      : short.runway ? `, hold short runway ${short.runway}${short.taxiway ? ` at ${short.taxiway}` : ""}` : `, hold short of ${short.taxiway}`;
    if (f.phase === "taxiing" && !until && !crossing) return `change to runway ${runway}, taxi via ${route}`;
    return `taxi to runway ${runway} via ${route}${crossing}${until}`;
  } },
  { any: "change_runway", with: "taxi route via expedite", say: (f) => (f.route ? `change to runway ${f.get("change_runway")!.runway}, taxi via ${f.route}` : ROUTE_MISSING) },
  { any: "change_runway", with: "land noun approved cleared runway", say: () => fault("a new runway for landing is not simulated") },
  { any: "gate some_gate school", with: "taxi continue route via cross hold_short noun approved cleared expedite", say: (f) => {
    // The light aircraft park at the flight school.
    const school = f.has("school") || (f.has("some_gate") && f.ac?.type === "C172");
    const place = f.has("gate") ? `gate ${f.get("gate")!.gate}` : school ? "flight school" : "gate";
    if (!f.route) return fault(ROUTE_MISSING.text, school ? undefined : `taxi to ${place} via A, D`);
    const taxi = `taxi to ${place} via ${f.route}`;
    const short = f.get("hold_short");
    if (short && f.crossing) return CONTRADICTION;
    if (short?.runway) return school ? `${taxi}, hold short runway ${short.runway}${short.taxiway ? ` at ${short.taxiway}` : ""}` : fault(`runway ${short.runway} is not on the way to the gate`, taxi);
    if (short) return fault("holding short is only simulated at a runway", taxi);
    return f.crossing && !school ? fault(`runway ${f.get("cross")!.runway} is not on the way to the gate`, taxi) : taxi + f.crossing;
  } },
  { any: "expedite", with: "taxi", say: () => "taxi without delay" },
  { any: "cross", with: "noun approved cleared expedite continue continue_taxi runway", say: (f) => {
    const crossing = f.crossing.slice(2);
    if (f.onlyNamed) return notCleared(crossing);
    if (f.runway && !f.has("continue", "continue_taxi")) return fault(`say what to do at runway ${f.runway}`, crossing);
    return f.onItsRoute ? crossing : fault(`it is not taxiing to runway ${f.runway}`, crossing);
  } },
  { any: "cross_only", with: "noun runway approved cleared requested expedite", say: (f) => {
    const at = f.get("cross_only")!.taxiway;
    if (!f.runway) return runwayMissing();
    const crossing = `cross runway ${f.runway}${at ? ` at ${at}` : ""}`;
    return f.onlyNamed ? notCleared(crossing) : crossing;
  } },
  { any: "hold_short", say: (f) => {
    const { runway, taxiway } = f.get("hold_short")!;
    // It may be holding short of that runway already.
    const here = f.phase === "crossing_hold" ? ["18", "36"] : ["holding_short", "ready_for_departure"].includes(f.phase) ? RUNWAYS.filter((r) => HOLD_FOR_RUNWAY[r] === f.ac!.node) : [];
    if (runway ? here.includes(runway) : here.length && !taxiway) return "continue holding";
    return runway ? `hold short of runway ${runway}${taxiway ? ` at ${taxiway}` : ""}` : taxiway ? `hold short ${taxiway}` : fault("say what to hold short of");
  } },

  // "stop" and "hold" stop whatever the aircraft is doing.
  { any: "hold", with: "expedite remark until", say: (f) =>
    f.phase === "transit" ? OUTSIDE : f.phase === "pushing" ? "hold push" : f.phase === "rolling" ? "cancel takeoff clearance" : HOLDING.includes(f.phase) ? "continue holding" : "hold position" },
  { any: "keep_holding", with: "remark until", say: (f) => (f.phase === "transit" ? OUTSIDE : "continue holding") },
  { any: "continue_taxi", with: "runway approved cleared expedite", say: (f) =>
    f.onItsRoute ? "continue taxiing" : fault(`it is not taxiing to runway ${f.runway}`) },
  { any: "continue go", with: "approved cleared expedite", say: (f) => (["taxiing", "crossing_hold", "vacated"].includes(f.phase) ? "continue taxiing" : "continue") },

  { any: "line_up", with: "runway approved cleared expedite sequence", say: (f) => (f.runway ? `line up and wait runway ${f.runway}` : runwayMissing(`line up and wait runway ${ARRIVAL_RUNWAY}`)) },
  { any: "takeoff", with: "noun runway approved cleared expedite sequence closed traffic_side", say: (f) => {
    const clearance = `cleared for takeoff runway ${f.runway ?? ARRIVAL_RUNWAY}`;
    if (!f.runway) return runwayMissing(clearance);
    if (f.onlyNamed) return notCleared(clearance);
    const circuit = f.get("closed") ?? f.get("traffic_side");
    return `${clearance}${circuit ? `, ${circuit.side ?? "left"} closed traffic approved` : ""}`;
  } },
  // "Cleared for departure runway 14". Without "cleared" it only says which runway to expect.
  { any: "departure_runway", with: "cleared expedite", say: (f) => (f.has("cleared") ? `cleared for takeoff runway ${f.runway}` : ADVISORY) },
  { any: "land", with: "noun runway approved cleared sequence call_clear", say: (f) => {
    const clearance = `cleared to land runway ${f.runway ?? ARRIVAL_RUNWAY}`;
    return !f.runway ? runwayMissing(clearance) : f.onlyNamed ? notCleared(clearance) : clearance;
  } },
  { any: "cancel_takeoff", with: "hold abort expedite remark", say: () => "cancel takeoff clearance" },
  { any: "abort", with: "hold expedite remark", say: (f) => (f.phase === "rolling" ? "cancel takeoff clearance" : ["final", "pattern", "inbound"].includes(f.phase) ? "go around" : fault("say what to abort")) },
  { any: "cancel_landing", with: "continue continue_approach", say: () => "cancel landing clearance" },
  { any: "some_cancel", say: (f) => fault("say what to cancel", f.phase === "final" ? "cancel landing clearance" : f.phase === "inbound" ? "cancel approach clearance" : undefined) },
  // Refusing the pilot who asked to cross is an answer. Anywhere else a "no" issues nothing.
  { any: "denied", with: "outside until remark bound", say: (f) => (f.phase === "transit" && f.reasoned ? OUTSIDE : NEGATED) },
  { any: "contact", with: "approved cleared expedite", say: (f) => {
    const { station, frequency } = f.get("contact")!;
    return frequency && Number(frequency) !== Number(FREQUENCY[station!]) ? fault(`${station} is on ${FREQUENCY[station!]}`, `contact ${station}`) : `contact ${station}`;
  } },
];

// Instructions in the air. Several may be given at once and are sent on in the order they were said.
type Clause = (p: Part, f: Found) => string | Fault;
const needsPermission = (words: Clause): Clause => (p, f) => (f.permitted ? words(p, f) : notCleared());
const landingType = (words: string): Clause => needsPermission((_, f) => `${f.runway ? `runway ${f.runway}, ` : ""}cleared ${words}`);
const transitionApproved = needsPermission((_, f) => `transition approved${f.bound ? ` ${f.bound}bound` : ""}`);
const FLYING: Record<string, Clause> = {
  heading: (p) => (p.side ? `turn ${p.side} heading ${p.heading}` : `fly heading ${p.heading}`),
  turn: (p, f) => (p.side && f.has("direct") ? fault("it finds its own way to a fix, so leave out the turn", `direct ${f.get("direct")!.fix!.toUpperCase()}`) : fault("the heading is missing")),
  bad_heading: () => fault("say the heading with three digits, for example 090"),
  runway_heading: () => "fly runway heading",
  climb: (p, f) => `climb and maintain ${p.altitude}${f.has("established") ? " until established" : ""}`,
  descend: (p, f) => `descend and maintain ${p.altitude}${f.has("established") ? " until established" : ""}`,
  maintain: (p, f) => `maintain ${p.altitude}${f.has("established") ? " until established" : ""}`,
  no_altitude: () => fault("say the altitude in full, for example 2000"),
  slow: (p) => `reduce speed to ${p.speed}`,
  fast: (p) => `increase speed to ${p.speed}`,
  speed: (p) => `maintain ${p.speed} knots`,
  bare_number: (p) => fault(`say "maintain ${p.number} knots", or an altitude in full, for example 2000`),
  normal_speed: () => "resume normal speed",
  direct: (p) => `direct ${p.fix!.toUpperCase()}`,
  localizer: () => "intercept the localizer",
  ils: needsPermission((_, f) => `cleared ILS runway ${f.runway ?? ARRIVAL_RUNWAY} approach`),
  straight_in: () => `make straight in runway ${ARRIVAL_RUNWAY}`,
  cancel_approach: () => "cancel approach clearance",
  missed: () => "execute missed approach",
  own_navigation: () => "resume own navigation",
  change_frequency: needsPermission(() => "frequency change approved"),
  closed: (p) => `${p.side ?? "left"} closed traffic approved`,
  downwind: (p) => `enter ${p.side} downwind runway ${ARRIVAL_RUNWAY}`,
  base: (p, f) => (!p.side ? "turn base" : f.phase === "pattern" ? `turn ${p.side} base` : `enter ${p.side} base runway ${ARRIVAL_RUNWAY}`),
  extend: () => "extend downwind",
  short_approach: () => "make short approach",
  traffic_side: (p) => `make ${p.side} traffic`,
  touch_and_go: landingType("touch and go"),
  stop_and_go: landingType("stop and go"),
  low_approach: landingType("low approach"),
  option: landingType("for the option"),
  full_stop: () => "make this a full stop",
  sequence: (p) => `number ${NUMBERS[Number(p.number)] ?? p.number}${p.traffic ? `, follow ${/^(?:a|an|the) /.test(p.traffic) ? "" : "the "}${p.traffic.replace(/^(?:a|an) /, "the ")}` : ""}`,
  report: (p) => `report ${p.position}`,
  continue: () => "continue",
  continue_approach: () => "continue",
  transition: transitionApproved,
  // "Cleared to enter" or "cleared westbound" needs no more words for the one aircraft that asked to.
  enter: (p, f) => (f.phase === "transit" ? transitionApproved(p, f) : fault("say what to enter")),
  bound: transitionApproved,
  // "At 2000" is a height to cross at. With a turn or a descent it could as well be the moment to begin.
  at_altitude: (p, f) => (f.has("transition", "enter") && !f.has("heading", "turn") ? `maintain ${p.altitude}` : fault(`say "maintain ${p.altitude}"`)),
  outside: (_, f) => (f.reasoned && !f.runway ? OUTSIDE : fault("say what to stay clear of", OUTSIDE)),
};
const WITH_FLYING = ["approved", "cleared", "requested", "runway", "established", "expedite", "place", "vectors", "expect_approach"];
const ALTITUDES = ["climb", "descend", "maintain"];

function flying(all: Found): string[] | Fault | null {
  let f = all;
  const extra = (kind: string) => f.parts.filter((p) => p.kind !== kind);
  // A clearance to land or a new frequency may follow the flying instructions: "turn base, runway 14, cleared to land".
  const after: string[] = [];
  const land = f.get("land");
  const contact = f.get("contact");
  if (land || contact) {
    if (land && contact) return null;
    const last = COMMANDS.find((c) => c.any === (land ? "land" : "contact"))!.say(f);
    if (last instanceof Fault) return last;
    after.push(last);
    f = new Found(extra(land ? "land" : "contact").filter((p) => p.kind !== "noun" && !(land && p.kind === "call_clear")), all.ac);
  }
  const around = f.has("go_around") || (f.has("missed") && ["final", "pattern"].includes(f.phase));
  let clauses = f.parts.filter((p) => FLYING[p.kind] && !(around && p.kind === "missed"));
  if (!clauses.length && !around) return null;
  if (f.has("discretion") && f.has(...ALTITUDES)) return fault("a climb or descent at the pilot's discretion is not simulated");
  // "Approved, maintain 2000" to the pilot who asked to cross: the first word is the answer, not a word to skip.
  if (f.phase === "transit" && ["approved", "requested"].includes(f.parts[0].kind) && !f.has("transition", "enter", "bound")) clauses = [{ kind: "transition" }, ...clauses];
  const allowed = [...WITH_FLYING, ...(around ? ["go_around", "missed", "remark", "cancel_landing", "some_cancel"] : []), ...(f.has("outside") ? ["until", "remark"] : []), ...(f.phase === "transit" ? ["call_clear"] : [])];
  if (f.parts.some((p) => !FLYING[p.kind] && !allowed.includes(p.kind))) return null;
  if (around && (f.permitted || after.length)) return null;
  // "Down to 2000, expect the ILS" says what comes later. "Cleared, expect the ILS" says two things at once.
  if (f.has("expect_approach") && (f.permitted || after.length)) return ADVISORY;
  // "Heading 110 until established, cleared ILS" is what the aircraft does anyway. Alone it is a limit nobody can fly.
  if (f.has("established") && !f.has(...ALTITUDES) && !(f.has("heading") && f.has("ils", "localizer"))) return fault("say the altitude to maintain until established");
  if (f.runway && f.runway !== ARRIVAL_RUNWAY && !f.has("ils")) return fault(`runway ${f.runway} is not in use for that`);

  // "turn left and fly heading 180": the side and the heading were said apart.
  const turn = clauses.find((p) => p.kind === "turn" && p.side);
  const bare = clauses.filter((p) => p.kind === "heading" && !p.side);
  if (turn && bare.length === 1) clauses = clauses.filter((p) => p !== turn).map((p) => (p === bare[0] ? { ...p, side: turn.side } : p));

  const said = clauses.map((p) => FLYING[p.kind](p, f));
  const wrong = said.find((x): x is Fault => x instanceof Fault);
  if (wrong) return wrong;
  // Two headings, two altitudes or two speeds contradict each other.
  for (const same of [["heading", "runway_heading"], ALTITUDES, ["slow", "fast", "speed", "normal_speed"], ["touch_and_go", "stop_and_go", "low_approach", "option"], ["transition", "enter", "outside"], ["at_altitude", ...ALTITUDES]]) {
    if (new Set(clauses.flatMap((p, i) => (same.includes(p.kind) ? [said[i]] : []))).size > 1) return null;
  }
  return [[...(around ? ["go around"] : []), ...new Set(said as string[])].join(", "), ...after];
}

// Parts that say something about an instruction, and are none themselves.
const MODIFIERS = ["approved", "cleared", "next", "runway", "discretion", "established", "until", "remark", "expect", "place", "vectors", "call_ready", "call_clear", "from_gate"];

// The one command these parts make, as standard sentences, or what is wrong with them.
function command(parts: Part[], ac?: Aircraft): string[] | Fault {
  if (ac?.phase === "transit") {
    // To the pilot who asked to cross, "you can go" and "cross eastbound" are about the airspace. "Cross" alone is too little.
    const order = parts.some((p) => p.bound) && !parts.some((p) => p.kind === "noun");
    parts = parts.filter((p) => p.kind !== "noun").flatMap((p) => (p.kind === "go" || (p.kind === "cross_only" && order) ? [{ kind: "enter" }, { kind: "cleared" }] : p.kind === "cross_only" ? [{ kind: "enter" }] : [p]));
  } else if (parts.some((p) => p.bound)) return fault("leave out east and west. A turn needs a heading");
  // "The runway" without a number says nothing. An instruction that needs one asks for it.
  parts = parts.filter((p) => p.kind !== "some_runway");
  // "You can go, cleared for takeoff runway 14": the clearance says what may go. After an order to stop it contradicts.
  if (parts.some((p) => !["go", "hold", "keep_holding", "hold_push", "hold_short", ...MODIFIERS].includes(p.kind))) parts = parts.filter((p) => p.kind !== "go");
  // "Turn base, cleared to and runway 14": the word that says what is cleared got lost.
  if (parts.some((p, i) => p.kind === "next" && parts.slice(i + 1).every((q) => MODIFIERS.includes(q.kind)))) return NOTHING_CLEARED;
  parts = parts.filter((p) => p.kind !== "next");
  // "Permission to push granted" is an approval. "Permission to push" is not one.
  if (parts.some((p) => p.kind === "permission")) {
    if (!parts.some((p) => p.kind === "approved")) return notCleared();
    parts = parts.filter((p) => p.kind !== "permission");
  }
  for (const p of parts) {
    if (p.runway && !RUNWAYS.includes(p.runway)) return fault(`there is no runway ${p.runway} here`);
    const taxiway = [...(p.route ?? []), ...(p.taxiway ? [p.taxiway] : [])].find((t) => !KNOWN_TAXIWAYS.includes(t));
    if (taxiway) return fault(`there is no taxiway ${taxiway} here`);
    if (p.kind.startsWith("cross") && p.taxiway && !CROSSING_AT.includes(p.taxiway)) return fault(`taxiway ${p.taxiway} does not cross a runway`);
    if (p.kind === "cross" && ["14", "32"].includes(p.runway!)) return fault(`no taxiway crosses runway ${p.runway} here`);
    if (p.gate && !/^[1-6]$/.test(p.gate)) return fault(`there is no gate ${p.gate} here`);
  }
  const f = new Found(parts, ac);
  // The same part said twice with another value, such as two runways, is a contradiction.
  const kinds = [...new Set(parts.map((p) => p.kind))];
  const twice = kinds.find((k) => !["approved", "cleared", "noun", "route", "via"].includes(k) && new Set(parts.filter((p) => p.kind === k).map((p) => JSON.stringify(p))).size > 1 && !FLYING[k]);
  const runways = new Set(parts.filter((p) => RUNWAY_OF.includes(p.kind) && p.runway).map((p) => p.runway));
  if (new Set(f.taxiways).size < f.taxiways.length) return fault("a taxiway was said twice");
  if (runways.size > 1) return fault(`two different runways were said, ${[...runways].join(" and ")}`);
  if (twice || new Set(parts.flatMap((p) => p.bound ?? [])).size > 1 || (f.has("outside") && f.has("transition", "enter", "bound"))) return CONTRADICTION;

  // "Reduce speed to 180 five miles from FATOR" is a limit for later. In front it only says where the aircraft is.
  if (f.has("place") && parts[0].kind !== "place") return fault("say the position first, then the instruction");

  if (f.has("denied") && !kinds.every((k) => ["denied", "outside", "until", "remark", "bound"].includes(k))) return NEGATED;

  const answers: (string[] | Fault)[] = COMMANDS
    .filter((c) => f.has(...c.any.split(" ")) && kinds.every((k) => `${c.any} ${c.with ?? ""}`.split(" ").includes(k)))
    .map((c) => c.say(f)).map((x) => (x instanceof Fault ? x : [x]));
  const inAir = flying(f);
  if (inAir && !answers.some((a) => !(a instanceof Fault))) answers.push(inAir);
  const good = answers.filter((a): a is string[] => !(a instanceof Fault));
  if (new Set(good.map((a) => a.join("|"))).size === 1) return good[0];
  if (answers.length) return (answers.find((a) => a instanceof Fault) as Fault | undefined) ?? fault("that can be read in more than one way");
  if (kinds.length && kinds.every((k) => ["expect", "expect_approach"].includes(k))) return ADVISORY;
  if (kinds.every((k) => MODIFIERS.includes(k))) {
    return f.permitted ? NOTHING_CLEARED : NOTHING_SAID;
  }
  if (f.has("takeoff") && parts.some((p) => FLYING[p.kind])) return fault("give headings, altitudes and speeds after lift-off", `cleared for takeoff runway ${f.runway ?? ARRIVAL_RUNWAY}`);
  return fault("these instructions do not go together. Send them one at a time");
}

// ------------------------------------------------------------------------------------------------------ the result

export type Reading =
  // Standard sentences in the order to issue them. `reworded`: more than capitals and punctuation is different.
  | { ok: true; id?: string; named: boolean; say: string[]; reworded: boolean }
  // Why nothing was issued. `unplaced`: some words belong to no part, or nothing in it is an instruction.
  | { ok: false; id?: string; named: boolean; message: string; unplaced?: boolean };

// The usual next command for an aircraft, shown when something was not understood.
export function usualCommand(ac: Aircraft): string {
  const light = ac.type === "C172";
  switch (ac.phase) {
    case "parked": return "pushback approved, expect runway 14";
    case "ready_to_taxi": return light ? "taxi to runway 14 via C2, C, A, cross runway 18 at C2" : "taxi to runway 14 via A";
    case "taxiing": return ac.held ? "continue taxiing" : "hold position";
    case "crossing_hold": {
      const next = ac.path.length ? findEdge(ac.node, ac.path[0]) : undefined;
      return `cross runway 18${next ? ` at ${next.name}` : ""}`;
    }
    case "holding_short": case "ready_for_departure": case "lined_up": return "cleared for takeoff runway 14";
    case "rolling": return "cancel takeoff clearance";
    case "airborne": case "go_around": return "turn left heading 180";
    case "inbound": return ac.approachCleared ? "contact tower" : "cleared ILS runway 14 approach";
    case "pattern": return "turn base";
    case "final": return ac.landingCleared ? "go around" : "cleared to land runway 14";
    case "vacated": return light ? "taxi to flight school via A, C, C2" : "taxi to gate 3 via A, D";
    case "transit": return "transition approved";
    default: return "";
  }
}

const NO_NEGATIONS = "Not understood. A negated instruction is never issued. Say what you want the aircraft to do.";
const QUESTION = /^(?:(?:are|can|could|would|will|do|does|did|is|am|have|has|may|shall|should|were|was) (?:you|we|it|i|the|they|there|that)|what|where|why|who|how|which|say|verify|confirm) /;

export function readFreeform(w: World, raw: string, selectedId?: string): Reading {
  const ids = Object.keys(w.aircraft).filter((id) => !INACTIVE.includes(w.aircraft[id].phase));
  const heard = hearCallsign(tidy(raw, WORDS), ids);
  if (heard.kind === "two") return { ok: false, named: true, message: "Not understood. Speak to one aircraft at a time." };
  if (heard.kind === "unknown") return { ok: false, named: true, message: `${heard.name} is not an aircraft you are controlling.${nearest(heard.name, ids)}` };

  let id = selectedId && w.aircraft[selectedId] ? selectedId : undefined;
  if (heard.kind === "aircraft") id = heard.id;
  if (heard.kind === "type" && !(id && heard.fits.includes(id))) {
    if (heard.fits.length !== 1) return { ok: false, named: true, message: heard.fits.length ? `Which ${heard.name}? Say the whole callsign.` : `There is no ${heard.name} here.` };
    id = heard.fits[0];
  }
  const ac = id ? w.aircraft[id] : undefined;
  const named = heard.kind !== "none";
  const words = heard.rest;
  const refuse = (message: string, unplaced = false): Reading => ({ ok: false, id, named, message, unplaced });
  const hintFor = (example = ac && usualCommand(ac)) => (ac && example ? ` Try "${displayName(ac.id)}, ${example}".` : "");
  const hint = hintFor();

  // Never carried out, whatever else is in it.
  if (raw.includes("?") || QUESTION.test(`${words.join(" ").replace(/^(?:(?:ok|and|so|now|hey) )+/, "")} `)) {
    return refuse("That was a question, so nothing was issued. Say the instruction as a statement.");
  }
  let covered = cover(words, true);
  const results = "ways" in covered ? covered.ways.map((parts) => command(parts, ac)) : [];
  // Only an instruction to stop may end in free words. Next to any other they are just not understood.
  if ("ways" in covered && covered.ways[0].some((p) => p.kind === "remark") && results.some((r) => r instanceof Fault)) covered = cover(words, false);
  if ("stuckAt" in covered) {
    const rest = words.slice(covered.stuckAt);
    const near = rest.slice(0, 4);
    const text = words.join(" ");
    if (near.slice(0, 2).some((x) => NEGATIONS.has(x))) return refuse(NO_NEGATIONS);
    if (/\bposition and hold\b/.test(text)) return refuse(`Not understood. "Position and hold" is no longer used.${hintFor("line up and wait runway 14")}`);
    const advice = near.slice(0, 2).find((x) => ADVICE.has(x));
    if (advice) return refuse(`Not understood. "${advice === "standby" ? "Stand by" : advice[0].toUpperCase() + advice.slice(1)}" is not an approval, so nothing was issued.${hint}`, true);
    const condition = near.find((x) => CONDITIONS.has(x));
    if (condition) return refuse(`Not understood. An instruction with a condition ("${asTyped(raw, words.slice(words.indexOf(condition)), 1)}") is never issued. Wait, then say it.`, true);
    return refuse(`Not understood: "${asTyped(raw, rest)}".${hint}`, true);
  }
  // Every shortest reading must give the same command. Otherwise it is a guess.
  const wrong = results.find((r): r is Fault => r instanceof Fault);
  if (wrong === ADVISORY) return refuse("Advisory only. Nothing was issued.");
  if (wrong === NEGATED) return refuse(NO_NEGATIONS);
  if (wrong) return refuse(`Not understood: ${wrong.text}.${hintFor(wrong.example)}`, wrong === NOTHING_SAID);
  const say = results[0] as string[];
  if (results.some((r) => (r as string[]).join("|") !== say.join("|"))) return refuse(`Not understood: that can be read in more than one way.${hint}`);
  return { ok: true, id, named, say, reworded: words.join(" ") !== tidy(say.join(" "), WORDS).join(" ") };
}

// The words that were not understood, as the player typed them.
function asTyped(raw: string, rest: string[], count = 3): string {
  const typed = raw.trim().split(/\s+/);
  const from = typed.findIndex((_, i) => tidy(typed.slice(i).join(" "), WORDS).join(" ") === rest.join(" "));
  return (from < 0 ? rest : typed.slice(from)).slice(0, count).join(" ").replace(/[.,;:!]+$/, "");
}

// " Did you mean American 1522?", when one aircraft is clearly the closest.
function nearest(name: string, ids: string[]): string {
  const [airline, number] = name.split(" ");
  const sameNumber = number ? ids.filter((id) => displayName(id).endsWith(` ${number}`)) : [];
  const sameAirline = ids.filter((id) => displayName(id).split(" ")[0] === airline || (/^N\d/.test(id) && /^N\d/.test(name)));
  const close = [sameNumber, sameAirline, sameAirline.filter((id) => slips(displayName(id), name, 1) <= 1)].find((x) => x.length === 1);
  return close ? ` Did you mean ${displayName(close[0])}?` : "";
}
