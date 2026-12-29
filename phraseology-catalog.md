# Controller phrase catalog

What the player (the controller) may say on Ground, Tower and Approach, what each phrase means, and what the parser must do with it. Written for the model that will implement it.

- **Date:** 24 December 2026.
- **Main source:** FAA Order JO 7110.65CC, effective 24 December 2026. The older spec files cite edition BB, which CC replaces.
- **Fits with:** [implementation-spec.md](implementation-spec.md) §3 (one command path), [radio-and-procedures.md](radio-and-procedures.md) (procedures), [freeform-commands-plan.md](freeform-commands-plan.md) (how any other wording is turned into one of these phrases), [llm-parsing-plan.md](llm-parsing-plan.md) (Claude fallback, not built). If this file and the implementation spec disagree on game behavior, the spec wins.
- **Not for real-world use.** This describes a game.

Contents: [1 Start here](#1-start-here) · [2 Safety rules](#2-safety-rules) · [3 Normalizing](#3-normalizing-the-text) · [4 Sentence shape](#4-sentence-shape) · [5 All frequencies](#5-phrases-for-all-frequencies) · [6 Ground](#6-ground) · [7 Tower](#7-tower) · [8 Approach](#8-approach) · [9 Emergencies](#9-emergencies-and-alerts) · [10 Valid by phase](#10-what-is-valid-in-each-phase) · [11 Easily confused](#11-easily-confused-phrases) · [12 Replies](#12-replies-when-nothing-is-granted) · [13 Build order](#13-build-order) · [14 Test corpus](#14-test-corpus) · [15 Open decisions](#15-open-decisions) · [16 Sources](#16-sources)

---

## 1. Start here

### 1.1 The main change

The FAA form puts the **runway first**: "Runway 14, cleared to land", "Runway 14, taxi via Alpha". The current rules were built around the runway coming last. Accept both orders, with or without commas, everywhere a runway appears.

### 1.2 Bugs to fix first

These phrases were run through `interpret()` on 24 December 2026. Each one **issues a clearance today and must not**:

| Phrase | What happens today | Why it is wrong |
|---|---|---|
| "cross runway 18 at charlie two after the landing cessna" | Aircraft crosses | Conditional. The FAA forbids it (3-7-1) |
| "cross runway 18 at your discretion" | Aircraft crosses | Not a crossing clearance |
| "cross runway 18 at charlie two when able" | Aircraft crosses | Open-ended timing on a runway |
| "cross runway 18 at bravo" | Aircraft crosses | There is no taxiway Bravo here |
| "cross runway 18?" | Aircraft crosses | A question |
| "cleared to land runway 14?" | Landing clearance issued | A question |
| "taxi to runway 14 via alpha, hold short runway 14?" | Aircraft taxis | A question |
| "taxi to runway 14 via alpha hold short of charlie, hold short runway 14" | Aircraft taxis, ignoring the hold at Charlie | A restriction is silently dropped |

Five more phrases from §14.2 get past `rules.ts` and are stopped only by the engine, for example "cross runway 15" and a landing clearance sent on Ground. The parser should catch those itself.

Causes in [rules.ts](src/radio/rules.ts):

- `normalize()` deletes `?`.
- The taxi route is captured with `(.+?)` and the crossing point with `[a-z0-9 ]+`, so any words fit. Both must be lists of known taxiway names.

### 1.3 Standard phrases refused today

The current parser accepts 17 of the 209 phrases in §14.1. Main causes:

| Phrase | Cause |
|---|---|
| "American 2448, runway 14 cleared to land" | Comma required after the runway |
| "United 1234, runway 14, taxi via alpha" | The FAA taxi form is not supported |
| "taxi to runway 14 via alpha, hold short **of** runway 14" | "of" not allowed |
| "taxi to runway 14 via alpha" | Hold short of the assigned runway is required, but FAA rules imply it |
| "cleared for **take-off**", "**take off**" | Only "takeoff" matches |
| "**RWY** 14" | Abbreviation unknown |
| "United **one two three four**" | Digit-by-digit callsign unknown |
| "**Cessna** 123AB", "**November** 123AB", "Skyhawk **3AB**" | Callsign forms unknown |
| "cleared for takeoff runway 14, **American 2448**" | Callsign at the end |
| "runway 14, **wind 140 at 9**, cleared to land" | Wind not understood |
| "cancel takeoff clearance, **traffic on the runway**" | Reason not understood |

### 1.4 How to read the tables

**Build column**

| Mark | Meaning |
|---|---|
| **NOW** | The game engine already does this. Only parsing is missing or incomplete |
| **SMALL** | Needs a small engine change, described in the row or in §13 |
| **LATER** | Needs simulation that does not exist, such as traffic patterns, vectors or IFR routes |

**Status on 29 December 2026.** Sections 1.2 and 1.3 describe 24 December, and so do the Build marks, except those of T-OUTSIDE and of holding short of a runway. Since then the game also carries out:

- **Ground:** G-START, G-HOLDPUSH, G-HOLDPOS, G-HOLDFOR, G-CONTINUE, G-REROUTE, G-RWYCHANGE, G-EXPEDITE, G-TAXIPLACE
- **Tower:** T-CONTHOLD, T-CONTINUE, T-CANCELLAND, T-REPORT, T-SEQ, T-CLOSED, T-ENTER, T-STRAIGHT, T-EXTEND, T-SHORTAPP, T-BASE, T-360, T-TGO, T-OPTION, T-FULLSTOP
- **Approach:** A-TURN, A-HDG, A-VECTOR, A-DIRECT, A-OWNNAV, A-CLIMB, A-DESCEND, A-MAINTAIN, A-REDUCE, A-INCREASE, A-RESUMESPD, A-ILS, A-STRAIGHT, A-PTAC, A-JOIN, A-REPORTEST, A-MISSED
- **All frequencies:** C-CONTACT, C-APPROVED, C-UNABLE

Every other phrase in this file is recognized, and answered with "This is not simulated yet".

Parse all three. For SMALL and LATER phrases that aren't built yet, reply that the instruction was understood but isn't simulated, and change nothing (§12). That is much more useful than "Not understood".

**Source column**

- A number such as `3-9-10` is the paragraph in FAA Order JO 7110.65CC. `AIM` is the pilot manual and `P/CG` is the Pilot/Controller Glossary.
- **common** means controllers plausibly say it, but it was not found as prescribed wording in the FAA sections checked. Accept it; never show it as the standard form.

**Slots**

`{rw}` runway · `{twy}` taxiway · `{route}` ordered taxiways · `{hdg}` heading · `{alt}` altitude · `{spd}` speed · `{code}` squawk · `{freq}` frequency · `{fix}` named fix · `{n}` number · `{traffic}` traffic description · `[ ]` optional · `/` alternatives.

---

## 2. Safety rules

These come before any phrase in this file. A phrase that breaks one of them grants nothing.

1. **Match the whole sentence.** Every word must be used by a rule. One leftover word means the entire transmission is refused.
2. **Never drop a restriction.** If any part limits what the aircraft may do ("hold short of Charlie", "maintain two thousand") and the game can't apply it, refuse the whole transmission. Do not apply the easy half.
3. **Questions grant nothing.** Keep `?` during normalizing. A `?`, or an opening such as "are you", "can you", "is it", "do you", "did you", makes it a question. Only the question phrases listed in this file are accepted.
4. **Negation grants nothing.** "not", "don't", "never" and "negative" are never filler. Only listed forms use them, such as "do not exceed 210 knots".
5. **Expectations grant nothing.** "expect", "plan", "plan on", "anticipate", "you can expect" and "will be" are advisory.
6. **No conditional runway instructions.** Refuse "after", "behind", "once", "when", "if", "until" and "unless" attached to crossing, line up, takeoff or landing. FAA 3-7-1 and 3-9-4 prohibit phrases such as "line up and wait behind landing traffic".
7. **Taxi is not permission to cross or enter a runway.** Each crossing must be named (3-7-2, AIM 4-3-18).
8. **Acknowledgments grant nothing.** "roger", "affirmative", "stand by", "continue" and "go ahead" never authorize movement on a runway.
9. **The runway must be stated** for line up, takeoff, landing, touch-and-go and crossing. If missing, ask for it. Do not fill in the active runway.
10. **Two different runways conflict.** Refuse unless the grammar gives each a role, such as "cross runway 18, runway 14, taxi via…" or "change to runway 32, runway 32 cleared to land".
11. **An unknown callsign is never replaced by the selected aircraft.** "American 1234, runway 14, cleared to land" must not clear American 2448. Selection fills in a callsign only when none was said.
12. **One aircraft per transmission.** If a second callsign appears, accept it only inside a traffic description ("follow the United 737").
13. **The player's position is not checked.** The one desk can issue any instruction the phrase allows. The aircraft's frequency records who it last spoke with and never refuses an instruction.
14. **All or nothing.** When one transmission has several instructions, check all of them in order, then apply all or none.

Stopping instructions (go around, cancel takeoff clearance, hold position, stop) follow the same matching rules, but may end with a free-text reason ("due to …", "there is a truck ahead of you"). Refuse if that reason contains an instruction word (`cleared`, `cross`, `taxi`, `line up`, `disregard`).

---

## 3. Normalizing the text

Do this in order. The order matters.

1. Lowercase, trim, and convert curly quotes and long dashes.
2. **Protect numbers before touching punctuation.** Keep the point in `118.5` and join `2,000` into `2000`. Today every `.` is removed, which would turn `118.5` into `1185`, and a clause split on commas would break `2,000`.
3. Record a trailing `?` as "this is a question". Then remove `!`, `?` and sentence periods. A period between sentences becomes a comma.
4. Turn hyphens into spaces, except inside protected numbers.
5. Unify spellings (§3.1).
6. Pull out the callsign and station name (§3.2, §3.3).
7. Remove courtesy words, from this closed list, only at the start or end: `good morning`, `good afternoon`, `good evening`, `good day`, `hello`, `hi`, `okay`, `ok`, `alright`, `please`, `thanks`, `thank you`, `sir`, `ma'am`, `and`, `roger`. If nothing is left, "roger" is the message itself (C-ROGER). In the middle of a sentence, and in other words ("sorry for the wait"), the freeform step accepts them ([freeform-commands-plan.md](freeform-commands-plan.md) §6.3).
8. Read numbers **by context** (§3.4).

### 3.1 Spellings

| Accept | Becomes |
|---|---|
| take off, take-off, t/o | takeoff |
| rwy, rw, runway14 | runway 14 |
| twy, taxi way | taxiway |
| alfa | alpha |
| juliet | juliett |
| niner / tree / fife / fower | nine / three / five / four |
| lineup | line up |
| push back, push-back | pushback |
| touch and go, touch-and-go, touch n go | touch and go |
| goaround, go-around | go around |
| standby | stand by |
| holdshort, hold short of | hold short |
| ils, i-l-s, i l s | ils |
| dept, dep (after "contact") | departure |
| hdg | heading |
| fl230, fl 230 | flight level 230 |
| kts, kt | knots |

The freeform step knows more spellings, sound-alikes and joined words, and corrects a typing error in a **command word** if only one word can be meant ([freeform-commands-plan.md](freeform-commands-plan.md) §4). Numbers, runways, taxiways and callsigns are never corrected. "runway 15" is an unknown runway, not a typo for 14.

### 3.2 Callsigns

Build the accepted forms from aircraft data. Today they are hardcoded in both `rules.ts` and `pickAircraft()`.

**Airline** (`UAL1234`, telephony "United"):

- `united 1234`, `ual 1234`, `ual1234`
- `united twelve thirty four`: group form, the FAA standard (2-4-20)
- `united one two three four`, `united 1 2 3 4`, `united 12 34`
- The number alone counts at the start of the transmission: `1234, pushback approved`. "United" alone counts if the selected aircraft is a United flight, or if there is only one. If two aircraft fit, ask which one. The FAA does not allow shortened airline callsigns (2-4-9). The game does, because it always knows who is meant.

**Registration** (`N123AB`, a Skyhawk):

- `november 123ab`, `n123ab`, `november one two three alpha bravo`
- `skyhawk 123ab`, `cessna 123ab`, and both with spoken digits and letters
- Short form, prefix plus the **last three** characters: `skyhawk 3ab`, `cessna three alpha bravo`, `november three alpha bravo`. Accept only after contact is established and only if no other aircraft on the frequency has a similar ending (2-4-9).

**Position:** first is standard. Also accept it at the end, "runway 14, cleared to land, American 2448", or between two instructions. Accept both ends if they name the same aircraft.

**Unknown callsign:** if the text starts with something shaped like a callsign (airline name plus number, or `N` plus characters) that matches no aircraft, reply "American 1523 is not an aircraft you are controlling." and name the closest real one. Do not continue.

### 3.3 Station names

Accept and remove `mcallen ground`, `mcallen tower`, `valley approach`, `valley departure`, or just `ground`, `tower`, `approach`, directly after the callsign: "United 1234, McAllen Ground, …". If the name doesn't match the selected frequency, refuse and say which frequency is selected.

"contact tower" and "monitor ground" are instructions, not station names. Match those first.

### 3.4 Numbers depend on what comes before them

Today "one eight" becomes `18` anywhere in the sentence, which would turn "heading one eight zero" into "heading 18 zero". Read a number only after its keyword:

| After | Read as | Accept | Reject |
|---|---|---|---|
| `runway` | 1–36, optional left/right/center | 14, one four, fourteen | 15, 00, 37, anything not at KMFE |
| `heading` | 3 digits, 001–360 | 110, one one zero, one ten; 000 → 360; two digits above 36, because 90 can only be 090 | 370; two digits up to 36 (ask) |
| `maintain`, `climb`, `descend`, `at or above/below` | feet | 2000, 2,000, two thousand, two thousand five hundred, one zero thousand | under 1000 without "hundred" (ask) |
| `flight level` | hundreds of feet | 230, two three zero | below 180 |
| `squawk` | 4 digits, each 0–7; keep leading zeros | 4312, four three one two, vfr | any 8 or 9; three digits |
| `knots` or `speed` | knots | 180, one eight zero | — |
| `contact`/`monitor … ` | frequency | 118.5, one one eight point five, 118.50 | one that belongs to another position |
| `ground point` | 121.x | "ground point eight" → 121.8 | — |
| `wind` | direction and speed | 140 at 9, one four zero at niner, calm; optional gusts | — |
| `altimeter` | 4 digits | 2992, 29.92, two niner niner two | — |
| `at` (surface) | taxiway | see below | — |

FAA form is separate digits for headings, codes, runways and frequencies, and "two thousand five hundred" for altitudes (2-4-17). Group forms are accepted for input.

"to" and "for" are words, never the digits 2 and 4. When speech input arrives, homophones ("descend two two thousand") need confirmation instead of a guess.

### 3.5 Taxiways and places at KMFE

| Name | Accept |
|---|---|
| A, C, D | alpha/alfa, charlie, delta, with optional "taxiway" |
| A1, A3, A4 | alpha one, alpha 1, a1, and so on |
| C1, C2 | charlie one, charlie 2, c2, and so on |

- In `via`, separate names with spaces, commas, "and" or "then".
- `charlie two` is always C2, never C followed by 2.
- **Any other word in a route refuses the instruction.** So does a taxiway that doesn't exist here, such as Bravo.

Places: gates 1 to 6 (also "gate three"; the taxi route to a gate is required). "General aviation parking", "GA ramp", "GA parking", and "ramp" mean the flight school stand (FS); "the gate", "the terminal", "the ramp"; "the flight school"; "the GA ramp" / "east ramp".

Fixes: FATOR, MISSI, LOBIC (runway 14); GASHS, OYICU (runway 32); SANCA. See [airport-and-traffic.md](airport-and-traffic.md).

Frequencies: ATIS 128.5, Ground 121.8, Tower 118.5, Approach/Departure 126.55.

---

## 4. Sentence shape

```text
[courtesy] [callsign] [station] INSTRUCTION {, INSTRUCTION} {, INFORMATION} [callsign] [courtesy]
```

- **Instructions** change what an aircraft may do.
- **Information** never does. These may be attached to any instruction, before or after it: wind, altimeter, traffic, wake turbulence caution, sequence number, and a reason.
- Commas are hints, not requirements. "runway 14 cleared to land" and "runway 14, cleared to land" are the same.
- "and" and "then" may join instructions.

**Modifiers**

| Modifier | Meaning | Allowed with |
|---|---|---|
| `without delay`, `no delay`, `expedite`, `immediately`, `immediate` | Move promptly | taxi, crossing, takeoff, exit, turns, climb, descent |
| `when able` | Pilot's first opportunity (P/CG) | direct, heading. **Never on a runway** |
| `if able` | Pilot may decline | runway exit |
| `at pilot's discretion` | Pilot picks the timing | climb, descent. **Never on a runway** |

**Information clauses**

| Form | Example |
|---|---|
| `wind {dir} at {spd} [gusts {spd}]`, `wind calm` | runway 14, wind 140 at 9, cleared for takeoff |
| `[mcallen] altimeter {setting}` | altimeter two niner niner two |
| `traffic, {description}` | traffic, a Cessna on two mile final |
| `traffic holding in position` | runway 14, continue, traffic holding in position |
| `traffic will depart prior to your arrival` | runway 14, cleared to land, traffic will depart prior to your arrival |
| `caution wake turbulence[, {traffic}]` | caution wake turbulence, departing Boeing 737 |
| `number {n}[, following/follow {traffic}]` | number two, following a Skyhawk on base |

A traffic description is built from known parts only: aircraft type or airline, position (`{n} mile final`, `on base`, `on downwind`, `holding short`, `on the runway`, `{n} o'clock`), distance, direction and altitude. It must not contain an instruction word.

---

## 5. Phrases for all frequencies

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| C-CONTACT | contact {position}[, {freq}] | contact ground point eight; switch to tower; over to tower; tower now 118.5 | Pilot changes frequency | SMALL | 2-1-17; "switch", "over to" common |
| C-MONITOR | monitor {position}[, {freq}] | — | Pilot listens there without calling | SMALL | 2-1-17 |
| C-REMAIN | remain this frequency | stay with me; stay on this frequency | Stops an expected change | SMALL | 2-1-17; "stay" common |
| C-FREQAPP | frequency change approved | change to advisory frequency approved | Pilot may leave the frequency | LATER | 7-6, 4-8-8 |
| C-STANDBY | stand by | standby, {n} minutes | Request stays open. Not yes or no | SMALL | 2-1-18 |
| C-ROGER | roger | copy; copied | Acknowledged. No effect | SMALL | P/CG; "copy" common |
| C-APPROVED | approved as requested | {request} approved | Grants the pilot's open request. **Pushback only at first. Never a runway request** | SMALL | 2-1-18 |
| C-UNABLE | unable[, {reason}] | unable {request}; negative | Refuses the open request | SMALL | 2-1-18 |
| C-SAYAGAIN | say again | say again all after {word}; repeat your last | Pilot repeats the last call | SMALL | P/CG; "repeat" common |
| C-READBACK | read back hold instructions | read back hold short instructions; read back the clearance | Pilot reads back again | SMALL | 3-7-2, 3-10-5 |
| C-RBCORRECT | readback correct | that is correct | No effect | SMALL | P/CG |
| C-VERIFY | verify {item} | confirm {item} | Pilot answers from state | SMALL | P/CG; "confirm" common |
| C-SAYINT | say intentions | advise intentions; what are your intentions? | Pilot states the plan | SMALL | 5-9-2, P/CG |
| C-SAYPOS | say position | what's your position? | Pilot gives position | SMALL | common |
| C-ATIS | information {letter} current[, advise when you have {letter}] | verify you have information {letter} | Information, or pilot confirms | SMALL | 2-9 |
| C-WIND | wind {dir} at {spd} | wind check {dir} at {spd} | Information | SMALL | 2-4-17; "wind check" common |
| C-ALTIM | [mcallen] altimeter {setting} | — | Information | SMALL | 2-7 |
| C-TRAFFIC | traffic, {n} o'clock, {n} miles, {direction}bound, {type}, {alt} | traffic, {type} on {position}; report traffic in sight; do you have it in sight? | Pilot replies "looking" or "traffic in sight" | SMALL | 2-1-21, 7-2-1 |
| C-NOFACTOR | traffic no factor | traffic no longer observed | Information | SMALL | 2-1-21 |
| C-WAKE | caution wake turbulence[, {traffic}] | — | Information | SMALL | 2-1-20 |
| C-EXPECT | expect {anything listed here} | plan {…}; plan on {…}; anticipate {…} | **Advisory only** | NOW | 2-1, 4-7; "plan" common |
| C-DISREGARD | disregard | disregard, that was for another aircraft | Cancels nothing already acted on. Use the matching cancel phrase | SMALL | common |
| C-RADIO | how do you hear me? | radio check | Pilot answers "loud and clear" | SMALL | 5-10-9; "radio check" common |

**Corrections.** "Runway 18, correction, runway 14, cleared to land" is legitimate: the version after "correction" applies (P/CG). Refuse it at first and ask for a clean repeat. Support it later by discarding only the value of the same kind just before the word, and only when one clear match exists.

---

## 6. Ground

### 6.1 Before moving

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-PUSH | pushback approved[, expect runway {rw}] | push approved; push and start approved; start and push approved; push back and start approved; cleared to push; you're cleared to push and start; push at your discretion; you can push now | Push and start. "expect" stays advisory | NOW | common ¹ |
| G-PUSHDIR | pushback approved, face {direction} | tail {direction}; nose {direction}; push onto {place} | Push with a direction | LATER | common ¹ |
| G-START | start approved | start engines, advise when ready to taxi; start up approved | Start only. Not a push | SMALL | 3-9-2; "start approved" common |
| G-HOLDPUSH | hold your push[, {reason}] | hold push; hold at the gate; stop your push | Push denied or stopped | SMALL | common |
| G-ADVISE | advise when ready to taxi | advise ready to taxi; call when ready to taxi | Pilot will call. Already automatic | NOW | 3-9-2 |
| G-DELAY | expect a {n} minute delay due to {reason} | expect engine start in {n} minutes | Advisory | SMALL | 3-1-15, 3-9-2 |

¹ The FAA order has no standard pushback clearance; it covers engine start. At many airports the ramp or airline handles the push. The game folds it into Ground.

**Readback:** "Push and start approved, expect runway one four, United twelve thirty-four." Read back "expect runway" **only if the controller said it**. Today it is always added.

### 6.2 IFR clearance

Not simulated. Recognize it so the reply is useful. Usual order: destination, route, altitude, frequency, squawk.

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-IFR | cleared to {destination} airport as filed, maintain {alt}[, expect {alt} {n} minutes after departure], departure frequency {freq}, squawk {code} | cleared to {destination} via …; climb and maintain {alt}; departure {freq} | IFR route and altitude. **Not taxi or takeoff** | LATER | 4-3-3, 3-9-3 |
| G-AMEND | amend altitude, maintain {alt} | change {route part} to read {route part}, rest of route unchanged | Changes the clearance | LATER | 4-2-5 |
| G-HFR | hold for release[, expect {n} minute departure delay] | — | No departure yet | LATER | 4-3-4 |
| G-RELEASE | released for departure[ at {time}] | — | Ends the hold. **Not a takeoff clearance** | LATER | 4-3-4 |

### 6.3 Taxi out

The FAA says not to use "cleared" for taxi (3-7-1). Accept it if a player types it, and show the standard form in the reply.

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-TAXI | runway {rw}, taxi via {route} | taxi to runway {rw} via {route}; taxi runway {rw} via {route}; via {route}, taxi to runway {rw}; cleared to taxi to runway {rw} via {route}; proceed to runway {rw} via {route} | Taxi to the hold line of {rw} | NOW | 3-7-2 |
| + crossing | …, cross runway {rw}[ at {twy}] | … cross runway {rw} and hold short of runway {rw} | Adds one crossing, if it is on the route | NOW | 3-7-2 |
| + hold short of the assigned runway | …, hold short [of] runway {rw} | — | Same as leaving it out | NOW | 3-7-2 |
| + hold short of a crossing runway | …, hold short [of] runway 18 [at {twy}] | — | Stops there. Already automatic without a crossing clearance | NOW | 3-7-2 |
| + hold short of a taxiway | …, hold short [of] {twy} | — | Stops before that taxiway. **Refuse until the engine can do it** | SMALL | 3-7-2 |
| G-TAXIPLACE | taxi to {place} via {route} | taxi to parking; taxi to the gate via …; proceed to the ramp | Taxi to a gate or ramp | SMALL | 3-7-2 |
| G-CONTINUE | continue taxiing | continue taxi; continue via {route}; resume taxi | Resumes the held route. No new crossing | SMALL | 3-7-2 |
| G-REROUTE | taxi via {route} | revised taxi, via {route}; change your route, via … | Replaces the rest of the route | SMALL | 3-7-2; "revised" common |
| G-RWYCHANGE | change to runway {rw}, taxi via {route} | runway change, runway {rw} … | New runway and route | SMALL | adapted from 3-10-5 |
| G-PROGRESSIVE | turn left/right on {twy} | next left; turn right at {twy}; straight ahead | Step-by-step taxi | LATER | 3-7-2 |
| G-INTERSECT | runway {rw} at {twy}, taxi via {route} | intersection departure at {twy} approved | Taxi to an intersection | LATER | 3-7-1 |

**Hold short is optional.** "Runway 14, taxi via Alpha" is a complete instruction. It never permits entering or crossing the assigned runway (AIM 4-3-18). The pilot still reads back the hold short.

**No runway stated:** "taxi via Alpha" is valid only as G-REROUTE for an aircraft already taxiing. Otherwise ask for the runway.
**No route stated:** "taxi to runway 14" gets the current reply asking for the route.

**Readback:** "Runway one four, taxi via Charlie two, Charlie, Alpha, cross runway one eight at Charlie two, hold short runway one four, Skyhawk one two three alpha bravo." Always say every taxiway in full.

**Routes that work in the current taxi graph** (from `findRoute`):

| From | To runway 14 | Crossing needed |
|---|---|---|
| Gate 3A | via A | none |
| Gate 3A | via D, A · via D, C, A | none |
| Flight school | via C2, C, A | runway 18 at C2 |
| Flight school | via C1, C, A | runway 18 at C1 |
| Flight school | via D, A · via D, C, A | runway 18 at D |
| Exit A3 | via A | none |

The graph also finds flight-school routes with no crossing, such as "via A" or "via C2, A", by using the apron around the runway 36 end. "via C2, A" crossing nothing is probably not what the player means; see §15.

### 6.4 Crossing and holding

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-CROSS | cross runway {rw} at {twy} | cross runway {rw}; at {twy}, cross runway {rw}; cleared to cross runway {rw} at {twy}; proceed across runway {rw} at {twy} | One crossing, then the route continues | NOW | 3-7-2 |
| + promptly | cross runway {rw} at {twy} without delay | expedite; no delay | Same crossing | NOW ² | 3-7-2 |
| G-HOLDSHORT | hold short of runway {rw}[ at {twy}][, {traffic}] | hold short {twy}; hold short of the runway | Stop at that line | NOW ³ | 3-7-2 |
| G-HOLDPOS | hold position[, {reason}] | hold your position; stop; stop there; stop taxi | Stop where you are | SMALL | 3-7-2; "stop" common |
| G-HOLDFOR | hold for {reason} | hold for traffic; hold for wake turbulence | Stay stopped | SMALL | 3-7-2, 3-9-6 |
| G-FOLLOW | follow {traffic}[, runway {rw}, taxi via {route}] | follow the Cessna ahead | Taxi behind traffic. No crossing included | LATER | 3-7-2 |
| G-GIVEWAY | give way to {traffic} | yield to {traffic}; let the 737 pass | Wait, then continue | LATER | common |
| G-EXPEDITE | taxi without delay | expedite taxi; expedite your crossing; no delay | Move promptly | SMALL | 3-7-2; "no delay" common |

² Same movement as a normal crossing for now, since taxi speed is fixed.
³ Built for runways. While the aircraft taxis, the pilot reads it back. It takes back a crossing clearance, unless the aircraft is already on the crossing. At the line it means "continue holding". A runway or taxiway that is not on the route is refused. Stopping short of a taxiway is still not simulated.

- "18" and "36" name the same pavement. Accept either in a crossing.
- If a taxiway is given and doesn't match the crossing ahead, the pilot says unable (already built).
- "Hold position" while on a runway does not cancel a clearance. Tower uses T-CANCEL.

### 6.5 Taxi in

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-TAXIPLACE | taxi to {place} via {route} | taxi to the gate via alpha; taxi to parking via alpha | From `vacated` to a gate or ramp | SMALL | 3-7-2, AIM 4-3-21 |
| + crossing or hold short | taxi to the flight school via {route}, cross runway 18[ at {twy}] | …, hold short of runway 18[ at {twy}] | Clears the crossing on the way, or stops there | NOW | 3-7-2 |
| G-TAXI | runway {rw}, taxi via {route} | taxi back to runway {rw} via … | Return for departure after a rejected takeoff | NOW | 3-7-2 |

---

## 7. Tower

### 7.1 Departure

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| G-HOLDSHORT | hold short of runway {rw}[, {traffic}] | hold short, traffic on one mile final | Stay at the line | NOW ³ | 3-7-2 |
| T-LUAW | runway {rw}, line up and wait[, {traffic}] | line up and wait runway {rw}; runway {rw} full length, line up and wait; line up runway {rw} and wait | Enter and hold. **No takeoff** | NOW | 3-9-4 |
| T-CONTHOLD | continue holding | hold in position; keep holding | Stay lined up | SMALL | 3-9-4, 3-8-1 |
| T-TAXIOFF | taxi off the runway[ via {twy}] | exit the runway | Leave after lining up | LATER | 3-9-4 |
| T-TAKEOFF | runway {rw}, cleared for takeoff | cleared for takeoff runway {rw}; runway {rw} full length, cleared for takeoff; cleared takeoff runway {rw}; you're cleared for takeoff runway {rw}; cleared for departure runway {rw} | Enter if needed, then take off | NOW | 3-9-10 |
| + wind | runway {rw}, wind {dir} at {spd}, cleared for takeoff | — | Information added | NOW | 3-9-10 |
| + prompt | runway {rw}, cleared for immediate takeoff | cleared for takeoff, no delay; without delay | Same clearance | NOW ⁴ | term used in 3-9-7; "no delay" common |
| + intersection | runway {rw} at {twy}, cleared for takeoff | — | Refuse unless the aircraft is at {twy} | LATER | 3-9-10 |
| T-CANCEL | cancel takeoff clearance[, {reason}] | takeoff clearance canceled/cancelled; abort takeoff; stop, cancel takeoff clearance; stop immediately | Withdraws the clearance, or rejects the takeoff if speed permits | NOW | 3-9-11; "abort", "stop" common |

⁴ Treat like a normal takeoff until the lineup time varies.

**"Position and hold" and "taxi into position and hold"** are obsolete. Refuse and suggest "line up and wait". They look too much like "hold position", which means the opposite.

**Departure instructions**, given with or before the takeoff clearance. Refuse the whole transmission until the engine can follow them:

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| T-DEPHDG | fly runway heading | turn left/right heading {hdg}; fly heading {hdg} | Heading after takeoff | SMALL for runway heading; LATER for others | 4-3-2 |
| T-DEPDIR | left/right turn approved | {direction} departure approved; make right/left {downwind/crosswind} departure; proceed on course; straight out approved | VFR departure direction | LATER | common; "proceed {direction}-bound" is 3-1-9 |
| T-CLOSED | left/right closed traffic approved[, report {position}] | make left/right closed traffic; remain in the pattern | Stay in the pattern | LATER | 3-10-11 |
| C-CONTACT | contact departure | contact departure 126.55 | Frequency change after takeoff | SMALL | 3-9-3 |

**Readbacks:**

- "Runway one four, line up and wait, United twelve thirty-four."
- "Runway one four, cleared for takeoff, United twelve thirty-four."
- "Takeoff clearance cancelled, holding in position, United twelve thirty-four."

### 7.2 Pattern and sequencing

When this was written traffic patterns were not simulated, so most of these are marked LATER. What the game carries out today is listed in [1.4](#14-how-to-read-the-tables).

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| T-ENTER | enter left/right {downwind/base/crosswind} runway {rw} | join left downwind runway {rw}; enter {n} mile left base | Pattern entry. **Not a landing clearance** | LATER | 3-10-1; "join" common |
| T-STRAIGHT | make straight-in[ runway {rw}] | straight-in approved; runway {rw}, straight in approved | Straight-in. Not a clearance to land | LATER | 3-10-1 |
| T-TRAFFICDIR | make right traffic[ runway {rw}] | right traffic approved; make left traffic | Pattern direction | LATER | 3-10-1 |
| T-REPORT | report {position} | report midfield left downwind; report {n} mile final; report the airport in sight; call your base | Pilot will report | SMALL for final; LATER for pattern | P/CG |
| T-EXTEND | extend downwind[, tower will call your base] | extend your downwind, I'll call your base; continue downwind | Fly downwind until told | LATER | 3-8-1, 3-9-4 |
| T-SHORTAPP | make short approach | short approach approved | Shorter final | LATER | 3-8-1 |
| T-BASE | turn base | turn base now; turn base leg now; base approved | Turn base. Not a landing clearance | LATER | 3-1-9, 3-9-4 |
| T-360 | make left/right three-sixty | make a right 360 for spacing; make left two-seventy | Spacing turn | LATER | 3-8-1 |
| T-CIRCLE | circle the airport | — | Delay near the airport | LATER | 3-8-1 |
| T-SEQ | number {n}, follow {traffic} | you're number two; number two following a Skyhawk on base | Order only | SMALL as information | 3-8-1 |
| T-SPEED | reduce to final approach speed | slow to final approach speed; keep your speed up; slowest practical speed | Spacing on final | LATER | 5-7 for "slowest practical"; rest common |
| T-OUTSIDE | remain outside delta airspace and stand by | remain outside the class delta | Do not enter | NOW | 3-1-13 |

### 7.3 Landing

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| T-CONTINUE | runway {rw}, continue[, traffic holding in position] | continue approach; continue inbound; continue, expect landing clearance shortly | Keep coming. **Not cleared to land** | SMALL | 3-9-4, 3-10-1; "continue approach" common |
| T-LAND | runway {rw}, cleared to land | cleared to land runway {rw}; runway {rw} clear to land; you're cleared to land runway {rw} | Landing clearance | NOW | 3-10-5 |
| + wind | runway {rw}, wind {dir} at {spd}, cleared to land | — | Information added | NOW | 3-10-5 |
| + sequence | runway {rw}, cleared to land, number two following {traffic} | number two, runway {rw}, cleared to land | Information added | NOW | 3-10-6 |
| + traffic | runway {rw}, cleared to land, traffic will depart prior to your arrival | — | Information added | NOW | 3-10-6 |
| + unseen | not in sight, runway {rw}, cleared to land | — | Information added | NOW | 3-10-7 |
| T-CHANGERWY | change to runway {rw}, runway {rw} cleared to land | — | New landing runway | LATER | 3-10-5 |
| T-LAHSO | runway {rw}, cleared to land, hold short of {place} | — | **Refuse the whole thing.** Never reduce it to a plain landing clearance | LATER | 3-10-5 |
| T-TGO | runway {rw}, cleared touch-and-go | cleared for touch and go runway {rw} | Land and go | LATER | 3-8-1 |
| T-SGO | runway {rw}, cleared stop-and-go | — | Stop, then go | LATER | 3-8-1 |
| T-LOWAPP | runway {rw}, cleared low approach | low approach approved | No touchdown | LATER | 3-8-1, 3-10-10 |
| T-OPTION | runway {rw}, cleared for the option | option approved | Pilot's choice | LATER | 3-8-1 |
| T-FULLSTOP | make this a full stop | full stop only; unable option, full stop only | Restricts the landing type | LATER | common |
| T-CANCELLAND | cancel landing clearance[, {instruction}] | landing clearance cancelled, continue | Withdraws the clearance; aircraft continues and goes around if not cleared again | SMALL | common |
| T-GOAROUND | go around[, {reason}] | going around; go around, traffic on the runway; go around, you appear to be aligned with the wrong runway | Break off the landing | NOW | 3-8-1, 3-10-5 |
| + instructions | go around, fly runway heading | go around, make left traffic; …, climb and maintain {alt} | With extra instructions | LATER ⁵ | 3-8-1 |
| T-VERIFYRWY | verify you are aligned with runway {rw} | — | Pilot answers | SMALL | 3-10-5 |
| T-GEAR | landing gear appears down | check gear down; gear appears up | Information | SMALL | 3-1-10 |

⁵ "make left traffic" matches the circuit already flown, so it could be accepted early. For other extra instructions, refusing would stop a go-around the player urgently wants. **Exception to safety rule 14:** if "go around" is at the start and fully understood, perform the go-around and have the pilot say unable to the rest.

A landing clearance while the runway is occupied is **valid input**. The simulation decides the outcome. The parser must not block it.

**Readback:** "Runway one four, cleared to land, American twenty-four forty-eight."

### 7.4 After landing

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| T-EXIT | turn left/right at {twy}[, hold short of {rw/twy}] | exit at {twy}; if able, turn left at {twy}; turn left next taxiway | Named exit | SMALL (only A3 is used today) | 3-10-9; "exit at" common |
| T-EXITNOW | exit the runway without delay | expedite off the runway; no delay exiting | Clear promptly | SMALL | 3-7-2; others common |
| C-CONTACT | contact ground[ point eight] | when clear, contact ground; turn left at alpha three, contact ground | To Ground once clear | SMALL | 3-10-9, 2-1-17 |
| T-BACKTAXI | back-taxi runway {rw} | back taxi approved | Taxi on the runway | LATER | common ⁶ |

⁶ No wording for this was found in the FAA sections checked.

"When clear" in "when clear, contact ground" is safe because it controls a frequency change, not a runway. It is the one allowed "when" in this section.

---

## 8. Approach

When this was written none of it was simulated. What the game carries out today is listed in [1.4](#14-how-to-read-the-tables). Final approach courses are 137° (runway 14) and 317° (runway 32).

### 8.1 Identification and transponder

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-SQUAWK | squawk {code} | squawk {code} and ident | 5-2, 5-3-3 |
| A-IDENT | ident | squawk ident | 5-3-3; "squawk ident" common |
| A-SQVFR | squawk VFR | squawk 1200; squawk one two zero zero | 5-2 |
| A-SQSTBY | squawk standby | squawk normal; stop squawk | 5-2, 5-3-3 |
| A-SQALT | squawk altitude | stop altitude squawk | 5-2 |
| A-RESET | reset transponder, squawk {code} | your transponder appears inoperative, reset, squawk {code} | 5-2 |
| A-RADAR | radar contact[, {n} miles {direction} of {place}] | — | 5-3, 5-1-8 |
| A-LOST | radar contact lost[, {instruction}] | — | 5-3 |
| A-TERM | radar service terminated[, squawk VFR][, frequency change approved] | flight following terminated | 5-1-9, 7-6; "flight following" common |

"squawk standby" is about the transponder; "stand by" is a request to wait. Match the longer one first.

### 8.2 Headings and navigation

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-TURN | turn left/right heading {hdg} | left/right heading {hdg}; come left/right heading {hdg}; come right to {hdg} | 5-6-2; others common |
| A-HDG | fly heading {hdg} | heading {hdg} | 5-6-2 |
| A-PRESENT | fly present heading | maintain present heading | 5-6-2; "maintain" common |
| A-DEGREES | turn {n} degrees left/right | {n} degrees left; turn left {n} degrees | 5-6-2 |
| A-VECTOR | …, vector to final approach course | vector ILS runway {rw}; vectors for the ILS runway {rw}; vector for spacing; vector for traffic | 5-6-2 |
| A-ACROSS | expect vectors across final for {reason} | — (advisory) | 5-9 |
| A-DIRECT | cleared direct {fix} | proceed direct {fix}; when able, proceed direct {fix} | 4-2-5, 5-6-2 |
| A-OWNNAV | resume own navigation | — | 5-6-2 |
| A-DEVIATE | deviation {n} degrees left/right approved, advise clear of weather | deviations left and right approved | 2-6 |

"Turn left 20" is ambiguous (20 degrees, or heading 020). Ask.

### 8.3 Altitude

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-DESCEND | descend and maintain {alt} | descend to {alt}; down to {alt} | 4-5-7; others common |
| A-CLIMB | climb and maintain {alt} | climb to {alt}; up to {alt} | 4-5-7; others common |
| A-MAINTAIN | maintain {alt} | stay at {alt} | 4-5-7; "stay" common |
| A-PD | descend at pilot's discretion, maintain {alt} | pilot's discretion {alt} | 4-5-7 |
| A-CROSSFIX | cross {fix} at {alt} | cross {fix} at or above/below {alt}; cross {fix} at and maintain {alt} | 4-5-7 |
| A-EXPEDITE | expedite climb/descent | expedite through {alt}; good rate through {alt} | P/CG; "good rate" common |
| A-VFRALT | maintain VFR at or below {alt} | remain at or below {alt}; altitude your discretion | 7-1, 7-6; others common |
| A-SAYALT | say altitude | verify altitude; verify at {alt} | 5-2, 4-5 |

Refuse "climb" to an altitude below the aircraft, and "descend" to one above it. **"Cross {fix}" and "cross runway" are different instructions.** A runway word decides which.

### 8.4 Speed

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-REDUCE | reduce speed to {spd} | slow to {spd}; reduce speed {n} knots; speed {spd} | 5-7-2; "slow to" common |
| A-INCREASE | increase speed to {spd} | — | 5-7-2 |
| A-MAINTSPD | maintain {spd} knots | maintain {spd} knots or greater; do not exceed {spd} knots; maintain present speed | 5-7-2 |
| A-SPDUNTIL | maintain {spd} knots until {fix} | {spd} until {fix}; maintain {spd} knots until {n} mile final | 5-7-2; short form common |
| A-MAXSPD | maintain maximum forward speed | best forward speed | 5-7-2; "best" common |
| A-MINSPD | maintain slowest practical speed | — | 5-7-2 |
| A-RESUMESPD | resume normal speed | — | 5-7-4 |
| A-DELSPD | delete speed restrictions | — | 5-7 |
| A-SAYSPD | say airspeed | say speed | 5-7-2 |

"Maintain 180" without "knots" is ambiguous between speed and altitude. Ask. `do not exceed` is the one accepted "do not".

### 8.5 Approaches

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-EXPECT | expect ILS runway {rw} approach | expect vectors ILS runway {rw}; expect visual approach runway {rw} (advisory) | 4-7-10 |
| A-ILS | cleared ILS runway {rw} approach | cleared for the ILS runway {rw}; cleared ILS runway {rw} | 4-8-1 |
| A-LOC | cleared localizer runway {rw} approach | cleared localizer approach runway {rw} | 4-8-1 |
| A-PTAC | {n} miles from {fix}, turn left/right heading {hdg}, maintain {alt} until established on the localizer, cleared ILS runway {rw} approach | without the position; "until established" alone | 5-9-4 |
| A-JOIN | intercept the localizer runway {rw} | join the localizer; join the runway {rw} localizer | common. **Not an approach clearance** |
| A-STRAIGHT | cleared straight-in ILS runway {rw} approach | — | 4-8-1 |
| A-REPORTEST | report established[ on the localizer] | — | P/CG "report" |
| A-FIELD | airport is at {n} o'clock, {n} miles, report it in sight | report the airport in sight; do you have the field in sight? | 7-4 |
| A-VISUAL | cleared visual approach runway {rw} | cleared for the visual runway {rw} | 7-4-3 |
| A-CIRCLE | circle to runway {rw} | — | 4-8-6 |
| A-CANCELAPP | cancel approach clearance[, {instruction}] | approach clearance cancelled, … | 4-8-1 |
| A-MISSED | execute missed approach | climb and maintain {alt}, turn left heading {hdg} | 5-10-14 |
| A-OFFCOURSE | I show you left/right of the final approach course | {n} miles right of course, say intentions | 5-9 |
| C-CONTACT | contact mcallen tower[, 118.5] | tower 118.5; monitor tower | 2-1-17, 5-9-4 |

- **An approach clearance is never a landing clearance.** Tower must clear the landing.
- **Interception alone is not an approach clearance.** The aircraft follows the localizer and holds altitude.
- An altitude is needed "until established" when the aircraft isn't yet on a published part of the approach (5-9-4). If missing, don't fail the parse. Let the engine have the pilot ask.
- Largest intercept angle is 30°, or 20° when joining less than 2 miles from the approach gate (5-9-2). This belongs in the engine, not the parser.

**Readback:** "Right heading one one zero, maintain two thousand until established, cleared ILS runway one four approach, American twenty-four forty-eight."

### 8.6 VFR service, holding and separation

| ID | Standard form | Also accept | Source |
|---|---|---|---|
| A-VFR | maintain VFR | maintain VFR conditions; remain VFR | 7-1; "remain" common |
| A-PRACTICE | maintain VFR, practice approach approved, no separation services provided | — | 4-8-11 |
| A-PROCEED | proceed {direction}-bound | proceed on course; continue inbound | 3-1-9; others common |
| A-FOLLOW | follow {traffic} | number two, follow the 737 | 7-6-9 |
| A-VISSEP | maintain visual separation | — | 7-2-1 |
| A-HOLDFIX | hold {direction} of {fix}[, as published][, {left/right} turns] | cleared to {fix}, hold {direction} as published | 4-6-1, 4-6-4 |
| A-EFC | expect further clearance {time} | (advisory) | 4-6-1 |

---

## 9. Emergencies and alerts

| ID | Standard form | Also accept | Effect | Build | Source |
|---|---|---|---|---|---|
| E-ACK | roger your emergency | roger mayday; emergency acknowledged | Acknowledged | LATER | common |
| E-NATURE | say nature of emergency[ and intentions] | what is the nature of your emergency? | Pilot answers | LATER | 10-2-1 lists the items |
| E-FUELSOB | say fuel remaining and souls on board | say fuel and souls; say number of people on board | Pilot answers | LATER | 10-2-1 lists fuel and people; wording common |
| E-ASSIST | do you require assistance? | equipment is standing by | Pilot answers, or information | LATER | common |
| T-LAND | runway {rw}, cleared to land, equipment standing by | wind {…}, any runway, cleared to land | Landing clearance. **"any runway" is refused at first** | NOW for a named runway | 3-10-5; extras common |
| E-7700 | squawk 7700 | squawk mayday on 7700 | Emergency code | LATER | 5-2 |
| E-TRAFFIC | traffic alert, {position}, advise you turn left/right[ heading {hdg}] and/or climb/descend immediately | — | Safety alert | LATER | 2-1-6 |
| E-LOWALT | low altitude alert, check your altitude immediately | — | Safety alert | LATER | 2-1-6 |
| E-WINDSHEAR | wind shear alert, … | low level wind shear advisories in effect | Information | LATER | 3-1-8 |

"Minimum fuel" from a pilot is an advisory, not an emergency (P/CG). "Mayday" and "pan-pan" are pilot words; the controller parser must not declare an emergency on hearing them.

---

## 10. What is valid in each phase

Phases are from `world.ts`. An understood instruction that doesn't fit the phase is refused with a reason that names the state.

| Phase | Pilot has just said | Usual next instruction | Also valid |
|---|---|---|---|
| `parked` | request push and start | G-PUSH | G-IFR, G-START, G-HOLDPUSH, C-STANDBY, C-UNABLE, C-APPROVED |
| `pushing` | — | wait | G-HOLDPUSH, G-ADVISE |
| `ready_to_taxi` | ready to taxi | G-TAXI | G-HOLDPOS, C-STANDBY, G-DELAY |
| `taxiing` | — | none needed | G-CROSS (ahead of time), G-HOLDPOS, G-HOLDSHORT, G-REROUTE, C-CONTACT |
| `crossing_hold` | holding short runway 18 at Charlie two | G-CROSS | G-HOLDSHORT, G-HOLDPOS |
| `holding_short` | — | wait, or C-CONTACT tower | G-HOLDSHORT, C-MONITOR |
| `ready_for_departure` | ready for departure | T-TAKEOFF or T-LUAW | G-HOLDSHORT, T-DEPHDG, T-CLOSED |
| `lined_up` | — | T-TAKEOFF | T-CONTHOLD, T-CANCEL, T-TAXIOFF |
| `rolling` | — | none | T-CANCEL |
| `airborne` | — | C-CONTACT departure | T-DEPHDG, T-DEPDIR |
| `final` | on final, full stop | T-LAND | T-CONTINUE, T-GOAROUND, T-CANCELLAND, T-SEQ, T-CHANGERWY |
| `landing` | — | T-EXIT | T-EXITNOW, C-CONTACT ground |
| `exiting` | exiting at Alpha three | C-CONTACT ground | — |
| `vacated` | clear of runway 14 | G-TAXIPLACE | G-HOLDPOS |
| `go_around` | going around | T-SEQ, T-TRAFFICDIR | T-DEPHDG; T-LAND once back on `final` |
| `rejecting` | stopping | T-EXIT | C-CONTACT ground |
| `disabled`, `removed` | — | none | — |

G-CROSS while `taxiing` is refused today; only `crossing_hold` accepts it. Allowing a crossing still ahead on the route is a small change that saves an unnecessary stop.

---

## 11. Easily confused phrases

Each pair needs a test.

| This | Is not this | Difference |
|---|---|---|
| hold position | position and hold (obsolete) | Stop, versus enter the runway |
| line up and wait | cleared for takeoff | Enter only, versus depart |
| hold short runway 14 | cross runway 14 | Opposite |
| continue | cleared to land | Keep coming, versus permission to land |
| cleared ILS runway 14 approach | runway 14, cleared to land | Approach, versus landing |
| expect runway 14 | runway 14, taxi via… | Advisory, versus instruction |
| released for departure | cleared for takeoff | IFR release, versus takeoff |
| start approved | push approved | Engines only, versus movement |
| cleared to Houston as filed | cleared for takeoff | IFR route, versus takeoff |
| right traffic | traffic, right… | Pattern direction, versus an advisory |
| turn left at Alpha three | turn left heading 030 | Taxiway, versus heading |
| cross runway 18 | cross MISSI at 2,000 | Ground crossing, versus altitude restriction |
| squawk standby | stand by | Transponder, versus wait |
| radar contact | contact approach | Identified, versus change frequency |
| contact approach (a type of clearance: "cleared contact approach") | contact approach (change frequency) | "cleared" decides it. Do not support the clearance |
| cancel takeoff clearance | cleared for takeoff | Contains the words "takeoff clearance". Match it first |
| clear of runway 14 | runway 14, cleared to land | Position report, versus clearance |
| 18 (runway) | one eight zero (heading) | Context |
| Charlie two (C2) | Charlie, then two | Always C2 |

---

## 12. Replies when nothing is granted

Say what was wrong and what to say instead. These are the replies the game gives. `{example}` is the same command with the missing piece, or the usual next command for that aircraft, with its callsign.

| Case | Reply |
|---|---|
| Unknown wording | Not understood: "{the player's words}". Try "{example}". |
| Runway missing | Not understood: the runway is missing. Try "{example}". |
| Route missing | Not understood: the taxi route is missing. Try "{example}". |
| No such runway, taxiway or gate | Not understood: there is no runway 15 here. Try "{example}". |
| Question | That was a question, so nothing was issued. Say the instruction as a statement. |
| Conditional | Not understood. An instruction with a condition ("after") is never issued. Wait, then say it. |
| Negated | Not understood. A negated instruction is never issued. Say what you want the aircraft to do. |
| Not an approval | Not understood. "Stand by" is not an approval, so nothing was issued. Try "{example}". |
| Advisory | Advisory only. Nothing was issued. |
| Unknown callsign | American 1523 is not an aircraft you are controlling. Did you mean American 1522? |
| Two aircraft possible | Which American? Say the whole callsign. |
| No aircraft | Which aircraft? Say the callsign or select its strip. |
| Wrong state | {Callsign} is {state}, so that does not apply. |
| Understood, not built | Understood: {instruction in standard form}. This is not simulated yet, so nothing was issued. |
| Parts that do not go together | Not understood: these instructions do not go together. Send them one at a time. Try "{example}". |
| Obsolete phrase | Not understood. "Position and hold" is no longer used. Try "American 1522, line up and wait runway 14". |
| Accepted, but worded differently | Understood as "{instruction in standard form}". {the usual message} |

The example comes from the aircraft's phase, using the "usual next instruction" in §10. For an aircraft on final: *Try "American 2448, cleared to land runway 14".*

Refused transmissions stay in the radio log, and the pilot says nothing unless they were clearly addressed. The unable replies already in `commands.ts` stay.

---

## 13. Build order

### 13.1 Structure

The parser currently turns text into a standard sentence, and `handleTyped` searches that sentence with regular expressions again. That second search is how the free-text bugs in §1.2 get through. **Replace the string with typed intents:**

```ts
type Intent =
  | { id: "G-PUSH"; expectRunway?: Runway }
  | { id: "G-TAXI"; runway: Runway; via: Taxiway[]; crossings: { runway: Runway; at?: Taxiway }[]; holdShort: HoldPoint[] }
  | { id: "G-CROSS"; runway: Runway; at?: Taxiway }
  | { id: "T-LUAW" | "T-TAKEOFF" | "T-LAND"; runway: Runway; prompt?: boolean }
  | { id: "T-CANCEL" | "T-GOAROUND"; reason?: string }
  // one entry per ID in this file
  ;

type ParseResult =
  | { status: "ok"; callsign: string | null; intents: Intent[]; info: Info[] }
  | { status: "advisory"; callsign: string | null; info: Info[] }
  | { status: "refused"; callsign: string | null; reason: RefuseReason; hint?: string };
```

- The parser is a pure function of the text, the position and the known callsigns. It never reads or changes aircraft state.
- The engine takes intents, checks the phase, and applies all or none.
- Log the player's exact words. Store the intents with the transmission so replay never parses again.
- The Claude fallback must return this same `Intent` type and pass the same checks. It runs only for `reason: "unknown_wording"`, never for a question, a negation, a conditional or an unknown callsign.

Suggested files: `src/radio/normalize.ts`, `src/radio/slots.ts` (numbers, taxiways, callsigns), `src/radio/grammar.ts` (phrases), `src/radio/intents.ts` (types), with `interpret.ts` as the entry point and `commands.ts` as the engine side.

### 13.2 Steps

Each step ends with all tests passing and is its own commit.

1. **Close the holes in §1.2.** Add the refusal corpus as tests first and watch them fail. Seven of the eight are in §14.2. The eighth, "hold short of charlie", is in §14.1: it must be understood, but the engine must issue nothing until it can hold an aircraft there.
2. **Normalizing, callsigns and slots** (§3), with unit tests for each table.
3. **Typed intents** for what the engine already does: G-PUSH, G-TAXI, G-CROSS, T-LUAW, T-TAKEOFF, T-CANCEL, T-LAND, T-GOAROUND. Keep the existing engine tests passing.
4. **All NOW phrases**, both word orders, modifiers and information clauses.
5. **Better replies** (§12) and recognition of every SMALL and LATER phrase, with no effect.
6. **SMALL engine changes**, most useful first:
   1. G-TAXIPLACE, so an arrival can reach a gate
   2. G-HOLDPOS and G-CONTINUE
   3. T-CONTINUE and T-CANCELLAND
   4. C-STANDBY, C-UNABLE and C-APPROVED, which need the pilot's open request stored on the aircraft
   5. C-CONTACT and C-MONITOR
   6. G-HOLDSHORT at a runway (done), and holding short of a taxiway
   7. T-EXIT with other exits
   8. Pilot answers: C-SAYAGAIN, C-VERIFY, C-SAYINT, C-TRAFFIC
7. **LATER** groups arrive with their simulation: patterns, then approach vectors, then IFR clearances, then emergencies.

### 13.3 Done when

- Every line in both corpora (§14) gives the expected result.
- No line in the refusal corpus changes any aircraft, checked through `interpret()` in the phase where that instruction would otherwise work.
- Every accepted runway instruction also works with the runway first, the runway last, and with commas removed. (Done for every phrase, and tested in `src/radio/freeform.test.ts`.)
- Every pair in §11 has a test.
- Typecheck, the full test suite and the build pass.
- In the browser, one departure, one flight-school taxi with a crossing, and one arrival can be worked using only the standard forms.

---

## 14. Test corpus

Format: `channel | phrase | result`. Load these from this file or copy them into fixtures. The same lines can serve as the labeled set for measuring the Claude fallback in [llm-parsing-plan.md](llm-parsing-plan.md) step 6.

`+` joins several intents. `status=advisory` means recognized but granting nothing. Every ID in this file has at least one line. Values are shown where a mistake is likely. Aircraft: UAL1234, AAL2448, N123AB. The results cover understanding only; whether an instruction then applies depends on phase and Build status. Loosely worded commands have a list of their own, `src/radio/freeform-phrases.txt`.

### 14.1 Must be understood

```text corpus-accept
ground | United 1234, pushback approved, expect runway 14 | G-PUSH cs=UAL1234 expect=14
ground | United 1234, push approved | G-PUSH cs=UAL1234
ground | United twelve thirty-four, push and start approved | G-PUSH cs=UAL1234
ground | United one two three four, start and push approved, plan runway one four | G-PUSH cs=UAL1234 expect=14
ground | UAL1234 cleared to push | G-PUSH cs=UAL1234
ground | United 1234, McAllen Ground, good morning, pushback approved | G-PUSH cs=UAL1234
ground | United 1234, you can push now | G-PUSH cs=UAL1234
ground | United 1234, start approved | G-START cs=UAL1234
ground | United 1234, start engines, advise when ready to taxi | G-START+G-ADVISE cs=UAL1234
ground | United 1234, hold your push, traffic behind you | G-HOLDPUSH cs=UAL1234
ground | United 1234, stand by | C-STANDBY cs=UAL1234
ground | United 1234, approved as requested | C-APPROVED cs=UAL1234
ground | United 1234, unable, traffic on the ramp | C-UNABLE cs=UAL1234
ground | United 1234, cleared to Houston Intercontinental airport as filed, maintain three thousand, departure frequency 126.55, squawk 4312 | G-IFR cs=UAL1234 alt=3000 freq=126.55 code=4312
ground | United 1234, hold for release, expect one five minute departure delay | G-HFR cs=UAL1234
ground | United 1234, runway 14, taxi via Alpha | G-TAXI cs=UAL1234 rw=14 via=A
ground | United 1234 runway 14 taxi via alpha | G-TAXI cs=UAL1234 rw=14 via=A
ground | United 1234, taxi to runway 14 via Alpha | G-TAXI cs=UAL1234 rw=14 via=A
ground | United 1234, taxi to runway 14 via Alpha, hold short of runway 14 | G-TAXI cs=UAL1234 rw=14 via=A
ground | United 1234, taxi to RWY 14 via taxiway A, hold short runway 14 | G-TAXI cs=UAL1234 rw=14 via=A
ground | United 1234, runway one four, taxi via Delta, Charlie and Alfa | G-TAXI cs=UAL1234 rw=14 via=D,C,A
ground | United 1234, cleared to taxi to runway 14 via Alpha | G-TAXI cs=UAL1234 rw=14 via=A
ground | Skyhawk 123AB, runway 14, taxi via Charlie two, Charlie, Alpha, cross runway 18 at Charlie two | G-TAXI cs=N123AB rw=14 via=C2,C,A cross=18@C2
ground | November one two three alpha bravo, runway 14, taxi via C2, C, A, cross runway 18 | G-TAXI cs=N123AB rw=14 via=C2,C,A cross=18
ground | Cessna 123AB, runway 14, taxi via charlie 2, charlie, alpha, hold short of runway 18 | G-TAXI cs=N123AB rw=14 via=C2,C,A hold=18
ground | N123AB, taxi to runway 14 via charlie one, charlie, alpha, cross runway one eight at charlie one, hold short runway 14 | G-TAXI cs=N123AB rw=14 via=C1,C,A cross=18@C1
ground | United 1234, runway 14, taxi via Alpha, hold short of Charlie | G-TAXI cs=UAL1234 rw=14 via=A hold=C
ground | Skyhawk three alpha bravo, cross runway 18 at Charlie two | G-CROSS cs=N123AB rw=18 at=C2
ground | Cessna 3AB, at charlie two, cross runway 18 | G-CROSS cs=N123AB rw=18 at=C2
ground | N123AB, cross runway 36 at C2 | G-CROSS cs=N123AB rw=36 at=C2
ground | N123AB, cleared to cross runway 18 | G-CROSS cs=N123AB rw=18
ground | N123AB, cross runway 18 at taxiway charlie two without delay | G-CROSS cs=N123AB rw=18 at=C2 prompt
ground | N123AB, hold short of runway 18, traffic, a 737 on two mile final | G-HOLDSHORT cs=N123AB rw=18
ground | N123AB, hold position | G-HOLDPOS cs=N123AB
ground | N123AB, stop | G-HOLDPOS cs=N123AB
ground | N123AB, hold position due to crossing traffic | G-HOLDPOS cs=N123AB
ground | United 1234, continue taxiing | G-CONTINUE cs=UAL1234
ground | United 1234, give way to the Cessna | G-GIVEWAY cs=UAL1234
ground | United 1234, follow the Cessna ahead | G-FOLLOW cs=UAL1234
ground | United 1234, taxi without delay | G-EXPEDITE cs=UAL1234
ground | United 1234, change to runway 32, taxi via Alpha | G-RWYCHANGE cs=UAL1234 rw=32 via=A
ground | American 2448, taxi to the gate via Alpha | G-TAXIPLACE cs=AAL2448 place=gate via=A
ground | American 2448, taxi to gate three via Alpha | G-TAXIPLACE cs=AAL2448 place=3 via=A
ground | N123AB, taxi to the flight school via Alpha, Charlie, Charlie two, cross runway 18 at Charlie two | G-TAXIPLACE cs=N123AB place=flight_school via=A,C,C2 cross=18@C2
ground | United 1234, contact tower 118.5 | C-CONTACT cs=UAL1234 to=tower freq=118.5
ground | United 1234, contact tower, one one eight point five | C-CONTACT cs=UAL1234 to=tower freq=118.5
ground | United 1234, monitor tower | C-MONITOR cs=UAL1234 to=tower
ground | United 1234, read back hold instructions | C-READBACK cs=UAL1234
ground | United 1234, say again | C-SAYAGAIN cs=UAL1234
ground | United 1234, readback correct | C-RBCORRECT cs=UAL1234
ground | United 1234, verify you have information Bravo | C-ATIS cs=UAL1234
tower | United 1234, hold short of runway 14, traffic on one mile final | G-HOLDSHORT cs=UAL1234 rw=14
tower | United 1234, runway 14, line up and wait | T-LUAW cs=UAL1234 rw=14
tower | United 1234, line up and wait runway 14 | T-LUAW cs=UAL1234 rw=14
tower | United 1234, runway one four, line up and wait, traffic, an E175 on five mile final | T-LUAW cs=UAL1234 rw=14
tower | United 1234, runway 14 full length, line up and wait | T-LUAW cs=UAL1234 rw=14
tower | United 1234, continue holding | T-CONTHOLD cs=UAL1234
tower | United 1234, runway 14, cleared for takeoff | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, runway 14, cleared for take-off | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, runway 14, cleared for takeoof | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234 cleared for take off runway one four | T-TAKEOFF cs=UAL1234 rw=14
tower | Runway 14, cleared for takeoff, United 1234 | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, RWY 14, wind 140 at 9, cleared for takeoff | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, wind one four zero at niner, runway 14, cleared for takeoff | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, runway 14, cleared for immediate takeoff | T-TAKEOFF cs=UAL1234 rw=14 prompt
tower | United 1234, runway 14, cleared for takeoff, caution wake turbulence, departing 737 | T-TAKEOFF cs=UAL1234 rw=14
tower | United 1234, fly runway heading, runway 14, cleared for takeoff | T-DEPHDG+T-TAKEOFF cs=UAL1234 rw=14
tower | Skyhawk 123AB, runway 14, cleared for takeoff, left closed traffic approved | T-TAKEOFF+T-CLOSED cs=N123AB rw=14 dir=left
tower | United 1234, cancel takeoff clearance | T-CANCEL cs=UAL1234
tower | United 1234, cancel takeoff clearance, traffic on the runway | T-CANCEL cs=UAL1234
tower | United 1234, stop, cancel takeoff clearance | T-CANCEL cs=UAL1234
tower | United 1234, abort takeoff | T-CANCEL cs=UAL1234
tower | United 1234, contact departure | C-CONTACT cs=UAL1234 to=departure
tower | United 1234, contact departure one two six point five five | C-CONTACT cs=UAL1234 to=departure freq=126.55
tower | American 2448, runway 14, cleared to land | T-LAND cs=AAL2448 rw=14
tower | American 2448, runway 14 cleared to land | T-LAND cs=AAL2448 rw=14
tower | American 2448, cleared to land runway 14 | T-LAND cs=AAL2448 rw=14
tower | american 2448 cleared to land runway one four | T-LAND cs=AAL2448 rw=14
tower | American twenty-four forty-eight, runway one four, cleared to land | T-LAND cs=AAL2448 rw=14
tower | American two four four eight, you're cleared to land runway 14 | T-LAND cs=AAL2448 rw=14
tower | Runway 14, cleared to land, American 2448 | T-LAND cs=AAL2448 rw=14
tower | Runway 14, cleared to land | T-LAND rw=14
tower | American 2448, McAllen Tower, runway 14, wind 140 at 9, cleared to land | T-LAND cs=AAL2448 rw=14
tower | American 2448, runway 14, cleared to land, number two following a Skyhawk on two mile final | T-LAND cs=AAL2448 rw=14
tower | American 2448, number two, runway 14, cleared to land | T-LAND cs=AAL2448 rw=14
tower | American 2448, runway 14, cleared to land, traffic will depart prior to your arrival | T-LAND cs=AAL2448 rw=14
tower | American 2448, runway 14, continue, traffic holding in position | T-CONTINUE cs=AAL2448 rw=14
tower | American 2448, continue approach | T-CONTINUE cs=AAL2448
tower | American 2448, change to runway 32, runway 32 cleared to land | T-CHANGERWY cs=AAL2448 rw=32
tower | American 2448, cancel landing clearance, continue | T-CANCELLAND+T-CONTINUE cs=AAL2448
tower | American 2448, go around | T-GOAROUND cs=AAL2448
tower | American 2448, go around, traffic on the runway | T-GOAROUND cs=AAL2448
tower | American 2448, go around, you appear to be aligned with the wrong runway | T-GOAROUND cs=AAL2448
tower | American 2448, go around, fly runway heading | T-GOAROUND+T-DEPHDG cs=AAL2448
tower | American 2448, verify you are aligned with runway 14 | T-VERIFYRWY cs=AAL2448 rw=14
tower | American 2448, turn left at Alpha three | T-EXIT cs=AAL2448 at=A3 dir=left
tower | American 2448, if able, turn left at alpha 3, contact ground point eight | T-EXIT+C-CONTACT cs=AAL2448 at=A3 dir=left to=ground freq=121.8
tower | American 2448, exit the runway without delay | T-EXITNOW cs=AAL2448
tower | American 2448, when clear, contact ground | C-CONTACT cs=AAL2448 to=ground
tower | Skyhawk 123AB, enter left downwind runway 14, report midfield | T-ENTER+T-REPORT cs=N123AB rw=14 leg=downwind dir=left
tower | Skyhawk 3AB, make straight-in runway 14 | T-STRAIGHT cs=N123AB rw=14
tower | Skyhawk 3AB, extend downwind, I'll call your base | T-EXTEND cs=N123AB
tower | Skyhawk 3AB, make short approach | T-SHORTAPP cs=N123AB
tower | Skyhawk 3AB, turn base | T-BASE cs=N123AB
tower | Skyhawk 3AB, make right three-sixty for spacing | T-360 cs=N123AB dir=right
tower | Skyhawk 3AB, number two, follow the 737 on three mile final | T-SEQ cs=N123AB n=2
tower | Skyhawk 3AB, runway 14, cleared touch-and-go | T-TGO cs=N123AB rw=14
tower | Skyhawk 3AB, runway 14, cleared for the option | T-OPTION cs=N123AB rw=14
tower | Skyhawk 3AB, runway 14, cleared low approach | T-LOWAPP cs=N123AB rw=14
tower | Skyhawk 3AB, traffic, two o'clock, three miles, westbound, a Cessna, two thousand five hundred | C-TRAFFIC cs=N123AB
tower | American 2448, wind 140 at 9 | C-WIND cs=AAL2448
approach | American 2448, squawk 4312 | A-SQUAWK cs=AAL2448 code=4312
approach | American 2448, squawk zero four one two and ident | A-SQUAWK+A-IDENT cs=AAL2448 code=0412
approach | American 2448, ident | A-IDENT cs=AAL2448
approach | American 2448, radar contact, one zero miles northwest of McAllen | A-RADAR cs=AAL2448
approach | American 2448, turn right heading one one zero | A-TURN cs=AAL2448 dir=right hdg=110
approach | American 2448, turn left heading one eight zero | A-TURN cs=AAL2448 dir=left hdg=180
approach | American 2448, fly heading 090 | A-HDG cs=AAL2448 hdg=090
approach | American 2448, fly present heading | A-PRESENT cs=AAL2448
approach | American 2448, turn 20 degrees left | A-DEGREES cs=AAL2448 n=20 dir=left
approach | American 2448, descend and maintain 2,000 | A-DESCEND cs=AAL2448 alt=2000
approach | American 2448, descend and maintain two thousand five hundred | A-DESCEND cs=AAL2448 alt=2500
approach | United 1234, climb and maintain one zero thousand | A-CLIMB cs=UAL1234 alt=10000
approach | United 1234, climb and maintain flight level two three zero | A-CLIMB cs=UAL1234 alt=FL230
approach | American 2448, turn right heading 110, descend and maintain 2000, vector ILS runway 14 | A-TURN+A-DESCEND+A-VECTOR cs=AAL2448 hdg=110 alt=2000 rw=14
approach | American 2448, come right to one one zero, down to two thousand, then expect the ILS one four | A-TURN+A-DESCEND+A-EXPECT cs=AAL2448 hdg=110 alt=2000 rw=14
approach | American 2448, reduce speed to one eight zero | A-REDUCE cs=AAL2448 spd=180
approach | American 2448, maintain 170 knots until LOBIC | A-SPDUNTIL cs=AAL2448 spd=170 fix=LOBIC
approach | American 2448, do not exceed 210 knots | A-MAINTSPD cs=AAL2448 spd=210
approach | American 2448, resume normal speed | A-RESUMESPD cs=AAL2448
approach | American 2448, cleared direct FATOR | A-DIRECT cs=AAL2448 fix=FATOR
approach | American 2448, when able, proceed direct MISSI | A-DIRECT cs=AAL2448 fix=MISSI
approach | American 2448, cross FATOR at or above 2,000 | A-CROSSFIX cs=AAL2448 fix=FATOR alt=2000
approach | American 2448, five miles from MISSI, turn right heading 110, maintain two thousand until established on the localizer, cleared ILS runway one four approach | A-PTAC cs=AAL2448 fix=MISSI hdg=110 alt=2000 rw=14
approach | American 2448, cleared ILS runway 14 approach | A-ILS cs=AAL2448 rw=14
approach | American 2448, cleared for the ILS runway 14 | A-ILS cs=AAL2448 rw=14
approach | American 2448, join the runway 14 localizer | A-JOIN cs=AAL2448 rw=14
approach | American 2448, report the airport in sight | A-FIELD cs=AAL2448
approach | American 2448, cleared visual approach runway 14 | A-VISUAL cs=AAL2448 rw=14
approach | American 2448, cancel approach clearance, climb and maintain 3,000 | A-CANCELAPP+A-CLIMB cs=AAL2448 alt=3000
approach | American 2448, contact McAllen Tower one one eight point five | C-CONTACT cs=AAL2448 to=tower freq=118.5
approach | Skyhawk 123AB, radar service terminated, squawk VFR, frequency change approved | A-TERM+A-SQVFR+C-FREQAPP cs=N123AB
approach | Skyhawk 123AB, maintain VFR at or below 2,500 | A-VFRALT cs=N123AB alt=2500
approach | American 2448, say altitude | A-SAYALT cs=AAL2448
ground | United 1234, roger | C-ROGER cs=UAL1234
ground | United 1234, expect runway 14 | C-EXPECT cs=UAL1234 rw=14 status=advisory
ground | United 1234, remain this frequency | C-REMAIN cs=UAL1234
ground | United 1234, disregard | C-DISREGARD cs=UAL1234
ground | United 1234, how do you hear me? | C-RADIO cs=UAL1234
ground | United 1234, say position | C-SAYPOS cs=UAL1234
ground | United 1234, say intentions | C-SAYINT cs=UAL1234
ground | United 1234, verify runway 14 | C-VERIFY cs=UAL1234 rw=14
ground | United 1234, McAllen altimeter two niner niner two | C-ALTIM cs=UAL1234 altimeter=2992
ground | United 1234, amend altitude, maintain five thousand | G-AMEND cs=UAL1234 alt=5000
ground | United 1234, released for departure | G-RELEASE cs=UAL1234
ground | United 1234, pushback approved, face north | G-PUSHDIR cs=UAL1234 face=north
ground | United 1234, expect a ten minute delay due to landing traffic | G-DELAY cs=UAL1234 status=advisory
ground | United 1234, hold for wake turbulence | G-HOLDFOR cs=UAL1234
ground | United 1234, taxi via Delta, Alpha | G-REROUTE cs=UAL1234 via=D,A
ground | United 1234, turn left on Alpha | G-PROGRESSIVE cs=UAL1234 dir=left on=A
ground | Skyhawk 3AB, runway 14 at Alpha four, taxi via Alpha | G-INTERSECT cs=N123AB rw=14 at=A4 via=A
tower | United 1234, taxi off the runway | T-TAXIOFF cs=UAL1234
tower | United 1234, caution wake turbulence, departing 737 | C-WAKE cs=UAL1234
tower | United 1234, traffic no factor | C-NOFACTOR cs=UAL1234
tower | Skyhawk 3AB, left turn approved | T-DEPDIR cs=N123AB dir=left
tower | Skyhawk 3AB, make right traffic runway 14 | T-TRAFFICDIR cs=N123AB rw=14 dir=right
tower | Skyhawk 3AB, circle the airport | T-CIRCLE cs=N123AB
tower | Skyhawk 3AB, runway 14, cleared stop-and-go | T-SGO cs=N123AB rw=14
tower | Skyhawk 3AB, make this a full stop | T-FULLSTOP cs=N123AB
tower | American 2448, reduce to final approach speed | T-SPEED cs=AAL2448
tower | Skyhawk 3AB, remain outside delta airspace and stand by | T-OUTSIDE cs=N123AB
tower | American 2448, landing gear appears down | T-GEAR cs=AAL2448
tower | American 2448, back-taxi runway 14 | T-BACKTAXI cs=AAL2448 rw=14
tower | American 2448, runway 14, cleared to land, equipment standing by | T-LAND cs=AAL2448 rw=14
tower | American 2448, roger your emergency | E-ACK cs=AAL2448
tower | American 2448, say nature of emergency and intentions | E-NATURE cs=AAL2448
tower | American 2448, say fuel remaining and souls on board | E-FUELSOB cs=AAL2448
tower | American 2448, do you require assistance? | E-ASSIST cs=AAL2448
tower | American 2448, wind shear alert, wind 180 at 25 | E-WINDSHEAR cs=AAL2448
approach | American 2448, squawk 7700 | E-7700 cs=AAL2448
approach | American 2448, traffic alert, twelve o'clock, one mile, advise you turn left immediately | E-TRAFFIC cs=AAL2448 dir=left
approach | American 2448, low altitude alert, check your altitude immediately | E-LOWALT cs=AAL2448
approach | American 2448, squawk standby | A-SQSTBY cs=AAL2448
approach | American 2448, squawk altitude | A-SQALT cs=AAL2448
approach | American 2448, reset transponder, squawk 4312 | A-RESET cs=AAL2448 code=4312
approach | American 2448, radar contact lost | A-LOST cs=AAL2448
approach | American 2448, expect vectors across final for spacing | A-ACROSS cs=AAL2448 status=advisory
approach | American 2448, resume own navigation | A-OWNNAV cs=AAL2448
approach | American 2448, deviation 20 degrees right approved, advise clear of weather | A-DEVIATE cs=AAL2448 n=20 dir=right
approach | American 2448, maintain 3,000 | A-MAINTAIN cs=AAL2448 alt=3000
approach | American 2448, descend at pilot's discretion, maintain two thousand | A-PD cs=AAL2448 alt=2000
approach | American 2448, expedite descent | A-EXPEDITE cs=AAL2448
approach | American 2448, increase speed to two one zero | A-INCREASE cs=AAL2448 spd=210
approach | American 2448, maintain maximum forward speed | A-MAXSPD cs=AAL2448
approach | American 2448, maintain slowest practical speed | A-MINSPD cs=AAL2448
approach | American 2448, delete speed restrictions | A-DELSPD cs=AAL2448
approach | American 2448, say airspeed | A-SAYSPD cs=AAL2448
approach | American 2448, cleared localizer runway 14 approach | A-LOC cs=AAL2448 rw=14
approach | American 2448, cleared straight-in ILS runway 14 approach | A-STRAIGHT cs=AAL2448 rw=14
approach | American 2448, report established on the localizer | A-REPORTEST cs=AAL2448
approach | American 2448, circle to runway 32 | A-CIRCLE cs=AAL2448 rw=32
tower | American 2448, execute missed approach | A-MISSED cs=AAL2448
approach | American 2448, I show you left of the final approach course | A-OFFCOURSE cs=AAL2448 dir=left
approach | Skyhawk 123AB, maintain VFR | A-VFR cs=N123AB
approach | Skyhawk 123AB, maintain VFR, practice approach approved, no separation services provided | A-PRACTICE cs=N123AB
approach | Skyhawk 123AB, proceed northbound | A-PROCEED cs=N123AB dir=north
approach | Skyhawk 123AB, follow the 737 on five mile final | A-FOLLOW cs=N123AB
approach | Skyhawk 123AB, maintain visual separation | A-VISSEP cs=N123AB
approach | American 2448, hold northwest of MISSI as published | A-HOLDFIX cs=AAL2448 fix=MISSI dir=northwest
approach | American 2448, expect further clearance one five one zero | A-EFC cs=AAL2448 time=1510 status=advisory
```

### 14.2 Must grant nothing

`advisory` lines are logged as advisory. All others are refused for the reason shown.

```text corpus-refuse
ground | cross runway 18 at charlie two after the landing cessna | conditional
ground | cross runway 18 at your discretion | unknown_wording
ground | cross runway 18 at charlie two when able | conditional
ground | cross runway 18? | question
ground | N123AB, do not cross runway 18 | negated
ground | N123AB, don't cross runway 18 at charlie two | negated
ground | N123AB, expect to cross runway 18 at charlie two | advisory
ground | N123AB, can you cross runway 18 at charlie two | question
ground | N123AB, cross | missing_runway
ground | N123AB, cross runway 15 | unknown_runway
ground | N123AB, cross runway 18 at bravo | unknown_taxiway
ground | taxi to runway 14 via alpha, hold short runway 14? | question
ground | United 1234, taxi to runway 14 via alpha behind the cessna | unknown_wording
ground | United 1234, taxi to runway 14 via alpha, do not cross charlie | negated
ground | United 1234, taxi to runway 14 via bravo | unknown_taxiway
ground | United 1234, taxi to runway 14 | missing_route
ground | United 1234, runway 14, taxi via alpha, hold short of runway 32 | conflict
ground | United 1234, pushback not approved, stand by | negated
ground | United 1234, expect pushback in five minutes | advisory
ground | United 1234, are you ready to push? | question
ground | United 1234, request push and start | unknown_wording
ground | expect runway 14 | advisory
ground | United 1234, American 2448, hold position | two_aircraft
ground | United 9999, pushback approved | unknown_callsign
tower | cleared to land runway 14? | question
tower | American 2448, cleared to land | missing_runway
tower | American 1234, runway 14, cleared to land | unknown_callsign
tower | American 2448, runway 14, not cleared to land | negated
tower | American 2448, you are not cleared to land runway 14 | negated
tower | American 2448, expect landing clearance runway 14 | advisory
tower | American 2448, runway 14, cleared to land after the departing 737 | conditional
tower | American 2448, runway 15, cleared to land | unknown_runway
tower | American 2448, runway 14, runway 32, cleared to land | conflict
tower | American 2448, runway 18, correction, runway 14, cleared to land | correction
tower | American 2448, runway 14, cleared to land, hold short of runway 18 | unsupported_restriction
tower | American 2448, are you clear of runway 14? | question
tower | American 2448, do not go around | negated
tower | American 2448, go around due to traffic, disregard, cleared to land runway 14 | conflict
tower | United 1234, cleared for takeoff | missing_runway
tower | United 1234, you are not cleared for takeoff runway 14 | negated
tower | United 1234, expect takeoff clearance runway 14 in two minutes | advisory
tower | United 1234, ready for takeoff runway 14? | question
tower | United 1234, runway 14, cleared for takeoff when the cessna is clear | conditional
tower | United 1234, runway 14, line up and wait behind landing traffic | conditional
tower | United 1234, runway 14, position and hold | obsolete
tower | United 1234, taxi into position and hold runway 14 | obsolete
tower | United 1234, runway 14, line up and wait, cleared for takeoff | conflict
tower | United 1234, runway 14 at charlie, cleared for takeoff | unsupported_restriction
tower | United 1234, do not cancel takeoff clearance | negated
tower | 1234 | unknown_wording
tower | United 1234 | unknown_wording
approach | American 2448, squawk 4812 | invalid_number
approach | American 2448, squawk 431 | invalid_number
approach | American 2448, turn right heading 370 | invalid_number
approach | American 2448, turn left 20 | ambiguous_number
approach | American 2448, maintain 180 | ambiguous_number
approach | American 2448, descend and maintain two | ambiguous_number
approach | American 2448, expect ILS runway 14 approach | advisory
approach | American 2448, not cleared ILS runway 14 approach | negated
tower | American 2448, runway 14, cleared to land, hold short of Charlie | T-LAHSO: refuse the whole thing; never a plain landing clearance
```

---

## 15. Open decisions

Defaults let implementation start without waiting. The user can change any of them.

1. **Missing runway.** Default: ask for it. The user has said an error for an incomplete command is fine.
2. **Strictness about word choice.** Decided on 29 December: any wording is accepted if its meaning is certain, and nothing is guessed. [freeform-commands-plan.md](freeform-commands-plan.md) says how.
3. **Handoffs.** Aircraft switch from Ground to Tower on their own today. Decided: handoffs are automatic. Aircraft switch from Ground to Tower on their own, and "contact tower" is optional. The alternative, that aircraft wait to be told, is not used.
4. **"Understood as…" line.** Decided on 29 December: it is shown only when the wording differed from the standard form.
5. **Route "via C2, A" from the flight school.** The graph satisfies it over the apron, crossing nothing. Default: leave it, but consider refusing routes where named taxiways aren't connected.
6. **Go-around with an extra instruction that isn't simulated.** Default: go around, and the pilot says unable to the rest. This is the only exception to all-or-nothing.

---

## 16. Sources

All FAA pages were read on 24 December 2026. Phrase wording was checked against them, except entries marked **common**.

**FAA Order JO 7110.65CC, Air Traffic Control**

- [2-1 General](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_1.html): frequency changes, requests, traffic, safety alerts
- [2-4 Radio communications](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_4.html): readbacks, numbers, callsigns
- [2-6 Weather](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_6.html), [2-7 Altimeter](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_7.html), [2-9 ATIS](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_9.html)
- [3-1 Tower general](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_1.html)
- [3-7 Taxi](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_7.html), [3-8 Spacing](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_8.html), [3-9 Departures](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_9.html), [3-10 Arrivals](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_10.html)
- [4-2 Clearances](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_2.html), [4-3 Departure](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_3.html), [4-5 Altitude](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html), [4-6 Holding](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_6.html), [4-7 Arrival](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_7.html), [4-8 Approach clearance](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_8.html)
- [5-1 Radar general](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_1.html), [5-2 Transponder](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_2.html), [5-3 Identification](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_3.html), [5-6 Vectoring](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_6.html), [5-7 Speed](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_7.html), [5-9 Radar arrivals](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_9.html), [5-10 Radar approaches](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_10.html)
- [7-1 Visual general](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_1.html), [7-2 Visual separation](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_2.html), [7-4 Visual approaches](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_4.html), [7-6 VFR radar service](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_6.html)
- [10-1](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap10_section_1.html) and [10-2 Emergencies](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap10_section_2.html)

**Other FAA**

- [AIM 4-3 Airport operations](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap4_section_3.html): taxi does not authorize entering the assigned runway
- [Pilot/Controller Glossary](https://www.faa.gov/air_traffic/publications/atpubs/pcg_html/)

**Informal wording**

- [SKYbrary, Pushback](https://skybrary.aero/articles/pushback) and [Immediate takeoff clearances](https://skybrary.aero/articles/immediate-takeoff-clearances)
- [AVweb, Towered Field Ops](https://avweb.com/features/towered-field-ops/)

These three were seen as search summaries, not read in full. Entries marked **common** otherwise rest on general knowledge of how controllers talk, so a pilot or controller should look them over.

A two-part number such as `2-9` or `5-3` cites the section, not one paragraph.
