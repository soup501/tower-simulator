# Implementation plan: one desk, the traffic pattern, and inbound approach

Written 24 December 2026 for an agent that has not seen the earlier conversation. Read all of §1–§4 before changing code. Then work through the stages in §14 in order.

This plan replaces §1 and §2 of [engine-plan.md](engine-plan.md). Where it conflicts with [implementation-spec.md](implementation-spec.md), this plan wins, because the user asked for these changes later.

## Contents

1. [What to build](#1-what-to-build)
2. [Rules for working in this repository](#2-rules-for-working-in-this-repository)
3. [How the code works today](#3-how-the-code-works-today)
4. [Problems in today's code that affect this work](#4-problems-in-todays-code-that-affect-this-work)
5. [Part A: one desk](#5-part-a-one-desk)
6. [Part B: shared flight model](#6-part-b-shared-flight-model)
7. [Part C: typed airborne instructions](#7-part-c-typed-airborne-instructions)
8. [Part D: the traffic pattern](#8-part-d-the-traffic-pattern)
9. [Part E: inbound approach](#9-part-e-inbound-approach)
10. [Part F: more than three aircraft](#10-part-f-more-than-three-aircraft)
11. [Part G: separation and incidents](#11-part-g-separation-and-incidents)
12. [Part H: interface](#12-part-h-interface)
13. [Phrase support table](#13-phrase-support-table)
14. [Build order](#14-build-order)
15. [Tests](#15-tests)
16. [Browser check](#16-browser-check)
17. [Assumptions and defaults](#17-assumptions-and-defaults)
18. [Not in this plan](#18-not-in-this-plan)

---

## 1. What to build

McAllen Control is a browser air traffic control game set at McAllen, Texas (KMFE). The player is the controller. Simulated pilots call in, and the player types instructions.

Three things are being added.

**One desk.** Today the player picks Ground, Tower or Approach before each transmission. That is tedious. After this change there is one text box. The game works out the category from what was said and which aircraft it was said to, then labels the log entry "Ground", "Tower" or "Approach". The user's words: "depending on the transmission i send, it should auto categorize it into 'ground', 'tower', 'approach'".

**The traffic pattern.** The flight school Skyhawk can stay in the pattern, fly upwind, crosswind, downwind, base and final, do touch-and-goes, and be spaced around jets. The player can extend its downwind, call its base turn, tell it to follow another aircraft, and clear it for touch-and-go, the option or a full stop.

**Inbound approach.** Airline arrivals appear 15 to 20 miles out. The player gives headings, altitudes and speeds, clears them for the ILS, and they fly it. A bad vector or a missing clearance means the aircraft flies through the final approach course.

### What a finished session looks like

All of this from one text box, never choosing a position:

```text
AAL2448  [Approach] Valley Approach, American twenty-four forty-eight, one eight miles north, level four thousand, information Bravo.
You      American 2448, turn right heading 220, descend and maintain 2000        -> logged as Approach
AAL2448  [Approach] Right heading two two zero, descend and maintain two thousand, American twenty-four forty-eight.
N123AB   [Tower]    McAllen Tower, Skyhawk one two three alpha bravo, holding short runway one four, ready for departure, closed traffic.
You      Skyhawk 3AB, runway 14, cleared for takeoff, left closed traffic approved  -> logged as Tower
You      American 2448, turn left heading 165, maintain 2000 until established, cleared ILS runway 14 approach -> Approach
AAL2448  [Tower]    McAllen Tower, American twenty-four forty-eight, MISSI inbound, ILS runway one four.
You      Skyhawk 3AB, extend downwind, I'll call your base                      -> Tower
You      American 2448, runway 14, cleared to land                             -> Tower
You      Skyhawk 3AB, turn base, number two, runway 14, cleared touch and go    -> Tower
```

---

## 2. Rules for working in this repository

1. **Do not commit or push unless the user asks.** If they ask, end commit messages with the attribution line your own instructions give.
2. **Much of the current work is uncommitted.** `src/radio/families/`, `recognized.ts`, `spoken.ts`, `taxiways.ts`, several tests and three plan documents are untracked. Never run `git checkout`, `git restore`, `git stash`, `git clean` or `git reset` on them. Before you start, run `git status --short` and keep the list.
3. If asked to push, the repository already selects `~/.ssh/id_rsa_pers` through `core.sshCommand`. Do not change it.
4. API keys belong in `.envrc`, which is git-ignored. Never put one in client code or a `VITE_` variable. This plan needs no key and no network access.
5. **Run all three checks after every stage:** `npx vitest run`, `npx tsc -b`, `npm run build`. Baseline on 24 December 2026: 502 tests pass, and the typecheck and build are clean.
6. The simulation must stay deterministic. Do not use `Math.random`, `Date.now`, timers or network calls in `src/sim`, `src/airport` or `src/radio`.
7. `step()` and the command functions are pure. They return new worlds and never mutate their input.
8. The TypeScript target is ES2020. `Array.prototype.at`, `Object.groupBy` and `findLast` do not typecheck.
9. Do not add dependencies.
10. macOS `sed -i` needs a suffix argument. Use your editing tools instead.
11. Do not weaken a test to make it pass. §15.1 lists every existing test that is meant to change and why. If another one fails, treat that as a bug in your change.

### Domain rules that must survive

These come from §2 of [phraseology-catalog.md](phraseology-catalog.md).

- **The whole sentence must match.** One leftover word refuses the transmission.
- **Never drop a restriction.** If the game can't do part of what was said, it issues nothing. There is one exception, for go-around (§7.6).
- **Questions, negations and expectations grant nothing.**
- **An approach clearance is not a landing clearance.** Joining the localizer is not an approach clearance.
- **The runway must be stated** for takeoff, landing and touch-and-go.
- **An unknown callsign never falls back to the selected aircraft.**
- **The controller may create a conflict.** The parser never blocks a bad idea. The simulation decides what happens and records it.

One catalog rule is being retired: rule 13, "only the right position can issue it". See §5.6.

---

## 3. How the code works today

| File | Role |
|---|---|
| `src/sim/world.ts` | Types, scenarios, `step(world)` at 100 ms per tick, all movement |
| `src/sim/safety.ts` | Runway occupancy, incidents, collisions on runway 14/32 |
| `src/airport/kmfe.ts` | Surface graph, runway geometry, `findRoute`, spoken names |
| `src/radio/interpret.ts` | Entry point: `interpret(world, channel, raw, selectedId)` |
| `src/radio/rules.ts` | `normalize`, `stripInformation`, `parseStandard(raw)` |
| `src/radio/spoken.ts` | "two thousand" to `2000`, "one one zero" after "heading" to `110` |
| `src/radio/recognized.ts`, `families/*` | Phrases that are understood but have no effect |
| `src/radio/commands.ts` | `handleTyped`: applies a canonical command string to the world |
| `src/ui/traffic.ts` | Status text, waiting calls, sample instructions, sample transit aircraft |
| `src/ui/draw.ts` | Canvas maps: surface and airspace |
| `src/ui/RadioPanel.tsx`, `src/App.tsx` | Log, strips, text box, channel buttons |

### Path of a transmission

1. `App` calls `interpret(world, channel, text, selected)`.
2. `unknownCallsign` refuses a callsign that isn't on the desk.
3. `parseStandard` returns one of `ok` (a canonical command string), `recognized`, `advisory` or `unclear`.
4. For `ok`, `handleTyped` finds the aircraft, checks the phase, changes state and logs the readback.
5. Anything else is logged and changes nothing.

### Coordinates

There are two frames. Mixing them up is the most likely source of bugs.

| Frame | Meaning |
|---|---|
| `pos.x`, `pos.y` | Meters east and north of the runway 14/32 midpoint |
| `u`, `v` | Meters along runway 14 and to its northeast. `uvToXY(u, v)` converts |

- The runway 14 threshold is `THRESHOLD_U = -1085.09`. Arrivals come from **more negative** `u` and fly toward positive `u`.
- `v > 0` is northeast, the terminal side. It is on the **left** of an aircraft flying runway 14, so **left traffic is `v > 0`**.
- `headingDeg` is **true**. Controllers speak **magnetic**.
- In the model, runway 14 points 140.61° true. Its charted course is 137° magnetic. So true = magnetic + 3.61. Runway 18 independently gives 3.9, which supports the figure.

### Measured timings

| Event | Value |
|---|---|
| Arrival scenario starts | 2.0 NM from the threshold, 743 ft |
| Go-around decision point | 315 m before the threshold (`SHORT_FINAL_U`) |
| Untouched arrival goes around | Tick 507 (50.7 s) |
| It is back on final | Tick 2655 |
| Runway 14 exit used by every landing | A3, 824 m past the threshold |

---

## 4. Problems in today's code that affect this work

Each was confirmed by running the code. Fix them in the stage named.

| # | Problem | Fix in |
|---|---|---|
| 1 | **A Skyhawk flies final at 130 kt.** `APPROACH_MS` is used for every type, in `arrivalFinal`, `goAround`, `flyCircuit` and the decision-point test in `step()` | Stage 2 |
| 2 | **Departures fly straight on forever.** An `airborne` aircraft never turns, stops at 3,000 ft and is never removed | Stage 2 |
| 3 | **"Go around, fly runway heading" does nothing.** It is only recognized, so the aircraft keeps landing. The catalog says the go-around must happen | Stage 3 |
| 4 | **"Turn base", "make straight in" and "cleared ILS" are read back but change no flight path.** `approachCleared` is set and never read | Stages 4, 5 |
| 5 | **The sequence number is discarded.** `stripInformation` deletes `number two, follow …`. "Number two, follow the 737 on three mile final, runway 14, cleared to land" is refused outright | Stage 3 |
| 6 | **Callsigns are hardcoded in three places:** `CALLSIGNS` in `rules.ts`, `pickAircraft` in `commands.ts`, and the airline patterns in `interpret.ts` | Stage 6 |
| 7 | **The radio panel crashes on a new aircraft.** `RadioPanel` reads `info.route` from `FLIGHT_INFO`, which only has four entries | Stage 6 |
| 8 | **`parked` always reads "Gate 3 · Push requested"**, even for an aircraft that has just arrived at gate 6 | Stage 4 |
| 9 | **`pendingOn` treats every parked aircraft as calling.** It should test `pendingRequest` | Stage 1 |
| 10 | **An unknown id in the strip list is shown as SAMPLE.** Removing an aircraft from `world.aircraft` while it is selected would mislabel it | Stage 2 |
| 11 | `roll()` lifts off by distance from the threshold. An aircraft touching down 900 m along would lift off at once | Stage 4 |

---

## 5. Part A: one desk

Build this first. It removes manual handoffs, so the pattern and approach work is simpler.

### 5.1 Behavior

- There is one text box and no position selector.
- Every transmission is categorized as Ground, Tower or Approach. The category is a **label**, not a permission.
- Any aircraft hears any transmission. "On Tower, not Ground" errors no longer exist.
- The log still shows a Ground, Tower or Approach chip on every entry.
- Pilots still address "McAllen Ground", "McAllen Tower" or "Valley Approach". That keeps the flavor and costs the player nothing.
- "Contact tower" and similar phrases stay valid but are never needed.

### 5.2 How the category is chosen

Use the first rule that gives an answer.

1. **Runway and pattern wording is Tower.** This wins over everything else, so "go around, climb and maintain 2000" and "fly runway heading, runway 14, cleared for takeoff" are Tower.
2. **Surface wording is Ground.**
3. **Heading, altitude, speed, transponder and approach wording is Approach** if the aircraft is flying. If it is on the ground, this is an IFR clearance ("maintain three thousand, squawk 4312"), so it is Ground.
4. **Otherwise use the aircraft's state.** "Roger", "stand by", "say again", "hold short", "contact tower", "wind 140 at 9" and "turn left at Alpha three" have no fixed owner.
5. **With no aircraft and no wording clue,** use Tower.

State to category:

| Category | Phases |
|---|---|
| Ground | `parked`, `pushing`, `ready_to_taxi`, `taxiing`, `crossing_hold`, `vacated` |
| Tower | `holding_short`, `ready_for_departure`, `lined_up`, `rolling`, `rejecting`, `landing`, `exiting`, `final`, `go_around`, `pattern`, `disabled`, `removed` |
| Approach | `inbound` |
| Approach or Tower | `airborne`: Tower below 1,500 ft MSL, Approach above |

### 5.3 Reference code: `src/radio/position.ts`

This was run against the 209 accepted phrases in the catalog. Results are in §5.4. `body` is the normalized text from `normalize(raw).body` with "take off" joined as "takeoff".

```ts position-ref
export type Position = "ground" | "tower" | "approach";

const TOWER = /\b(?:cleared (?:for (?:immediate )?)?takeoff|takeoff clearance|abort takeoff|line up and wait|cleared to land|clear to land|landing clearance|go(?:ing)? around|missed approach|touch and go|stop and go|low approach|option|full stop|closed traffic|remain in the pattern|downwind|crosswind|base|short approach|(?:left|right) traffic|three sixty|360|two seventy|270|circle the airport|taxi off the runway|exit the runway|back taxi|continue approach|landing gear|check gear|gear appears|delta airspace|class delta|final approach speed|aligned with runway)\b|^runway \d\d, continue|^(?:make straight in|straight in approved)|^(?:left|right) turn approved/;

const GROUND = /\b(?:push|pushback|start approved|taxi|taxiing|cross runway|gate|hold position|hold for|give way|intersection departure|released for departure|face (?:north|south|east|west))\b|^via /;

const APPROACH = /\b(?:heading|climb|descend|descent|squawk|ident|radar|ils|localizer|visual approach|approach clearance|vectors?|direct|knots|airspeed|speed|altitude|navigation|deviations?|vfr|proceed|missi|fator|lobic|gashs|oyicu|sanca|degrees|established|final approach course|circle to runway|further clearance|visual separation)\b|\bmaintain \d/;

// Category from the wording alone, or null when the words fit any position.
export function positionFromWords(body: string): Position | null {
  if (TOWER.test(body)) return "tower";
  if (GROUND.test(body)) return "ground";
  if (APPROACH.test(body)) return "approach";
  return null;
}

const GROUND_PHASES = ["parked", "pushing", "ready_to_taxi", "taxiing", "crossing_hold", "vacated"];
const ON_SURFACE = [...GROUND_PHASES, "holding_short", "ready_for_departure", "lined_up"];

// Category from what the aircraft is doing.
export function positionFromState(ac: { phase: string; altFt: number }): Position {
  if (GROUND_PHASES.includes(ac.phase)) return "ground";
  if (ac.phase === "inbound") return "approach";
  if (ac.phase === "airborne") return ac.altFt >= 1500 ? "approach" : "tower";
  return "tower";
}

export function categorize(body: string, ac?: { phase: string; altFt: number }): Position {
  const words = positionFromWords(body);
  // A heading or altitude given to an aircraft on the ground is part of its IFR clearance.
  if (words === "approach" && ac && ON_SURFACE.includes(ac.phase)) return "ground";
  return words ?? (ac ? positionFromState(ac) : "tower");
}
```

### 5.4 What the catalog says about this

The accept corpus in [phraseology-catalog.md](phraseology-catalog.md) §14.1 already labels every phrase with a position, so it doubles as a test set. The code above, run on 24 December 2026 with ground lines treated as a parked aircraft, gave:

| Result | Lines |
|---|---|
| Category from words, matches the catalog | 163 |
| No clue in the words, so state decides | 45 |
| Category from words, differs from the catalog | 1 ("execute missed approach") |

Four phrases needed a decision:

| Phrase | Decision |
|---|---|
| "cleared to Houston … maintain three thousand … squawk 4312" to a parked aircraft | Ground, by the on-surface rule |
| "amend altitude, maintain five thousand" to a parked aircraft | Ground, same rule |
| "hold short of runway 14, traffic on one mile final" | Removed from the Ground pattern. State decides: Tower at the runway, Ground while taxiing |
| "execute missed approach" | Tower. **Edit the corpus line's channel from `approach` to `tower`** |

### 5.5 Which aircraft is meant

The rule gets simpler, and safer.

1. A callsign in the transmission decides it.
2. Otherwise the **selected** aircraft, whatever it is doing.
3. Otherwise, if exactly one aircraft is in the resolved category, that one.
4. Otherwise refuse: "Which aircraft? Say the callsign or select its strip."

Today rule 2 applies only when the selected aircraft is on the chosen frequency. If it isn't, the game silently picks another. Without a position selector, that would let "runway 14, cleared to land", typed with United selected at the gate, clear American. **Do not reassign.** Refuse it and help the player:

> UAL1234 is parked, so that does not apply. Did you mean American 2448? Say the callsign or select its strip.

Add the "Did you mean" part only when exactly one other aircraft is in a phase where that instruction could apply.

### 5.6 Code changes

**`src/radio/interpret.ts`**

- New signature: `interpret(w: World, raw: string, selectedId?: string): CommandResult`. The channel parameter goes away.
- Resolve the aircraft first, then the category, then pass the category to `handleTyped` as its `channel` argument.
- Delete the "is on Tower, not Ground" branch.
- In `unclearMessage`, delete the Approach branch. The question and negation messages stay.
- Every `logRadio` call uses the resolved category.
- Add `position: Position` to `CommandResult`, so the interface can show it.

**`src/radio/commands.ts`**

- Keep `handleTyped(w, channel, raw, selectedId, command)`. `world.test.ts` calls it directly, and the conditions such as `channel === "tower" && /land/` still tell instructions apart.
- Delete the early "Valley Approach control is not simulated yet" return.
- `pickAircraft`: use the selected aircraft regardless of frequency, as in §5.5. Keep the "only aircraft on this frequency" fallback.
- `contact ground|tower|approach|departure`: always accept for a known aircraft. If it is already there, reply "Already with Tower" with `ok: true`. Match optional frequencies and the "McAllen" prefix, which `rules.ts` currently sends to the recognized families ("contact McAllen Tower one one eight point five").
- After any accepted instruction, set the aircraft's `frequency` to the resolved category, unless the instruction itself set it.

**`src/sim/world.ts`**

- Widen `Aircraft.frequency` to `"ground" | "tower" | "approach"`. Its meaning changes to "the position this pilot last spoke with". Nothing may use it to refuse an instruction.

**`src/ui/traffic.ts`**

- `pendingOn` returns the wider type. A parked aircraft is waiting only when `pendingRequest` is true.

**`src/App.tsx` and `src/ui/RadioPanel.tsx`**: see §12.1.

**Catalog and spec**

- Catalog §2: replace rule 13 with "The desk is combined. Any position's instruction is accepted, and the category is worked out from the words and the aircraft."
- Catalog §14.2: move the three `wrong_position` lines to the accept corpus with their correct channel. They are "ground | United 1234, runway 14, cleared for takeoff", "ground | American 2448, runway 14, cleared to land" and "approach | American 2448, runway 14, cleared to land". If the accept corpus already has the same phrase, just delete the line.
- Catalog §12: remove the "Wrong frequency" row.
- Catalog §15 decision 3: record that handoffs are automatic.
- `implementation-spec.md` §1 "Positions" row, and the README: one sentence each saying the player no longer selects a position.

### 5.7 Mixed transmissions

One transmission may contain parts from two categories only when all its parts parse together (§7). For example "cleared ILS runway 14 approach, runway 14, cleared to land" is reasonable on a combined desk and is labelled Tower, because Tower wording wins. A surface instruction combined with an airborne one is refused by the parser, since no grammar accepts it.

---

## 6. Part B: shared flight model

Both the pattern and approach need aircraft that turn, climb and change speed over time. Build this once.

### 6.1 Approach

- An airborne aircraft has **targets**: heading, altitude and speed.
- Each tick, one function decides the targets (a vector, the localizer or a pattern leg) and another moves the aircraft toward them within its limits.
- `pos` is updated from true heading and speed. `u` and `v` are then recomputed from `pos`. This applies to `airborne`, `inbound`, `pattern` and `go_around`.
- `final`, `landing`, `rolling` and `rejecting` keep the current scheme, where `u` is advanced and `pos` follows. Existing tests set `u` directly on those phases.
- Wind is ignored. Ground speed equals indicated speed, and heading equals track. The weather panel's wind stays a fixture.

### 6.2 Performance: `src/sim/perf.ts`

| Field | Jet (B737, E175) | Light (C172) |
|---|---|---|
| Speed change | 1 kt per second | 1 kt per second |
| Descent | 1,500 ft/min | 700 ft/min |
| Climb | 2,400 ft/min | 720 ft/min |
| Turn rate | 3° per second | 6° per second |
| Pattern altitude | 1,600 ft MSL | 1,100 ft MSL |
| Pattern width (`W`) | 3,704 m (2 NM) | 1,200 m |
| Base turn, meters before threshold (`baseAft`) | 4,630 m (2.5 NM) | 1,300 m |
| Line-tracking distance (`L`) | 900 m | 300 m |
| Final-capture tolerance | 60 m | 40 m |
| Downwind / base / final speed | 170 / 150 / 130 kt | 90 / 75 / 65 kt |

Climb rates match today's `climbFtPerTick` values. Pattern altitudes follow AIM 4-3-3: about 1,000 ft above the ground for propeller aircraft and 1,500 ft for turbine aircraft, with a field elevation of 107 ft. These are tuned game values, not certified performance.

The Skyhawk's turn rate must stay near 6° per second. At 3° per second and 90 kt, a turn from upwind to downwind needs about 1,770 m, which is wider than its pattern.

### 6.3 Reference code: `src/sim/flight.ts`

```ts flight-ref
export const KT = 0.514444;
export const NM = 1852;
export const FIELD_ELEV_FT = 107;
export const COURSE_MAG = 137; // charted ILS runway 14 course
const RAD = Math.PI / 180;

export interface FlightPerf {
  accelKts: number; decelKts: number;   // knots per second
  climbFpm: number; descentFpm: number;
  turnDps: number;                      // degrees per second
}
export interface FlightState { x: number; y: number; headingDeg: number; speedKt: number; altFt: number }
export interface Targets { headingDeg: number; speedKt: number; altFt: number; turn?: "left" | "right" }

export const norm360 = (a: number) => ((a % 360) + 360) % 360;
// Signed shortest turn from `from` to `to`, -180..180. Positive is right.
export const angleDiff = (to: number, from: number) => ((to - from + 540) % 360 + 360) % 360 - 180;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// Moves one aircraft toward its targets for dt seconds. Headings are true.
export function fly(s: FlightState, t: Targets, p: FlightPerf, dt: number): FlightState {
  let error = angleDiff(t.headingDeg, s.headingDeg);
  // A commanded direction is obeyed even when it is the long way round.
  if (t.turn === "right" && error < -1) error += 360;
  if (t.turn === "left" && error > 1) error -= 360;
  const headingDeg = norm360(s.headingDeg + clamp(error, -p.turnDps * dt, p.turnDps * dt));
  const speedKt = s.speedKt + clamp(t.speedKt - s.speedKt, -p.decelKts * dt, p.accelKts * dt);
  const altFt = s.altFt + clamp(t.altFt - s.altFt, (-p.descentFpm * dt) / 60, (p.climbFpm * dt) / 60);
  const m = speedKt * KT * dt;
  return { x: s.x + Math.sin(headingDeg * RAD) * m, y: s.y + Math.cos(headingDeg * RAD) * m, headingDeg, speedKt, altFt };
}

// Heading that joins and follows a line. `left` is how far left of the line the aircraft is, in
// meters, looking along `courseDeg`. A smaller `lookaheadM` joins more sharply.
export function trackLine(left: number, courseDeg: number, lookaheadM: number, maxAngle = 45): number {
  return norm360(courseDeg + clamp(Math.atan(left / lookaheadM) / RAD, -maxAngle, maxAngle));
}

export const turnRadiusM = (speedKt: number, turnDps: number) => (speedKt * KT) / (turnDps * RAD);

// Altitude on a 3 degree path, `distM` meters from the threshold.
export const glideFt = (distM: number) => FIELD_ELEV_FT + (Math.tan(3 * RAD) * Math.max(0, distM)) / 0.3048;
```

Notes:

- `trackLine` takes the offset to the **left** of the direction of travel. For the runway 14 course that is `v`. For left downwind, flying the opposite way, it is `-(v - W)`. Getting this sign wrong makes the aircraft spiral away.
- Clear `turn` once the aircraft is within 1° of the target. Otherwise a later correction could go the long way round.
- Add `xyToUV(p)` to `kmfe.ts`: `u = p.x * RUNWAY_DIR.x + p.y * RUNWAY_DIR.y`, and the same with `RUNWAY_NORMAL` for `v`.
- Compute `COURSE_TRUE` from `RUNWAY_DIR` and set `MAG_VAR = COURSE_TRUE - COURSE_MAG`. Provide `magToTrue` and `trueToMag`. Convert once when an instruction is applied, and once when a heading is displayed or spoken. Heading 000 is spoken and shown as 360.
- `Aircraft.speedMs` stays in meters per second. Convert at the edge of `fly`.

### 6.4 Changes to existing movement

- **`arrivalFinal`:** use the aircraft's own speed, easing toward its final speed. Altitude becomes "hold level until the glide path comes down to you, then follow it": the target is `min(current altitude, glideFt(distance))`, limited by descent rate. Today altitude snaps to the glide path, which would make an aircraft at 2,000 ft and 8 miles jump to 2,650 ft.
- **`step()`:** the decision-point test must use `ac.speedMs * TICK_SECONDS`, not `APPROACH_MS * TICK_SECONDS`.
- **`landingRoll`** stays the same for every type.
- **`airborne`:** climb on runway heading to 3,000 ft and accelerate to 200 kt for jets or 80 kt for the Skyhawk. Accept vectors as in §9.6.
- **Leaving:** when a departure is more than 20 NM from the airport, set a new phase, `gone`. Keep the record for the end-of-shift review. Hide `gone` aircraft from the maps, strips and safety checks. If the selected aircraft goes, select the next one waiting for a reply.

### 6.5 New state on `Aircraft`

Group it so ground aircraft carry nothing extra.

```ts
export type Phase = /* existing */ | "inbound" | "pattern" | "gone";

interface Aircraft {
  // existing fields …
  flight?: {
    assigned: { headingDeg?: number; turn?: "left" | "right"; altFt?: number; speedKt?: number };  // true heading
    directTo?: FixId;
    localizer?: "armed" | "captured";     // told to intercept, or cleared for the approach
    established?: boolean;
    approachCleared?: boolean;            // move the existing top-level field here
    holdUntilEstablishedFt?: number;
    calls: string[];                      // one-time calls already made, e.g. "through_localizer"
  };
  pattern?: {
    side: "left" | "right";
    leg: "entry" | "upwind" | "crosswind" | "downwind" | "base" | "final_turn";
    entry?: "downwind" | "base" | "straight_in";
    extend?: boolean;                     // no base turn until told
    short?: boolean;
    orbit?: { turn: "left" | "right"; remainingDeg: number };
    sequence?: number;
    followId?: string;
    remaining: number;                    // touch-and-goes the pilot still wants
    reported: string[];                   // calls made on this circuit
  };
  landingType?: "land" | "touch_and_go" | "stop_and_go" | "low_approach" | "option";
  rollFromU?: number;                     // where this takeoff roll began
  wantsClosedTraffic?: boolean;
}
```

Keep `landingCleared` as the yes-or-no permission. `landingType` says what it permits. Clear both on go-around, on "cancel landing clearance" and after each touch-and-go.

`Record<Phase, …>` maps such as `PHASE_TEXT` will fail to typecheck until you add the new phases. Also search for places that list phases by hand: `isAirborne`, `pendingOn`, `sampleInstruction`, `statusText`, `onRunway`, and the `sub` label in `drawAirspace`.

### 6.6 Files

Do not add all this to `world.ts`. Keep `world.ts` for types, scenarios and the tick, and add:

| File | Contents |
|---|---|
| `src/sim/perf.ts` | Performance table by type |
| `src/sim/flight.ts` | The reference code above |
| `src/sim/pattern.ts` | `advancePattern(ac, world)` |
| `src/sim/approach.ts` | `advanceInbound(ac, world)` |
| `src/airport/procedures.ts` | Fixes, gate, magnetic conversion |

`advance()` gets the start-of-tick world as an extra argument. Following traffic needs to see other aircraft, and reading the old world keeps the result independent of update order.

---

## 7. Part C: typed airborne instructions

### 7.1 Why not extend the command strings

The current path turns text into one canonical sentence, then searches it again. That can't carry "turn right heading 110, maintain 2000 until established, cleared ILS runway 14 approach" without losing or misreading a part. Airborne instructions use typed values instead. Existing ground and runway commands keep their strings.

### 7.2 Types: `src/radio/air.ts`

```ts
export type AirInstruction =
  // Approach
  | { kind: "heading"; mag: number; turn?: "left" | "right" }
  | { kind: "present_heading" }
  | { kind: "turn_degrees"; degrees: number; turn: "left" | "right" }
  | { kind: "altitude"; feet: number; verb: "climb" | "descend" | "maintain"; untilEstablished?: boolean }
  | { kind: "speed"; value: number | "normal" | "slowest" | "present"; until?: { fix: FixId } | { mileFinal: number } }
  | { kind: "direct"; fix: FixId }
  | { kind: "intercept_localizer" }
  | { kind: "cleared_ils" }
  | { kind: "cancel_approach" }
  | { kind: "missed_approach" }
  // Tower
  | { kind: "takeoff"; runway: string }
  | { kind: "closed_traffic"; side: "left" | "right" }
  | { kind: "enter"; leg: "downwind" | "base"; side: "left" | "right"; runway: string }
  | { kind: "straight_in"; runway: string }
  | { kind: "extend_downwind" }
  | { kind: "short_approach" }
  | { kind: "turn_base" }
  | { kind: "orbit"; turn: "left" | "right"; degrees: 270 | 360 }
  | { kind: "sequence"; number: number; follow?: TrafficDescription }
  | { kind: "landing"; type: LandingType; runway: string }
  | { kind: "full_stop" }
  | { kind: "continue" }
  | { kind: "go_around" }
  // Understood, no flight effect
  | { kind: "report"; position: string }
  | { kind: "info"; text: string };
```

`ParseResult` gains one variant:

```ts
| { status: "air"; callsign: string | null; instructions: AirInstruction[]; phrase: string }
```

`phrase` is the readable standard form, for messages.

### 7.3 Parsing

`parseAir(body)` runs in `parseCore` after the existing exact matches and the land-and-hold-short refusal, and before `recognize(body)`.

1. Start from the normalized body **before** `stripInformation`, so sequence numbers and traffic descriptions survive.
2. Remove only leading station names, courtesy words, wind and altimeter. Convert these to `info` where useful.
3. Split into clauses on commas and "then", keeping `runway 14,` with the clause after it. `recognized.ts` already has the pattern: `(?<!runway \d\d), (?:then )?`.
4. Also split before an instruction verb when no comma was typed: "turn left heading 180 descend and maintain 2000". Split before `turn`, `fly heading`, `descend`, `climb`, `reduce speed`, `increase speed`, `cleared`, `number`, `extend`, `make`, `report`. Do not split "descend and maintain" or "climb and maintain".
5. Match each clause against one table. Every clause must match, or `parseAir` returns null and the text falls through to the recognized families and then to "Not understood".
6. Reject the whole transmission if two clauses conflict: two different headings, two altitudes, two runways, or a landing clearance together with a go-around.
7. A transmission containing only `info` and `report` stays `recognized`.

Reuse the slot checks in `families/approach_basic.ts` and `families/pattern.ts`. Export them instead of copying them.

### 7.4 Values

| Slot | Accept | Refuse |
|---|---|---|
| Heading | Three digits, 001–360. 000 means 360 | 370, two digits, "turn left 20" |
| Altitude | 1,500–17,000 ft in hundreds; in the game, 2,000 is the lowest vector altitude (§9.6) | "maintain 180", "descend and maintain two" |
| Speed, jet | 130–250 kt | Outside that, the pilot is unable |
| Speed, Skyhawk | 60–110 kt | Same |
| Fix | FATOR, MISSI, LOBIC | GASHS, OYICU, SANCA: stay recognized, not simulated |
| Runway | 14 only, for landing and the pattern | 32, 18, 36: pilot says unable |

"Maintain 170 knots" is a speed. "Maintain 2000" is an altitude. "Maintain 180" is neither and is refused.

### 7.5 Applying: all or nothing

`applyAir(world, aircraftId, instructions, raw, position)`:

1. Work on a copy of the aircraft.
2. Check and apply each instruction **in order**, against the copy as changed so far. For "descend and maintain 2000, cleared ILS", the clearance is checked against the new altitude.
3. If any instruction can't be followed, discard the copy. The pilot says "Unable, {reason}, {callsign}." Nothing changes.
4. If all pass, commit the copy and log **one** readback covering every part, in the order given.

### 7.6 Go-around exception

"Go around" at the start of a transmission is always carried out, even when a later part can't be. For "go around, fly runway heading, climb and maintain 2000":

- Do the go-around.
- Apply heading and altitude if possible.
- If a later part isn't possible or isn't understood, still go around, and have the pilot say "Going around, unable {part}."
- **If the rest contains a contradiction, refuse everything.** "Go around due to traffic, disregard, cleared to land runway 14" is in the refuse corpus and must stay refused. Contradiction words: `disregard`, `cleared`, `not`, `don't`, `correction`.
- "Do not go around" never matches, because it does not start with "go around".

### 7.7 Readbacks

Build these with one function per instruction in `src/radio/readback.ts`. Numbers are spoken digit by digit for headings and speeds, and in group form for altitudes.

| Instruction | Readback part |
|---|---|
| Heading 110, turn right | right heading one one zero |
| Descend and maintain 2,500 | descend and maintain two thousand five hundred |
| Reduce speed to 170 | reduce speed to one seven zero |
| Maintain 2,000 until established | maintain two thousand until established |
| Cleared ILS | cleared ILS runway one four approach |
| Closed traffic | left closed traffic |
| Extend downwind | extending downwind |
| Touch and go | runway one four, cleared touch and go |
| Number two, follow the 737 | number two, traffic in sight |

Capitalize the first part and end with the callsign. Pilots always read back correctly. The game never invents a wrong readback.

### 7.8 Commands to remove from the old path

Delete these from both `rules.ts` and `commands.ts`, since they only acknowledge: "turn base", "make straight in", "cleared ILS runway 14 approach" and "missed approach". Leave plain "go around", "cleared to land runway 14" and "cleared for takeoff runway 14" on the string path, because `world.test.ts` uses them directly. Have both paths call the same helper functions so behavior can't drift apart.

---

## 8. Part D: the traffic pattern

### 8.1 Geometry

Everything is in runway coordinates. `s` is `+1` for left traffic and `-1` for right traffic.

```text
          downwind  <------------------------------ v = s * W
              |                                   ^
       base   |                                   |  crosswind
              v                                   |
   final  ----=======[ 14 ------------ 32 ]=======-  upwind
          u = threshold - baseAft
```

| Leg | Steer | Altitude | Next leg when |
|---|---|---|---|
| `upwind` | `trackLine(v, course, L)` | Climb to pattern altitude | Past the departure end (`u > 1085`) and within 300 ft of pattern altitude |
| `crosswind` | course − 90 × `s` | Climb or hold | `v × s ≥ W − turnRadius(speed)` |
| `downwind` | `trackLine(-(v − s × W), course + 180, L)` | Hold pattern altitude until abeam the threshold (`u ≤ THRESHOLD_U`), then descend | `u ≤ THRESHOLD_U − baseAft`, unless extended or following |
| `base` | course + 90 × `s` | Descend | `v × s ≤ 1.1 × turnRadius(speed)` |
| `final_turn` | `trackLine(v, course, L)` | Descend on the glide path | Within the capture tolerance of the centerline and 6° of course. Then phase `final` |

**Check the sign of `trackLine` for right traffic with a test.** The formula above is the same for both sides. It works because the offset is measured from the line `v = s × W`.

Descent after abeam: target altitude is `min(pattern altitude, glideFt(distance left to fly))`. Distance left is the remaining downwind, plus the base leg, plus the final. An extended downwind therefore stays level until it needs to descend.

When changing to `final`, set `v = 0`. The jump is at most the capture tolerance and is not visible on the regional map.

### 8.2 Expected timings

These come from running the §6.3 code with the §6.2 numbers. Use them as test targets with about 10% tolerance.

| Case | Crosswind | Downwind | Base | On final |
|---|---|---|---|---|
| Skyhawk, left or right | 58 s, u = 1,337, 801 ft | 81 s | 175 s, 772 ft | 220 s, 1,221 m out, 317 ft, 65 kt |
| Skyhawk, extended 2 NM | same | same | 255 s, 1,100 ft | 300 s, 4,925 m out, 954 ft |
| Skyhawk, short approach (`baseAft` 900 m) | same | same | 166 s, 873 ft | 212 s, 822 m out, 343 ft (95 ft above the glide path) |
| Jet go-around | 34 s | 68 s | 175 s, 1,541 ft | 259 s, 3,812 m out, 764 ft, 130 kt |

Seconds are from liftoff for the Skyhawk and from the start of the go-around for the jet. Left and right circuits must mirror each other exactly.

### 8.3 Getting into the pattern

**From takeoff.** "Runway 14, cleared for takeoff, left closed traffic approved", in either order. Also accept closed traffic on its own while the aircraft is holding short, lined up or climbing. At liftoff, an aircraft with approved closed traffic goes to phase `pattern`, leg `upwind`. Without approval it departs as `airborne`.

If the pilot asked for closed traffic and was only cleared for takeoff, the readback adds "requesting closed traffic". If there is still no answer at 2 NM past the runway, it departs. Do not grant it silently. "Past the runway" is measured along the runway axis from the departure end (decided; the sim does this).

**From outside.** A visiting Skyhawk calls 8 to 10 miles out:

> McAllen Tower, Skyhawk five seven two mike charlie, one zero miles northeast, two thousand, inbound, touch and goes.

| Instruction | Path |
|---|---|
| Enter left downwind runway 14 | Fly to a point abeam midfield, 1,500 m outside the downwind line, at pattern altitude. Then join downwind |
| Enter left base runway 14 | Fly to `u = THRESHOLD_U − baseAft`, `v = s × 3 NM`. Then fly base |
| Make straight-in runway 14 | Fly to 3 NM final on the centerline. Then `final_turn` |

If the entry side is across the airport, fly to the point directly at pattern altitude plus 500 ft, then descend. A `pattern` aircraft with leg `entry` flies straight to its entry point.

With no instruction, the aircraft circles 5 NM out, outside Class D, and calls again every 60 seconds. That follows the Class D rule that a pilot needs two-way contact before entering.

### 8.4 Going around

Replace `goAround`'s fixed waypoints and `flyCircuit` with the pattern:

- Phase is `go_around` on the upwind leg, then `pattern` from crosswind.
- Left traffic by default. Keep the side for an aircraft already in the pattern.
- Clear `landingCleared`, `landingType` and any `extend` or `short` setting.
- The existing test that an untouched arrival goes around and later returns to `final` must still pass.
- Delete the `circuit` field and `flyCircuit` when nothing uses them.

### 8.5 Instructions

| Instruction | Valid when | Effect |
|---|---|---|
| Extend downwind | `crosswind` or `downwind` | Sets `extend`. No base turn until "turn base" |
| Turn base | `downwind`, at or past abeam the threshold | Clears `extend` and `followId`, starts base now. Before abeam: "Unable, not yet abeam the numbers" |
| Make short approach | `upwind` through `downwind` | Sets `baseAft` to 900 m for this circuit |
| Make left or right 360 / 270 | `pattern` except `final_turn`, or `inbound` | Turns that many degrees at the normal rate, then resumes the leg |
| Make left or right traffic | `pattern` on `upwind`, `go_around`, or before takeoff | Sets the side. Later in the circuit the pilot is unable |
| Number two, follow {traffic} | `pattern`, `inbound` | See §8.6 |
| Runway 14, continue | `pattern`, `final` | Acknowledged. **Never** a landing clearance |
| Report {position} | `pattern`, `inbound` | Pilot calls once at that point |
| Go around | `final`, or `pattern` on `base` or `final_turn` | §8.4 |
| Landing clearances | `final`, or `pattern` on `downwind`, `base`, `final_turn` | §8.7 |

Controllers often clear an aircraft to land on downwind or base, so allow it there. Today it only works on `final`.

### 8.6 Following traffic

`TrafficDescription` holds an optional airline or aircraft type, and an optional position ("three mile final", "base", "downwind").

- Match it against flying aircraft other than the addressed one. "The 737" matches type B737, "the E175" matches E175, "American" matches the airline, and "Skyhawk" or "Cessna" matches C172.
- Exactly one match: store `followId`. The pilot says "number two, traffic in sight".
- No match, or more than one: the pilot says "negative contact". Store the sequence number but no `followId`, and do not delay the base turn. Do not claim to see traffic that isn't there.
- While following, the pilot does not turn base until the leader has landed, or has passed abeam on final and is at least 1.5 NM closer to the runway along the path.
- If the leader goes around or leaves, clear `followId`. The pilot calls: "traffic no longer in sight, continuing downwind", and extends until told.

Plain "number two" with no traffic is information only.

### 8.7 Landing types

| Clearance | At the decision point | After touchdown |
|---|---|---|
| Cleared to land | Lands | Rolls out and exits at A3 |
| Cleared touch-and-go | Lands | At 45 kt or after 8 seconds, whichever is first, takes off again |
| Cleared stop-and-go | Lands | Brakes to a stop, waits 5 seconds, takes off |
| Cleared low approach | Does not land | Climbs from 50 ft over the threshold into `upwind` |
| Cleared for the option | Lands | Touch-and-go while `remaining > 0`, otherwise full stop |
| None | Goes around | — |

- A touch-and-go goes `landing` → `rolling` → `pattern` (`upwind`). It counts as on the runway throughout.
- Set `rollFromU` when the second takeoff roll begins, so the aircraft needs about 200 m before lifting off. `roll()` must measure from `rollFromU ?? THRESHOLD_U`.
- `checkRunwayEvents` spots a takeoff by speed going from zero. A touch-and-go never stops, so it won't be counted as a second takeoff. The landing check already covers an occupied runway. A stop-and-go does stop and should be checked again.
- Subtract one from `remaining` after each circuit. At zero, the pilot's next call says "full stop".
- "Make this a full stop" sets `remaining` to 0. If the aircraft was already cleared for a touch-and-go, change `landingType` to `land`. Never create a clearance that wasn't there.
- Jets decline touch-and-go, stop-and-go and the option: "Unable, full stop."

### 8.8 Pilot calls

Each is made once per circuit. Use `pattern.reported` to prevent repeats.

| When | Call |
|---|---|
| Ready at the hold | "…holding short runway one four, ready for departure, closed traffic." |
| Midfield downwind (`u` crosses 0) | "…midfield left downwind runway one four, touch and go." |
| Extended 3 NM without a base call | "…still on downwind, request base." |
| Turning final without clearance | "…final runway one four, touch and go." |
| Going around | Existing text |

A pattern aircraft counts as waiting from its midfield call until it has a landing clearance.

### 8.9 After landing

A full-stop Skyhawk reaches `vacated` at A3 and is taxied to the flight school with "taxi to general aviation parking via …", which already works. On arriving at `FS`, it should read "Parked at the flight school", not "Gate 3 · Push requested".

---

## 9. Part E: inbound approach

### 9.1 Data: `src/airport/procedures.ts`

| Fix | Role | Published distance (I-MFE DME) | Used in the game, from the threshold |
|---|---|---|---|
| FATOR | Start of the approach | 12.4 NM | 11.3 NM |
| MISSI | Final approach fix | 6.8 NM | 5.7 NM |
| LOBIC | Step-down fix | 2.7 NM | 1.6 NM |
| Approach gate | 1 NM outside MISSI, at least 5 NM from the threshold | — | 6.7 NM |

All lie on the runway 14 extended centerline: `u = THRESHOLD_U − distance`, `v = 0`.

**The right-hand distances are estimates.** They assume the DME reads 1.1 NM at the threshold. One check supports it: a 3° path is near 2,000 ft at MISSI, and 2,000 ft is the published altitude there. In the game's own glide path, which crosses the threshold at field elevation, 2,000 ft is reached at 5.94 NM and MISSI reads 1,922 ft. [airport-and-traffic.md](airport-and-traffic.md) warns against turning DME distances into positions, so put this in a comment and mark it as an approximation in the Help panel.

### 9.2 How an arrival flies: `advanceInbound`

Each tick, in this order:

1. **Choose heading.** Captured localizer, then an active orbit, then direct to a fix, then the assigned heading, then the present heading.
2. **Choose altitude.** The assigned altitude. Once captured **and** cleared, `min(assigned, glideFt(distance))`.
3. **Choose speed.** An assigned speed, or the pilot's own: 210 kt beyond 15 NM, 180 inside 15 NM, 160 once established, 130 from 5 NM. An assigned speed ends at the stated fix or mile, and always at 5 NM.
4. Call `fly`, then recompute `u` and `v`.
5. Check for localizer capture, crossings, calls and leaving the area.

### 9.3 Localizer capture

`armed` is set by "cleared ILS runway 14 approach" or "intercept the localizer". Capture happens on the first tick when **all** of these hold:

- the localizer is `armed`
- the aircraft is before the threshold and within 18 NM of it
- it is heading toward the centerline, or is already within 60 m of it
- its intercept angle, `|heading − course|`, is within the limit

| Where the current track meets the centerline | Largest angle |
|---|---|
| 2 NM or more outside the gate (beyond 8.7 NM) | 60° |
| Less than 2 NM outside the gate (6.7 to 8.7 NM) | 30° |
| Inside the gate | No capture. Pilot calls and asks for a new vector |

These limits were from FAA JO 7110.65CC 5-9-2 and were relaxed on purpose: the 1,500 m offset rule and the 30° limit refused arrivals that were converging on the localizer, so a capture from a 60° intercept from 8 NM off now works. Allow 1° of tolerance.

The game enforces the limit by refusing the capture beyond it. Vectoring still matters inside the gate and for angles past the limit.

After capture, steer with `trackLine(v, COURSE_TRUE, 1500)`. The aircraft is `established` when it is within 15 m of the centerline and 1° of the course. That takes about 70 seconds from capture.

| Condition | What happens |
|---|---|
| Captured and cleared | Holds altitude until the glide path reaches it, then descends. Phase becomes `final` when established |
| Captured, not cleared (told only to intercept) | Follows the localizer level. Calls "established on the localizer, request approach clearance" |
| Not armed, crosses the centerline | Keeps its heading. Calls "through the localizer, request further instructions" |
| Angle too steep | Flies through. Calls "unable to intercept, through the localizer" |
| Above the glide path by more than 500 ft at MISSI | Calls "too high for the approach" and flies the missed approach |

An aircraft in `final` sits on the centerline by definition. Everything that already works on final then applies: landing clearance, cancel, decision point, go-around, landing roll.

### 9.4 Automatic handoff

There is no handoff duty. When an established, cleared aircraft passes MISSI, its label changes to Tower and the pilot calls:

> McAllen Tower, American twenty-four forty-eight, MISSI inbound, ILS runway one four.

That call makes it a waiting aircraft until it gets a landing clearance. "Contact tower" said earlier makes the call happen 3 seconds after the readback instead. Either way it happens once.

A landing clearance is accepted at any time after the approach clearance, even before MISSI. This is a combined desk.

### 9.5 A worked example with verified numbers

The opening arrival. Distances are from the threshold, and `v` is the offset to the northeast.

Start: `u = THRESHOLD_U − 16 NM`, `v = +8 NM`, heading 180 magnetic, 210 kt, 4,000 ft. That is 17.9 NM north and 4.3 NM west of the airport.

| Time | Instruction or event |
|---|---|
| 0 s | "Turn right heading 220, descend and maintain 2000, reduce speed to 180" |
| 110 s | `v` = 2.5 NM. "Turn left heading 165, maintain 2000 until established, cleared ILS runway 14 approach, reduce speed to 170" |
| about 190 s | Captures 15.0 NM out, at 2,000 ft (relaxed capture rule) |
| about 260 s | Established 9.9 NM out, no overshoot |
| about 5.9 NM out | Meets the glide path and starts down |

From the other side: start at `u = THRESHOLD_U − 14 NM`, `v = −7 NM`, heading 050. Turn to heading 110 when `v` reaches −2.5 NM. It captures 13.6 NM out and is established at 8.7 NM (relaxed capture rule).

Two failures, which must stay failures:

- Heading 180 with an approach clearance from the first start is a 43° intercept. It captures beyond 8.7 NM under the relaxed limit.
- The first example **without** the clearance must fly through and call.

### 9.6 Checking instructions

| Instruction | Pilot is unable when |
|---|---|
| Any heading, altitude or speed | Not flying, or in `landing` or `final` below 1,000 ft. "Unable, on short final" |
| Descend below 2,000 ft while `inbound` | Always. "Unable, minimum vectoring altitude is two thousand" |
| "Climb" to a lower altitude, or "descend" to a higher one | Always. Name the current altitude |
| Speed outside the type's range | Always. Name the limit |
| Cleared ILS | Not `inbound` or `final`, on the ground, or already past MISSI and not established |
| Cleared ILS without an altitude "until established" | Never unable. Keep the assigned altitude until established |
| Direct to a fix | Not flying |

The 2,000 ft floor is a **game value**, chosen because it is the published segment altitude. It is not the real minimum vectoring altitude, which this project does not have. Say so in a comment and in Help.

How instructions replace each other:

- A new heading cancels "direct", an orbit and a captured localizer. If the aircraft was already cleared, keep the clearance and re-arm the localizer. That is how a heading and an ILS clearance work in one transmission, in either order.
- **Exception:** a heading given to an aircraft that is already `established` cancels its approach clearance. The readback adds "approach clearance cancelled", and the phase goes from `final` back to `inbound`.
- "Cancel approach clearance" disarms the localizer. The aircraft keeps its present heading and altitude.
- "Resume normal speed" clears the assigned speed.

A departure in `airborne` takes the same heading, altitude and speed instructions. It is not offered the ILS until it is `inbound`, and nothing makes that change in this version.

### 9.7 Missed approach

"Go around" from an ILS keeps today's behavior: a left visual circuit back to final. It suits the game and an existing test needs it.

"Execute missed approach" flies a simplified version of the published procedure:

1. Phase `go_around`. Climb on runway heading to 1,500 ft.
2. Phase `inbound`. Left turn, climb to 2,000 ft, direct MISSI. Approach clearance cleared.
3. Circle left at MISSI. The pilot calls "missed approach, request vectors". The player can vector it again from there.

The real hold is a racetrack. A circle is a simplification.

### 9.8 Aircraft nobody talks to

An arrival with no instructions flies its present heading and altitude.

| Point | Behavior |
|---|---|
| 60 s after first call, no reply | Repeats the call once |
| Crosses the centerline | "Through the localizer, request further instructions" |
| 25 NM from the airport and outbound | "Leaving your area", then phase `gone`. Listed in the end-of-shift review as "left the area without landing". It is not a safety incident |

---

## 10. Part F: more than three aircraft

### 10.1 Aircraft carry their own details

Move `FLIGHT_INFO` (route, squawk, kind) onto `Aircraft`. Give every aircraft a color from a fixed palette of at least eight, assigned in order when it appears. Existing aircraft keep their current colors. Every lookup must survive an unknown id.

### 10.2 Callsigns: `src/radio/callsigns.ts`

Build recognizers from the aircraft in the world, following catalog §3.2.

- `normalize(raw, aircraft?)` and `parseStandard(raw, aircraft?)` take an optional list. Without it, use the three current aircraft, so existing tests keep working.
- Airline forms for AAL2448: `american 2448`, `aal 2448`, `aal2448`, group form "twenty four forty eight", and digit by digit.
- Registration forms for N572MC: full number with `november`, `n`, `skyhawk` or `cessna`, spoken or typed. The last-three form ("skyhawk 2MC") is accepted only when no other aircraft ends the same way.
- `pickAircraft` then uses the parsed callsign. Delete its regular expressions.
- Extend `unknownCallsign` to any registration and to `united` or `american` with any number.
- Never spawn two flights whose numbers differ by one digit, or two registrations with the same last three characters.

### 10.3 Scenarios

| Scenario | Traffic |
|---|---|
| `departure`, `ga`, `arrival` | Unchanged. The tests depend on them |
| `pattern` (new) | N123AB at the flight school, wants closed traffic with three touch-and-goes. AAL2448 on a 10 NM final to work around |
| `approach` (new) | AAL2448 from §9.5. A second arrival, AAL1522, from the west 150 seconds later |
| `shift` | Keep for tests. United at the gate, N123AB, American on final |
| `busy` (new, becomes the default) | United at gate 3, N123AB wanting closed traffic, AAL2448 inbound, then spawned arrivals |

New aircraft names: AAL1522 and UAL678 are real MFE flight numbers listed in [airport-and-traffic.md](airport-and-traffic.md). N572MC is the example in the spec.

### 10.4 Spawning

`World` gains `seed: number`, `rng: number` and `nextSpawnTick?: number`. Use a small seeded generator such as mulberry32, and store its state in the world so a run repeats exactly.

- First extra arrival at 4 minutes. After that, one every 3 to 5 minutes.
- At most 3 `inbound` aircraft and 8 active aircraft.
- Entry points: north (as in §9.5), northeast (Houston flights), and west (the §9.5 alternate). **Never spawn or route traffic from the south.** The Mexican border is only a few miles away.
- A new arrival must be at least 5 NM from, or 1,000 ft above or below, every other flying aircraft. If it isn't, wait 30 seconds and try again.
- Before an arrival can land there must be somewhere to park. If all six gates are full, stop spawning.

Gate occupancy does not exist yet. Add a minimal version: a gate is taken when a parked aircraft's `node` is that gate, or a taxiing aircraft's last path node is. "Taxi to gate 3" while it is taken gets "Unable, gate three is occupied". Aircraft that have been parked for 2 minutes after arriving become `gone`, which frees the gate.

---

## 11. Part G: separation and incidents

Add to `src/sim/safety.ts`. These are game rules, and nothing here blocks an instruction.

| Incident | Condition |
|---|---|
| `loss_of_separation` | Two airline aircraft, both `inbound` or `final`, are less than 3 NM apart **and** less than 1,000 ft apart vertically |
| `mid_air` | Any two flying aircraft within 150 m horizontally and 200 ft vertically. Both become `removed` |

- 3 NM is the FAA terminal radar minimum within 40 miles of the antenna (5-5-4).
- **Record each event once.** Store the active pairs in the world. Add an incident when a pair first loses separation, and clear the pair only after 3.2 NM or 1,100 ft is regained. Without this, the list gains ten entries per second.
- Do not apply the 3 NM rule to the Skyhawk or to departures. Visual traffic in the pattern is not separated that way.
- Keep the runway rules. A following arrival still goes around when the runway is occupied.
- `checkRunwayEvents` reads `before.aircraft[a.id]`. A spawned aircraft has no "before", so guard against `undefined`.
- Add titles to `TITLES`, and update the sentence in the end-of-shift panel that says airborne separation is not checked.

---

## 12. Part H: interface

### 12.1 Radio panel (Part A)

- Remove the Ground / Tower / Approach buttons, the `channel` state in `App`, and the `channel` prop.
- Put **waiting calls** in their place: one button per aircraft waiting for a reply, such as "AAL2448 · Approach". Clicking it selects the aircraft. Longest wait first. When empty, show "No calls waiting".
- The text box label becomes "Transmit to AAL2448", following the selection.
- While typing, show the category under the box: "Goes out as Tower". Use the same `categorize` function as `interpret`. Hide it when the box is empty. It is a hint only.
- After sending, the status line shows the result as it does now.
- Keep the category chip on log entries, including the frequency in its tooltip.
- `restart()` no longer sets a channel.
- Update the Help panel. It says to choose the aircraft first and that Approach is not implemented. Add examples for the pattern and approach.

### 12.2 Regional map

- Add a range control: 15 NM (today's view) and 25 NM. Default to 25 when the scenario has inbound aircraft. The scale is `k` in `drawAirspace`.
- Draw FATOR, MISSI and LOBIC as small triangles with labels, and the approach gate as a short tick across the centerline. The centerline must reach at least 18 NM.
- Tags show callsign, then altitude, an arrow for climb or descent, and speed in tens: `2,000 ↓ 17`. For the selected aircraft, add assigned heading and altitude.
- For the selected aircraft, draw a line one minute ahead. That is the main tool for judging an intercept.
- Leave a short trail: the last 5 positions, one every 10 seconds. Keep it in the interface, not in `World`.
- Tags must not cover each other for the opening traffic. Offsetting the lower one is enough.
- Replace the `a.phase === "final" ? "↓" : …` label with one based on actual vertical movement.

### 12.3 Pattern visibility

A 1,200 m pattern is about 15 pixels wide on the 25 NM view, which is unreadable. On the airport surface map, also draw flying aircraft that are below 2,000 ft and inside the visible area, with an altitude tag and a lighter outline so they don't look like taxiing aircraft. Check that clicking them selects them. The full circuit is larger than the surface map, so add a 5 NM range to the regional map too.

### 12.4 Status text and samples

- Add status text for the new phases: "Inbound · heading 220 · 2,000 ft", "ILS 14 · established", "Left downwind", "Left base · cleared touch-and-go".
- `sampleInstruction` should return a sensible next instruction for each new state. It can use the numbers in §9.5 for an arrival. Every sample must be accepted by `interpret`. Add a test for that.
- Keep the `N218VT` sample transit unless it gets in the way. It must stay labelled as a sample.

---

## 13. Phrase support table

All of these are already in the catalog and already parse as `recognized`. This plan gives them an effect.

| Catalog ID | After this plan |
|---|---|
| T-CLOSED, T-ENTER, T-STRAIGHT, T-TRAFFICDIR | Works |
| T-EXTEND, T-SHORTAPP, T-BASE, T-360, T-SEQ, T-REPORT | Works |
| T-TGO, T-SGO, T-LOWAPP, T-OPTION, T-FULLSTOP, T-CONTINUE | Works |
| T-GOAROUND with extra instructions | Works |
| T-DEPHDG | Works for runway heading and assigned headings |
| A-TURN, A-HDG, A-PRESENT, A-DEGREES, A-DIRECT | Works |
| A-DESCEND, A-CLIMB, A-MAINTAIN | Works |
| A-REDUCE, A-INCREASE, A-MAINTSPD, A-SPDUNTIL, A-MINSPD, A-RESUMESPD | Works |
| A-ILS, A-PTAC, A-JOIN, A-CANCELAPP, A-MISSED, A-REPORTEST | Works for runway 14 |
| A-VECTOR, A-RADAR, A-SQUAWK, A-IDENT, A-EXPECT | Pilot acknowledges. No flight effect |
| C-CONTACT | Works, optional |
| A-VISUAL, A-LOC, A-CIRCLE, A-HOLDFIX, A-CROSSFIX, A-PD, A-DEVIATE | Unchanged: understood, not simulated |
| T-CIRCLE, T-OUTSIDE, T-SPEED, T-CHANGERWY, T-LAHSO | Unchanged |

Update the Build column in the catalog as each one lands.

---

## 14. Build order

Each stage leaves the game playable and all checks passing. Do not start one until the previous is green.

**Stage 1: one desk (Part A, §12.1).**
Add `position.ts` and its tests. Change `interpret`. Update tests per §15.1. Remove the buttons and add waiting calls. Update the catalog, spec and README.
*Done when* a departure, a flight school taxi with a crossing, and an arrival can all be worked without choosing a position.

**Stage 2: flight model (Part B).**
Add `perf.ts`, `flight.ts` and `xyToUV`. Make `final` use the aircraft's own speed. Make departures climb, turn when told and leave. Add the `gone` phase.
*Done when* the existing arrival tests still pass, a Skyhawk flies final at 65 kt, and a departure reaches `gone`.

**Stage 3: typed instructions (Part C).**
Add `air.ts` and `readback.ts`. Support headings, altitudes and speeds for `airborne` aircraft, and go-around with extra instructions.
*Done when* "fly heading 090, climb and maintain 5000" turns a departure, and a transmission with one impossible part changes nothing.

**Stage 4: pattern (Part D, §12.3).**
Build in this order: legs, go-around on the new legs, closed traffic from takeoff, touch-and-go, extend and turn base, following, other landing types, entry from outside. Add the `pattern` scenario.
*Done when* the Skyhawk completes three touch-and-goes and a full stop, then taxis to the flight school.

**Stage 5: approach (Part E, §12.2).**
Build in this order: procedures data, `inbound` with vectors, capture, glide path, automatic handoff, missed approach, unattended aircraft. Add the `approach` scenario.
*Done when* the example in §9.5 works from the text box, and both failure cases fail as described.

**Stage 6: traffic (Parts F and G).**
Generated callsigns, aircraft details and colors, separation incidents, spawning, gate occupancy, the `busy` scenario. Generated callsigns must come before a second American flight appears. If Stage 5's second arrival needs them, do §10.1 and §10.2 first.
*Done when* `busy` runs for 30 simulated minutes in a test without an exception, twice, with identical results.

**Stage 7: finish.**
Browser check (§16), Help text, catalog Build column. Mark §1 and §2 of `engine-plan.md` as replaced by this plan.

Report honestly at the end: what works, what was left out, and anything that behaves differently from this plan.

---

## 15. Tests

### 15.1 Existing tests that should change

| Test | Change |
|---|---|
| All `interpret(w, channel, raw, selected)` calls in `interpret.test.ts`, `state_small.test.ts` and `corpus.test.ts` | Drop the channel argument |
| `interpret.test.ts` "says which frequency the aircraft is on" | Replace: the instruction is accepted |
| `interpret.test.ts` cases about Approach not being simulated | Replace with the new behavior |
| `state_small.test.ts` "refuses hold position on the tower frequency" | Replace: the phase decides, not the frequency |
| `state_small.test.ts` "refuses contact on the frequency the aircraft is already on" | Now acknowledged, no other change |
| `state_small.test.ts` "clears an approach on final" and "acknowledges turn base on final" | Rewrite against `flight.approachCleared` and a downwind aircraft |
| `families/*.test.ts` | Should not change |
| `world.test.ts` | Should not change |
| `corpus.test.ts` | The channel column becomes the expected category. Three lines move (§5.6) |

Phrases that move from `recognized` to `air` may appear in `rules.test.ts`. Update the expected status, never the phrase.

### 15.2 New tests

**Categories (`position.test.ts`)**
- Every accept-corpus line: if the words decide, `categorize` equals the channel column. Pass a parked aircraft for the ground lines, so IFR clearances count as Ground.
- Every line where they don't: the result equals `positionFromState` for the addressed aircraft.
- "Runway 14, cleared to land" with parked United selected changes nothing and suggests American.
- "Go around, climb and maintain 2000" is Tower. "Climb and maintain 3000" to a parked aircraft is Ground, and to an inbound one is Approach.

**Flight (`flight.test.ts`)**
- Turn rate, climb rate and speed change never exceed the limits.
- "Turn left" from 180 to 220 goes the long way round.
- Turning through north works, both ways.
- Magnetic and true conversions reverse each other.
- `xyToUV(uvToXY(u, v))` returns the input.

**Instructions (`air.test.ts`)**
- Every row of §7.4, accepted and refused.
- Commas removed, "then" added, and clauses reordered give the same instructions.
- One impossible clause leaves the aircraft deeply equal to before.
- "Turn left heading 180, cleared for" is refused.
- Go-around exception: extra part unknown, extra part impossible, and the contradiction case.

**Pattern (`pattern.test.ts`)**
- Timings in §8.2, and exact left and right symmetry.
- No landing clearance leads to a go-around on every circuit.
- Extended downwind never turns base in 10 minutes without "turn base". The pilot asks at 3 NM.
- Touch-and-go occupies the runway from touchdown to liftoff. A jet arriving during it goes around.
- "Continue" does not set `landingCleared`.
- Following: one match, no match, two matches, and a leader that goes around.
- Three touch-and-goes, then a full stop.

**Approach (`approach.test.ts`)**
- §9.5 from both sides, checking capture distance, established distance and lack of overshoot.
- 43° intercept beyond 8.7 NM captures. 62° intercept fails. No clearance fails. 28° joining inside 8.7 NM fails.
- "Intercept the localizer" follows it but never descends.
- Altitude never rises to meet the glide path.
- An ILS clearance without a landing clearance ends in a go-around.
- The MISSI call happens once, including when "contact tower" was used.
- Heading then clearance, and clearance then heading, in one transmission give the same result.

**Traffic and safety**
- The same seed gives the same 30 minutes.
- Two arrivals 2 NM apart at the same altitude give exactly one incident, not one per tick.
- A Skyhawk on downwind beside a jet on final gives no incident.
- A spawned aircraft can be addressed by every callsign form.

**Refuse corpus**
Add two worlds to `corpus.test.ts`: a Skyhawk on downwind and an American on an approach vector. No refuse line may change any aircraft in either. Also add these lines to the catalog:

```text
approach | American 2448, do not turn left heading 180 | negated
approach | American 2448, expect to turn left heading 180 | advisory
approach | American 2448, turn left heading 180 when able to land | unknown_wording
approach | American 2448, turn left heading 180, turn right heading 090 | conflict
approach | American 2448, not cleared ILS runway 14 approach, descend and maintain 2000 | negated
tower | Skyhawk 3AB, do not extend downwind | negated
tower | Skyhawk 3AB, are you on downwind? | question
tower | Skyhawk 3AB, cleared touch-and-go | missing_runway
tower | Skyhawk 3AB, turn base after the 737 | conditional
tower | Skyhawk 3AB, runway 14, continue, not cleared to land | negated
```

---

## 16. Browser check

Tests do not cover the interface. Run the app and work through these. Use the 4× speed control for the long parts, and check for console errors at each step.

1. `busy`: push, taxi and depart United using only the text box. No position is ever chosen.
2. Type "runway 14, cleared to land" with United selected at the gate. Nothing is issued, and the reply names American.
3. Watch the category hint while typing "turn left heading 180", then "runway 14, cleared to land".
4. `approach`: fly the §9.5 example, land, exit and taxi to gate 6.
5. Repeat it without the ILS clearance. The aircraft flies through and calls.
6. `pattern`: closed traffic, one touch-and-go, one extended downwind with a called base, one full stop, then taxi to general aviation parking.
7. Clear the Skyhawk to follow the arrival, and confirm that it waits.
8. Put two arrivals too close together. One banner appears, and one entry is in the end-of-shift review.
9. All three layouts, and widths of 1440, 1024 and 375 px. Map tags and the text box stay usable.
10. Operate the strips, waiting calls, map range and text box with the keyboard only.

---

## 17. Assumptions and defaults

Implementation can go ahead with these. The user can change any of them.

| # | Default | Why |
|---|---|---|
| 1 | The category is a label and never refuses an instruction | The user asked for the roles to be combined |
| 2 | With no callsign, the selected aircraft is used and never swapped | Prevents clearing the wrong aircraft |
| 3 | Handoffs are automatic at MISSI | Manual handoffs would bring back the tedium |
| 4 | Only runway 14 | The simulation supports no other runway for landing |
| 5 | Left traffic by default, right traffic on request | Standard practice. No published KMFE pattern was found |
| 6 | Intercepts over the FAA angle don't capture | Makes vectoring matter |
| 7 | "Go around" is a visual circuit. "Execute missed approach" is the published route, simplified | Keeps current behavior |
| 8 | 2,000 ft lowest vector altitude | Published segment altitude. **Not a real MVA** |
| 9 | Fix positions are estimated | No surveyed coordinates in the project |
| 10 | No wind effect | Keeps vectors predictable for a first version |
| 11 | `busy` is the default scenario | Shows all three kinds of work |

Three of these rest on facts that nobody has checked against a primary source for this plan: the fix positions, the pattern direction and altitudes at KMFE, and how far south vectors can go before the border. They are safe for a game. Don't describe them as real procedures anywhere in the interface.

---

## 18. Not in this plan

Runway 32 or 18 arrivals. Visual, localizer and circling approaches. Published holds. Wind drift. Wake turbulence spacing. Emergencies. IFR clearance delivery. VFR transitions and flight following. Voice input. The Claude parsing fallback in [llm-parsing-plan.md](llm-parsing-plan.md). Scoring. Save and restore.

Phrases for these stay understood but not simulated, with the message the game gives today.
