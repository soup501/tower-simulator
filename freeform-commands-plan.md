# Plan: understanding freely worded commands

What the player types should work when the meaning is clear, not only when the sentence is shaped like the textbook one. This document describes the process that turns a freely worded command into one of the commands the game already accepts. It was written as a plan before the work, and corrected afterwards, so it now describes exactly what was built.

- **Status:** built and tested on 29 December 2026. The numbers are in [section 13](#13-results).
- **Fits with:** [phraseology-catalog.md](phraseology-catalog.md) (the accepted commands and the safety rules), [llm-parsing-plan.md](llm-parsing-plan.md) (the optional Claude step, not built).

| File | What it does |
|---|---|
| [src/radio/words.ts](src/radio/words.ts) | Stage 1: the typed text becomes a plain list of words |
| [src/radio/callsigns.ts](src/radio/callsigns.ts) | Stage 2: which aircraft is meant |
| [src/radio/freeform.ts](src/radio/freeform.ts) | Stages 3, 4 and 6: the parts, the command they make, and the reason for a refusal |
| [src/radio/interpret.ts](src/radio/interpret.ts) | Stage 5, and the connection with the strict rules |
| [src/radio/freeform-phrases.txt](src/radio/freeform-phrases.txt) | Over 2,200 wordings with the command each one must give, or a mark that it must be refused |
| [src/radio/freeform.test.ts](src/radio/freeform.test.ts) | The tests in section 11 |

Contents: [1 Goal](#1-goal) · [2 Before](#2-what-was-wrong) · [3 The idea](#3-the-idea-in-one-page) · [4 Tidy the words](#4-stage-1-tidy-the-words) · [5 Find the aircraft](#5-stage-2-find-the-aircraft) · [6 Find the parts](#6-stage-3-find-the-parts) · [7 Choose the command](#7-stage-4-choose-the-command) · [8 Check and issue](#8-stage-5-check-and-issue) · [9 When it fails](#9-stage-6-say-what-was-wrong) · [10 Safety](#10-what-must-still-be-refused) · [11 Tests](#11-how-it-is-tested) · [12 Steps](#12-steps) · [13 Results](#13-results) · [14 Claude](#14-why-there-is-no-claude-call) · [15 Adding a wording](#15-how-to-add-a-wording)

---

## 1. Goal

These all mean the same thing, so they must all do the same thing:

| Typed | Read as |
|---|---|
| american 1522, pushback approved, expect runway 14 | pushback approved, expect runway 14 |
| american 1522 pushback approved expect runway 14 | pushback approved, expect runway 14 |
| american 1522, push approved, expect runway 14 | pushback approved, expect runway 14 |
| american 1522, push and start approved, expect runway 14 | pushback approved, expect runway 14 |
| ok american 15 22 you can push and start, plan on one four | pushback approved, expect runway 14 |
| american 1522 expect 14, start and push approved | pushback approved, expect runway 14 |
| amercian 1522 puhs aproved expect runwya 14 | pushback approved, expect runway 14 |
| push 14 american fifteen twenty two | pushback approved, expect runway 14 |

The same must hold for every command the game accepts: taxi, crossings, holding short, line up, takeoff, landing, go-around, headings, altitudes, speeds, approaches, the traffic pattern, frequency changes and Class D crossings.

Four things must stop mattering:

1. **Commas and other punctuation.** None are needed. The new process does not read them at all.
2. **Word order.** "Runway 14 cleared to land", "cleared to land runway 14" and "14 cleared to land" are one command.
3. **The exact words.** "Push", "pushback", "push back" and "push and start" are one action. "Approved", "cleared to" and "you can" are one permission.
4. **Small slips.** Typing errors, joined words, split words and words that sound alike.

One thing must not change: **a command is never guessed.** If a word could change the meaning and the process cannot place it, nothing is issued, and the reply says which word it was.

---

## 2. What was wrong

The rules in `src/radio/rules.ts` compare the whole sentence with a list of fixed sentence shapes. That was done on purpose, because an earlier version looked for keywords and cleared aircraft that were told "do not cross". It is safe, but it only knows the shapes that were written down.

Measured on 29 December 2026, before any change:

| Test | Result |
|---|---|
| Accepted phrases in the catalog that contain a comma | 205 |
| …that stopped working, or meant something else, without their commas | **67** |
| Freely worded commands collected for this plan | 423 |
| …that worked | **105** |
| Freely worded texts that must be refused | 181 |
| …that were wrongly accepted | **3** |

The three wrong ones were a real fault, found while measuring. In "runway 14, wind 140 at 9 hold short of runway 18, cleared to land", the rule that removes the wind also removed "hold short of runway 18". The landing clearance was then issued without the restriction. That is fixed: a remark is no longer removed if it contains an instruction word.

Why fixed shapes fail:

- A comma marks where one instruction ends. Without it, "alpha hold short runway 14" was read as the name of a taxiway.
- Every new wording needs its own line in the code, for every order the words can take.
- One unknown word, such as "takeof", spoils a sentence that is otherwise clear.
- Every failure gave the same reply, so the player could not tell what was wrong.

---

## 3. The idea in one page

People vary the words and the order. They do not vary the **parts**. A pushback approval always has a pushback part. It may have a permission part, an engine start part and a runway part. A landing clearance always has a landing part and a runway part.

So instead of comparing sentences, the process looks for parts, in any order, and then asks which command needs exactly those parts.

```text
"ok american 15 22 you can push and start, plan on one four"

  1. Tidy the words      ok american 15 22 you can push and start plan on 1 4
  2. Find the aircraft   American 1522
  3. Find the parts      ok        you can      push   and       start          plan on 1 4
                         no        permission   push   no        engine start   expect runway 14
                         meaning                       meaning
  4. Choose the command  permission + push + engine start + expect runway 14
                         -> pushback approved, expect runway 14
  5. Check and issue     the strict rules read that sentence, and the game checks the aircraft
  6. (if it fails)       say which words or which part was the problem
```

Four rules hold it together:

- **The strict rules go first.** If the sentence is already standard and the game accepts it, nothing changes. The new process only runs on the rest.
- **Every word must belong to a part.** Words that mean nothing for the command, such as "please" and "ok", are on a fixed list. Any other word left over means nothing is issued.
- **All readings must agree.** If the words can be divided into parts in more than one way, and the ways give different commands, nothing is issued.
- **The result is a sentence, not an action.** The process only writes the standard wording. The strict rules then read it and make every check they made before. The new code cannot clear anything by itself.

### The whole path

```text
typed text
   |
   v
strict rules ------- standard wording, accepted by the game -----------> issued
   |
   | not standard, only partly understood, or refused as it was said
   v
1 tidy the words -> 2 find the aircraft -> 3 find the parts -> 4 choose the command
                                                                    |
                              +-------------------------------------+
                              | one command                         | none, or more than one
                              v                                     v
                      5 strict rules again,                 6 say what was wrong,
                        then the game's checks                 issue nothing
                              |
                              v
                      issued, or "unable" with the reason
```

---

## 4. Stage 1: tidy the words

Input: the typed text. Output: a plain list of words. Code: `src/radio/words.ts`.

### 4.1 Punctuation

- Lowercase everything. Take out apostrophes: "you're" becomes "youre", "don't" becomes "dont".
- Keep the point inside a number (`118.5`). Join `2,000` into `2000`, and read `3k` as `3000`.
- Read `&` and `+` as "and", `@` as "at", and `#3` as "number 3".
- Every other mark (commas, periods, dashes, colons, slashes, brackets) only separates words.
- A sign or an alphabet that is not on the list stays in its word. That word is then unknown, so the command is refused. Nothing is skipped silently.

From here on commas do not exist, so no later step can depend on them. A question mark is checked separately, in the original text (section 9).

### 4.2 Short forms

| Typed | Read as |
|---|---|
| rwy, rnwy, rway, rw | runway |
| twy | taxiway |
| hdg | heading |
| spd | speed |
| kts, kt | knots |
| dep, dept / app, appr / twr / gnd | departure / approach / tower / ground |
| loc / dct / tfc | localizer / direct / traffic |
| u, ur, youre | you, your, you are |
| til, till | until |
| t/o, p/b | takeoff, pushback |
| luaw | line up and wait |
| cto / ctl | cleared for takeoff / cleared to land |
| i l s | ils |

The full list is `SPELLINGS`, one line for each word.

### 4.3 Joined and split words

- `runway14`, `heading180`, `american1522` and `3000ft` are split between letters and digits. Real names such as `c2`, `n123ab`, `e175` and `81rt` stay whole.
- `clearedfor`, `pushapproved` and `goaround` are split, but only if every piece is a known word.
- `push back`, `take off`, `run way`, `down wind` and `sky hawk` are joined.

### 4.4 Words that sound alike

Some are always the same word. Others are decided by the words beside them.

| Typed | Read as | When |
|---|---|---|
| won, tree, fife, fower, ate, niner | 1, 3, 5, 4, 8, 9 | always |
| weight, whole, write, rite, wright | wait, hold, right | always |
| taxy, clime, strait, bass | taxi, climb, straight, base | always |
| two, too, 2 | to | after cleared, taxi, switch, proceed, back, over, go, up or down, when no number follows |
| four, fore, 4 | for | after "cleared" or "approved", before takeoff, landing, push, ILS and similar |
| for | 4 | in "runway one for", unless "takeoff" or similar follows |
| clear | cleared | before to, for, takeoff, land, ILS, direct, cross and similar |
| nots | knots | after a number |
| rt, lt, tr, tl | right, left, turn right, turn left | before a heading |
| x | cross | before 18 or 36 |
| n | and | in "push n start", "up n wait", "touch n go" and similar |

### 4.5 Typing errors

A word that the process does not know, and that is not an ordinary English word, is compared with the words it knows. It is corrected only if all of these hold:

1. **Letters only, at least three of them.** Digits (15, 1523, 370), taxiways (b, c3) and registrations (81rt) are never changed. "Runway 15" is a runway that does not exist here, not a slip for 14.
2. **One slip:** a letter missing, extra or wrong, or two neighbours swapped. Two slips are allowed only if the meant word has eight letters or more, and only after trying to pull the word apart. So "approvedno" keeps its "no".
3. **The first letter is right,** unless the first two letters are swapped.
4. **A word of three letters** may only have lost a letter: "lan" is "land", "hol" is "hold". It is never read as a number, because "ine" could be one or nine.
5. **It is not another form of the word.** "Lands" is not a slip for "land", and "departed" is not one for "depart".
6. **There is one answer.** If several known words are equally close, a word with the same letters in another order wins ("strat" is "start"), then a word with the same last letter. If there are still several, the word is not corrected.
7. **It is not between two opposites.** "Wastbound" is one slip from both "eastbound" and "westbound", so it is left alone. The same holds for "increase" and "decrease".

Ordinary English words that look like a command word are on a fixed list, and are left as they are. "About" is not a slip for "abort".

Words that refuse a command, such as "not", "after" and "unless", are known words too. A slip in one of them is corrected to that word, and the command is refused. If it cannot be corrected, the word is left over, and the command is refused as well. Either way, a mistyped "not" is never lost.

### 4.6 Numbers

Spoken numbers become digits: "fourteen" 14, "one eighty" 1 80, "two thousand five hundred" 2500, "one one eight point five" 118.5.

Digits said one by one stay apart at first ("one four" is 1 4). Only the part they stand in knows how many belong together: a runway takes two, a heading takes three. So "one eight" is a runway after "cross", and the start of a heading after "heading".

Letters of the radio alphabet become taxiway names: "alpha" is A, "charlie two" is C2. "A 3 mile final" is not a taxiway.

---

## 5. Stage 2: find the aircraft

Code: `src/radio/callsigns.ts`. The callsign may stand at the front, at the end, or between two parts. It is taken out before the parts are read. It works on the aircraft that are in the game, so a new flight needs nothing here.

**Airlines.** The airline name (`american`, `american airlines`, `aal`, `aa`, `united`, `ual`, `ua`), with or without "flight", followed by the number in any grouping: `1522`, `15 22`, `1 5 2 2`, `fifteen twenty two`, `one five twenty two`. The digits must match exactly.

**Light aircraft.** `skyhawk`, `cessna`, `november` or `n`, followed by the registration or its last three characters, in digits, letters or radio alphabet: `skyhawk 123ab`, `n123ab`, `cessna three alpha bravo`.

**Short forms.**

- The number or registration alone ("1522 push approved", "3ab turn base") counts at the start of the sentence only.
- The airline or type alone ("american push approved") counts if the selected aircraft fits it, or if only one aircraft does. Otherwise the reply asks which one.
- If two aircraft share a number or an ending, the reply asks for the whole callsign, unless one of the two is selected.

**Other traffic.** A callsign after "following", "behind", "traffic" and similar words describes another aircraft: "number two, follow the united 737". "Cessna 172" is a type, not a callsign.

**Never:**

- A flight number that does not exist is never replaced by the selected aircraft. The reply names it, and the closest real one.
- Two callsigns in one transmission are refused.

If no callsign was said, the selected aircraft is meant, as before.

---

## 6. Stage 3: find the parts

Code: the `PARTS` table in `src/radio/freeform.ts`. A part is a small group of words with one meaning. The table has 93 kinds of parts, each with its wordings.

### 6.1 Values

| Value | Accepted | Not accepted |
|---|---|---|
| runway | 14, 18, 32 or 36, with or without the word "runway" | any other number after "runway": "there is no runway 15 here" |
| route | A, A1, A3, A4, C, C1, C2, D, separated by spaces, "and", "then", "to" or "onto" | any other name: "there is no taxiway B here" |
| crossing point | C1, C2 or D, because only those lead across a runway | "cross runway 18 at A" |
| heading, after the word "heading" | three digits, or two digits above 36: "heading 90" can only be 090 | "heading 18", which may be 180 with a digit missing |
| heading, after "left" or "right" only | three digits, up to 360 | "turn left 20" |
| altitude | 1,000 feet or more | "maintain 180", "descend to two" |
| speed | two or three digits beside "speed", "slow to" or "knots" | "maintain 180" |
| frequency | the one that belongs to the station: tower 118.5, ground 121.8, approach and departure 126.55. "Point eight" is 121.8 | "contact tower 121.8" |
| gate | 1 to 6 | "there is no gate 9 here" |
| fix | FATOR, MISSI, LOBIC | other names |
| direction of a crossing | eastbound, westbound, to the west, from east to west | other directions |
| other traffic | words from a fixed list: types, airlines, positions, distances, directions, altitudes | any instruction word, so an instruction cannot hide in it |

### 6.2 The parts

The main ones, with some of their wordings:

| Part | Example wordings |
|---|---|
| permission | approved, granted, cleared to, cleared for, you can, you may, you are good to, go ahead and, feel free to, permission to … granted |
| pushback | push, pushback, push back, begin your push, continue with the push |
| engine start | start, start up, start engines, engine start |
| hold the push | hold push, stop the push, cancel the push, hold at the gate |
| expect a runway | expect 14, plan on runway 14, plan for departure on 14, departing runway 14, it will be 14 |
| taxi | taxi, proceed to, head over to, go to, make your way to, back to |
| route | via alpha charlie, on alpha, using alpha and delta, or only "alpha delta" |
| gate, flight school | gate 3, to the gate, to the flight school, to the ramp, GA parking |
| cross | cross runway 18 at charlie two, at charlie two cross 18, cross over 18, go across 18 |
| hold short | hold short, hold short of runway 18, hold short of 18 at delta |
| stop | hold position, stop, hold there, stop taxiing, stay put, do not move |
| continue | continue taxiing, resume taxi, keep moving, keep going |
| without delay | no delay, without delay, expedite, immediately, hurry up |
| line up | line up and wait, line up, taxi onto the runway and hold |
| takeoff | takeoff, for takeoff, to depart, start your takeoff roll, takeoff clearance |
| landing | land, to land, for landing, landing clearance |
| go around | go around, going around, go round, execute a go around, abort the landing, pull up |
| cancel | cancel takeoff clearance, takeoff clearance cancelled, abort takeoff, cancel landing clearance |
| pattern | left closed traffic, stay in the pattern, extend downwind, turn base, join left downwind, short approach, number two follow the 737 |
| how to land | touch and go, stop and go, low approach, the option, full stop |
| heading | turn left heading 180, left 180, come right to 110, heading 090, new heading 270 |
| altitude | climb and maintain 3000, up to 3000, down to 2000, stay at 4000, level off at 3000 |
| speed | reduce speed to 180, slow to 180, 180 knots, speed up to 210, normal speed |
| approach | ILS runway 14, the ILS, your approach, join the localizer, direct FATOR, missed approach |
| frequency | contact tower, switch to ground, over to departure, tower now, talk to approach |
| Class D | transition, through the class delta, enter our airspace, remain outside, stay clear, not yet |

A part can be two things at once. "Cleared for takeoff" is a permission and a takeoff.

### 6.3 Words that carry no instruction

- **Courtesy and small talk:** please, thanks, ok, uh, sir, roger, good morning, have a good flight, sorry for the wait, welcome to McAllen. They may stand anywhere.
- **Joining words:** the, and, then, now, also.
- **Information:** wind, altimeter, traffic, wake turbulence, a place in the landing order, radar contact, a position in front ("5 miles from FATOR, …"), what a turn is for ("vectors for the ILS"), "call me when ready to taxi", and a reason after "due to" or "for". Each is built from a fixed list of words, so it can never swallow an instruction.

Small words such as "to", "for", "on", "a", "is" and "you" are **not** free. They count only inside a wording that contains them. That way "4" and "for", or "to" and "2", cannot get lost.

### 6.4 Covering the sentence

The process divides the sentence into parts so that every word is used. When there are several ways, the one with the **fewest parts** wins, because longer wordings are more exact: "hold short of runway 14" is one part, not "hold" and "short of runway 14".

```text
taxi  to runway 14  via charlie two charlie alpha  cross 18 at charlie two  hold short
taxi  runway        route                          crossing                 hold short
```

Two details:

- A part that only says that something is missing ("cross", without a runway) or that only names an action ("for takeoff") counts slightly more. A complete reading of the same words wins.
- **An instruction to stop may end in a reason in any words:** "stop there is a truck ahead of you", "hold position, dog on the taxiway". That is a last resort. It is not allowed if one of the free words could be an instruction, a negation, a condition or a place. Next to any other instruction, free words are simply not understood.

If several shortest ways are left, each one is turned into a command. They must all give the same command. Otherwise the reply is "that can be read in more than one way".

The order of the parts plays no role from here on, except for flying instructions (section 7.4).

---

## 7. Stage 4: choose the command

Code: the `COMMANDS` and `FLYING` tables in `src/radio/freeform.ts`. Each command says which parts it **needs** and which it **allows**. A command fits only if every part that was found is needed or allowed.

| Command | Needs | Allows |
|---|---|---|
| pushback approved[, expect runway 14] | pushback | permission, engine start, runway, without delay, "from the gate" |
| start approved | engine start | permission, without delay |
| hold push | hold the push | a reason |
| taxi to runway 14 via A[, cross …][, hold short …] | runway, route, and "taxi" or "via" | permission, one crossing, one hold short, without delay |
| taxi via A · change to runway 32, taxi via A | route, for an aircraft that is taxiing | permission, without delay |
| taxi to gate 3 via A, D | gate, route | permission, without delay |
| taxi to flight school via A, C, C2[, cross …][, hold short …] | flight school or ramp, route | permission, one crossing or one hold short |
| cross runway 18[ at C2] | crossing with a runway | permission, without delay, "continue" |
| hold short of runway 18[ at C2] | hold short with a runway | information |
| hold position · continue holding | stop | a reason |
| line up and wait runway 14 | line up, runway | permission, without delay |
| cleared for takeoff runway 14[, left closed traffic approved] | takeoff, runway | permission, closed traffic, without delay |
| cleared to land runway 14 | landing, runway | permission, landing order |
| cancel takeoff clearance · cancel landing clearance | cancel | a reason |
| contact tower | frequency | permission, without delay |
| go around[, …] | go around | heading, altitude, a reason |
| turn left heading 180, descend and maintain 2000, … | one or more flying parts | runway, "until established", without delay, position |
| transition approved[ westbound] · remain outside the class delta | the pilot asked to cross | direction, altitude, a reason |

Information and courtesy are allowed with every command.

Parts that contradict each other, such as "line up" and "takeoff", or "go around" and "cleared to land", fit no command. Nothing is issued. The same holds for two different runways, two headings or two altitudes.

### 7.1 An order, or only the name of an action

"Push", "cross runway 18" and "land runway 14" are orders. They are enough by themselves.

"For takeoff", "to land" and "crossing runway 18" only name the action. They need a word of permission: approved, cleared, granted, authorized, you can, you may, go ahead and, good to. Without one the reply is: it does not say "cleared" or "approved".

"Approved" alone answers the pilot's open request, as "approved as requested" always did. "Cleared" or "go ahead" alone is refused, because it does not say what is cleared. The same happens if the word after "cleared to" got lost.

### 7.2 The aircraft's state decides short commands

A few words mean different things to different aircraft. The state of the aircraft decides, and only for these:

| Typed | Taxiing | Pushing back | Holding at a runway | Rolling | On final | Asking to cross the Class D |
|---|---|---|---|---|---|---|
| stop, hold | hold position | hold push | continue holding | cancel takeoff clearance | refused | remain outside |
| continue, keep going | continue taxiing | — | — | — | continue | — |
| abort | — | — | — | cancel takeoff clearance | go around | — |
| you can go | continue taxiing | — | — | — | continue | transition approved |
| no, not yet | refused | refused | refused | refused | refused | remain outside |

Also:

- "—" in the table means that the game refuses the words at that moment, and says what the aircraft is doing.
- "Taxi" alone lets an aircraft that was told to hold position go on. It asks for the route if there is none.
- "The ramp" or "parking" is the flight school for a light aircraft. An airliner parks at a gate.
- "Turn left base" is a turn in the pattern, and an entry for an aircraft that arrives.
- "Hold short of runway 18", said to an aircraft that already holds there, is "continue holding".

The state is never used to turn an unclear sentence into a clearance. "Cleared" alone stays refused, even if only one clearance would make sense. "Cross" or "enter" alone is not an answer to the pilot who asked to cross the airspace.

### 7.3 Missing pieces

Nothing is filled in where there is a choice. A landing clearance without a runway is refused with "the runway is missing". A taxi without a route is refused with "the taxi route is missing".

Something may be left out only where the game has a single choice: the ILS and the pattern entries are always for runway 14, and "closed traffic approved" without a side means left, the normal side.

### 7.4 Several instructions at once

Flying instructions are sent on in the order they were said: "descend 2000 turn right 110 speed 180" becomes "descend and maintain 2000, turn right heading 110, maintain 180 knots".

A landing clearance or a frequency change may follow in the same transmission: "turn base, runway 14, cleared to land". That makes two standard sentences. Both are issued or neither is, and the log shows one line.

---

## 8. Stage 5: check and issue

The command is written out in the standard wording, for example `pushback approved, expect runway 14`, and handed to the same function that handles standard sentences. That gives three checks for free:

1. The strict rules must accept the sentence. A test makes sure that they do for every command in the tables.
2. The game checks the aircraft: is it at the gate, is it holding short of that runway, is that altitude possible, is that taxiway on its route.
3. The pilot reads back the standard form, or says "unable" with the reason.

The radio log keeps **the player's own words**. The line under the input says how they were read, only when they differed from the standard wording:

> Understood as "pushback approved, expect runway 14". Push and start approved.

The label that shows whether the text goes out on Ground, Tower or Approach uses the same reading, so it always agrees with the log.

---

## 9. Stage 6: say what was wrong

A refusal names the cause. The first one that applies is used.

| Cause | Typed | Reply |
|---|---|---|
| A question | are you ready to push | That was a question, so nothing was issued. Say the instruction as a statement. |
| not, don't, never, unable, denied | push not approved | Not understood. A negated instruction is never issued. Say what you want the aircraft to do. |
| after, behind, when, if, until, unless | cross runway 18 after the cessna | Not understood. An instruction with a condition ("after") is never issued. Wait, then say it. |
| stand by, request | stand by for push | Not understood. "Stand by" is not an approval, so nothing was issued. Try "…". |
| Only an expectation | expect runway 14 | Advisory only. Nothing was issued. |
| Runway missing | cleared for takeoff | Not understood: the runway is missing. Try "American 1522, cleared for takeoff runway 14". |
| Route missing | taxi to runway 14 | Not understood: the taxi route is missing. Try "American 1522, taxi to runway 14 via A". |
| Heading not clear | turn left to 18 | Not understood: say the heading with three digits, for example 090. Try "…". |
| Unknown runway, taxiway or gate | expect runway 15 | Not understood: there is no runway 15 here. Try "…". |
| Permission missing | for takeoff runway 14 | Not understood: it does not say "cleared" or "approved". Try "American 1522, cleared for takeoff runway 14". |
| Two runways | cleared to land runway 14 runway 32 | Not understood: two different runways were said, 14 and 32. Try "…". |
| Parts that do not go together | line up and wait runway 14 cleared for takeoff | Not understood: these instructions do not go together. Send them one at a time. Try "…". |
| A word that fits nowhere | push approved banana | Not understood: "banana". Try "…". |
| Unknown callsign | american 1523 push approved | American 1523 is not an aircraft you are controlling. Did you mean American 1522? |
| Callsign too short | american push approved | Which American? Say the whole callsign. |
| Two aircraft | american 1522 united 1234 push | Not understood. Speak to one aircraft at a time. |
| Known, but not in the game | monitor tower | Understood: Monitor Tower. This is not simulated yet, so nothing was issued. |
| Understood, wrong moment | go direct to fator (at the gate) | Understood as "direct FATOR". American 1522 is parked, so that does not apply. |

"Try" is followed by the same command with the missing piece, or by the usual next command for that aircraft, with its callsign. Before, the reply always suggested a pushback, even to an aircraft on final.

The words in quotes are the player's own, as they were typed.

Phrases that the game knows but does not simulate, such as "radar service terminated, squawk VFR", also need no commas. They are divided in the same way: as few known phrases as possible, with no word left over.

---

## 10. What must still be refused

The safety rules in section 2 of the catalog all stay. The ones that matter most here:

1. **Every word is used.** "Cross runway 18 after the Cessna" has the word "after", which belongs to no part.
2. **Restrictions are never dropped.** "Cleared to land runway 14 hold short of runway 18" is refused as a whole.
3. **Questions, negations, conditions and expectations issue nothing**, whatever the order of the words.
4. **The runway must be said** for line up, takeoff, landing and crossing.
5. **Two different runways conflict**, unless each has its own role, as in "taxi to runway 14, cross runway 18".
6. **An unknown callsign is never replaced.**
7. **All or nothing.** If one part of a transmission cannot be used, no part is.

These are refused on purpose, although a person might guess what is meant:

| Typed | Why it is refused |
|---|---|
| go ahead · cleared | does not say what is cleared |
| cleared for takeoff · cleared to land | the runway is missing |
| cleared to go runway 14 | could be a taxi, a line up or a takeoff |
| push approved, tail north | the direction of a push is not simulated |
| descend at pilot's discretion, maintain 2000 | the pilot's own timing is not simulated |
| hold short of charlie | stopping before a taxiway is not simulated |
| cleared for takeoff runway 14, turn left heading 180 | headings are given after lift-off in this game |

Two catalog rules changed. The first said "don't correct unknown words by similarity", so "cleared for takeoof" was refused. The user asked for commands that look alike to work, so section 4.5 replaces it. Numbers and names are still never corrected. The second said that a flight number alone is never a callsign. It now counts at the start of a sentence, if it belongs to one aircraft.

---

## 11. How it is tested

All of it runs with `npm test`, needs no network, and takes seconds. The test worlds are in [src/radio/freeform-worlds.ts](src/radio/freeform-worlds.ts): one aircraft in each of 23 states, such as at the gate, taxiing, holding short, on final or asking to cross.

1. **The commands that started this.** An aircraft named American 1234 gets "push approved, expect runway 14" and "push and start approved, expect runway 14". Both must leave exactly the same world. Nine more wordings must give the same command, and so must the sentence from the screenshot without its commas.
2. **The phrase file.** Each line of [src/radio/freeform-phrases.txt](src/radio/freeform-phrases.txt) has a state, what the player types, and the command it must be read as. The test checks the command, and that the aircraft ends up exactly as if the standard sentence had been typed. The lines marked `~` must be refused, change nothing and give a reason. Every line is also tried in three other states.
3. **The catalog, typed carelessly.** Every accepted phrase of the catalog is sent in every state: without punctuation, in capitals, and with a comma after every word. The result must be the same as with the proper punctuation. Phrases that the game knows but does not simulate must still be known without their commas. The refusal list must change no aircraft in any state.
4. **The mapper and the strict rules agree.** Every command in the phrase file is typed in its standard form, in every state. Wherever the strict rules accept it, the mapper must read it as the same command or as one with the same effect.
5. **Every order.** The parts of nine typical commands are put in every possible order. The command must stay the same. Flying instructions must keep the order in which they were said.
6. **A slip at every letter.** In every command, every letter in turn is left out, doubled, swapped with the next, or replaced by the key beside it. The result must be the same command or a refusal, never another command.
7. **Words that must never be lost.** "Not", "don't", "no", "never", "after", "when", "if", "until", "expect" and "banana" are put at every place in every command. Nothing may be issued. The only exception is a "no" to the pilot who asked to cross: that is an answer.
8. **Look-alikes.** The pairs in section 11 of the catalog keep their two meanings: "line up and wait" and "position and hold", "continue" and "cleared to land", "cross runway 18" and "cross MISSI at 2000".
9. **One transmission.** Two sentences are logged once, and issued whole or not at all. An instruction never goes to the selected aircraft when another name was said.
10. **The replies.** The exact text of 23 replies.
11. **Separate tests** for the words, the callsigns, holding short, the Class D crossing, and all 30 test shifts, which must still run as before.

A wording that is reported as not working becomes a new line in the phrase file, so it stays fixed.

---

## 12. Steps

All steps are done.

1. Collect loosely worded commands and measure how many work (section 2).
2. Write this plan.
3. Build the word tidying, with its own tests.
4. Build the callsign reader.
5. Build the parts, the commands, and the function that covers a sentence.
6. Connect it in `interpret.ts`, for issuing, for the replies and for the label under the input.
7. Fix the three wrong clearances from section 2 in the strict rules.
8. Write new wordings without looking at the tables, measure, add the reasonable misses, and repeat (section 13).
9. Add what the wordings showed was missing in the game: holding short of a runway on the way.
10. Run all tests and shifts, and check in the browser.
11. Correct the catalog and this plan.

---

## 13. Results

### 13.1 Before and after

| Test | Before | After |
|---|---|---|
| Accepted catalog phrases that break without their commas | 67 of 205 | **0** |
| First list of loosely worded commands that work | 105 of 423 | **423 of 423** |
| Texts from that list that are wrongly accepted | 3 of 181 | **0** |
| The whole phrase file today | | **1,807 accepted, 411 refused, no error** |

The phrase file holds 178 different commands. The catalog's tables list 279 standard and alternative wordings. With and without commas they get the same kind of reply. The only two differences are more exact replies without them.

### 13.2 Slips and lost words

| Test | Tried | Result |
|---|---|---|
| One slip at every letter of every command | 22,135 | 80% still give the same command. The rest are refused. None gives another command |
| "Not", "after", "expect" and others at every place | 13,200 | nothing issued |
| The catalog's refusal list, in every state, four ways of typing | 5,520 | no aircraft changed |

### 13.3 Wordings the process had not seen

The numbers above are for wordings that were used while building. To see how it does with new ones, six more lists were written, each with the expected answer noted first. The results of the **first** try:

| List | Should work | Worked at once | Should be refused | Accepted instead |
|---|---|---|---|---|
| 1, all commands | 132 | 102 (77%) | 11 | 0 |
| 2, all commands | 94 | 84 (89%) | 24 | 2 |
| 3, all commands | 77 | 71 (92%) | 10 | 2 |
| 4, only the Class D visitor | 50 | 17 (34%) | 10 | 0 |
| 5, the Class D visitor again, after adding the misses | 47 | 38 (81%) | 36 | 1 |
| 6, all commands | 65 | 55 (85%) | 9 | 0 |

What this means:

- **Expect that roughly one in ten new wordings is not understood the first time.** The reply then says which words were the problem. The lists were written by the author of the mapper, so another person may see a lower rate.
- **Nothing was granted that was not said.** Of the five texts that were accepted against expectation, three were read correctly ("push n start ok 14", "you're number one, runway 14 cleared for takeoff", "cleared to land runway 14 full stop"). The other two only stopped an aircraft or kept it outside.
- After each list, the reasonable misses were added to the parts and to the phrase file.

### 13.4 Speed

Reading a sentence takes about 0.12 milliseconds. The longest text the input box allows, 240 characters, takes a few milliseconds.

### 13.5 In the browser

Checked with loose wording only: the sentence from the screenshot, a departure from push to departure control, an arrival from descent to the gate, a taxi with a crossing, holding short of a runway on the way, and a Class D visitor who was first given the wrong direction. Refusals were checked too: conditions, questions and nonsense.

### 13.6 Changes in the game itself

The loose wordings showed a few things that did not work in the standard wording either:

- **Hold short of runway 18** now works: at the end of a taxi route, or by itself while the aircraft taxis. The aircraft stops there until it is cleared to cross. Said by itself it takes back a crossing clearance, unless the aircraft is already on the crossing.
- **A crossing can be cleared on the way back to the flight school**, in the same sentence as the route.
- **An aircraft that was told to hold position** moves again when it gets a new route.
- **A Class D visitor** says "unable, we are westbound" when it is cleared in the wrong direction.

---

## 14. Why there is no Claude call

The user suggested a language model for the mapping, if convenient. It was considered, and the built process does without one:

| | The process above | A Claude call for every sentence |
|---|---|---|
| Speed | under a millisecond | one to several seconds, while the aircraft keep moving |
| Cost | none | a small amount for every sentence, on the user's API key |
| Without a network or a key | works | does not work |
| Same input, same result | always | not guaranteed, so it cannot be tested in the same way |
| In the built version of the game | works | needs a server, because a key must never be in the page |

It can still be added later for the sentences that are left after stage 6, without changing anything above. [llm-parsing-plan.md](llm-parsing-plan.md) describes that step in detail. The conditions would be:

- **When:** only if words fit nowhere. Never for a question, a negation, a condition, an unknown callsign or a missing runway.
- **What it returns:** one sentence from the list of accepted commands, or "none". It does not act.
- **Check:** the sentence goes through stage 5 like any other. The runway, taxiways and numbers in it must also be in the typed text.
- **Where:** on a server, so the key never reaches the browser.

---

## 15. How to add a wording

1. **Find the part** in the `PARTS` table in [src/radio/freeform.ts](src/radio/freeform.ts), and add the wording to its line:

   | Written | Means |
   |---|---|
   | `a \| b` | one wording or the other |
   | `(a \| b)` | one of these |
   | `[a \| b]` | one of these, or nothing |
   | `<runway>` | a value from section 6.1 |

   For example, `cancel [the | your] takeoff [clearance]` covers six wordings.

2. **Add a line to [src/radio/freeform-phrases.txt](src/radio/freeform-phrases.txt):** the state of the aircraft, what the player types, and the accepted command. Use `~` if it must be refused.

   ```text
   parked | american 1522 you are good to push 14 | pushback approved, expect runway 14
   parked | american 1522 push when the truck is gone | ~
   ```

3. **Run the test:**

   ```bash
   npx vitest run src/radio/freeform.test.ts
   ```

   It fails if the wording is not read as that command, or if it changed the meaning of any other line.

Other additions:

| To add | Change |
|---|---|
| Another spelling or abbreviation of a word | a line of `SPELLINGS` in `words.ts` |
| An ordinary word that is wrongly corrected | the `ORDINARY` list in `words.ts` |
| A new command | first in the strict rules, then a line in `COMMANDS` or `FLYING` in `freeform.ts` |
| A new flight | one entry in `FLIGHTS` in `callsigns.ts` |
