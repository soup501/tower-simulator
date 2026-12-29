# Shift scenarios: continual, realistic traffic

Status: built. Sections 1 to 8 are the original plan; sections 9 to 11 say what was built and where it differs. Traffic rates and caps are tuning values chosen for play, not McAllen statistics.

## 1. Goal

A shift keeps running for as long as you play. Airliners fly in, park, and fly out again. Flight school aircraft fly patterns, leave the airspace and come back. There is always something happening or about to happen, and never more than one controller can handle.

The five current scenarios stay exactly as they are, for debugging.

## 2. The scenario menu

| Group | Scenario | Traffic | Aircraft at once |
|---|---|---|---|
| **Shifts** | Quiet morning | A few airliners, one or two Cessnas | 3 to 5 |
| | Training day | Mostly flight school: patterns, trips out and back. An airliner now and then | 5 to 7 |
| | Airline rush | Arrivals and departures in waves, with one Cessna in the way | 7 to 10 |
| **Testing** | All traffic, Airline departure, Flight school Cessna, Arrival on final, Busy | Unchanged, no added traffic | 3 or fewer |

Every shift starts with traffic already under way: one aircraft on approach, one at a gate about to call, and one Cessna. The first call comes within 15 seconds.

Each shift gets a random seed, shown in the end-of-shift panel. Entering the same seed starts the same shift again. Traffic also depends on what you say and when, so an exact replay needs the same instructions at the same times.

## 3. Life of each aircraft

| Traffic | Journey |
|---|---|
| Airline turnaround | Enters from the north, northeast or west → ILS → lands → gate → 10 to 20 minutes parked → calls for pushback under a new flight number → departs → handed to Departure → turns toward its destination → leaves |
| School pattern | Calls from the flight school → taxi → 2 to 5 circuits, some touch and go, some full stop → back to the school → rests → flies again |
| School trip out | Departs VFR to the north, west or east → leaves the Class D → practice area 8 to 12 NM out for 10 to 20 minutes → calls inbound → pattern entry → lands → back to the school |
| Visiting light aircraft | Calls 10 NM out → lands → parks → leaves later, or crosses the airspace without landing |

- Airline routes: United to Houston, American to Dallas and Phoenix, as researched in [airport-and-traffic.md](airport-and-traffic.md). Flight numbers beyond the researched ones are made up for the game.
- Nothing enters from, or is routed to, the south. Mexico is a few miles away.

## 4. The traffic director

A new file, `src/sim/traffic.ts`, decides what happens next. Each shift is a small table of data: how often each kind of traffic appears, and its limits. A new scenario is a new table, not new code.

1. **Separate timers.** Arrivals, departures, patterns, trips and visitors each have their own random interval.
2. **Never quiet for long.** If nothing new has happened for 3 minutes, the next event is brought forward.
3. **Never a pile-up.** With 4 calls waiting for an answer, or at the aircraft limit, new traffic waits. Aircraft already flying still make their calls.
4. **Never stops.** A blocked event is retried after 30 seconds. Full gates make a parked airliner ask to depart sooner.
5. **Fair starts.** Arrivals appear at least 5 NM or 1,000 ft from other traffic. Callsigns on frequency are never close to each other.
6. **Repeatable.** All random choices come from the seeded generator.

## 5. What is in the way today

I ran complete flights through the current simulation. A single airliner can arrive and park, or depart and leave, without trouble. These problems would break a continuous shift:

| # | Problem found | Fix |
|---|---|---|
| 1 | The app never turns the existing traffic spawner on, so no extra aircraft has ever appeared in the game | Shifts start with a seed |
| 2 | The spawner only makes arrivals, uses two callsigns, and stops for good if the gates fill up. In 60-minute tests, arrivals came 11 to 15 minutes apart | Replace it with the traffic director in shifts |
| 3 | Parked airliners disappear after 2 minutes and never depart | Turnarounds |
| 4 | Taxiing aircraft drive through each other. Three jets sent to runway 14 ended up on the same spot | Stay behind the aircraft ahead, and queue at the hold |
| 5 | A departure with no heading flies runway heading, and left the map 15 NM south of the field, over Mexico | Turn on course after the handoff to Departure. Before that, turn away from the border by 3 NM |
| 6 | A light aircraft more than 6 NM out is refused a downwind entry, and is refused base or straight-in | Allow all three from up to 15 NM |
| 7 | "Frequency change approved", "resume own navigation" and "proceed on course" are understood but do nothing | Make them work for departures |
| 8 | "Make left closed traffic, runway 14, cleared for takeoff" does nothing. Only "left closed traffic approved" works | Accept both |
| 9 | With a strip selected and no callsign spoken, "taxi to gate 2 via Alpha, Delta" fails, because the text before the first comma is taken as the callsign | Remove only a real callsign |
| 10 | Aircraft that have left stay in memory for the whole session, and so does every radio call | Drop departed aircraft after a few minutes. Keep the log, but only draw recent calls |

## 6. Build order

Each step can be played and checked in the browser before the next one.

1. **Fix the wording and flying gaps** (5 to 9). Done, along with the danger radar (see below). These help the testing scenarios too.
2. **Taxi spacing and the runway queue** (4). Two aircraft meeting head-on on one taxiway need a rule: the arrival waits clear of the runway until the way is open. This is the hardest step.
3. **Traffic director with airline arrivals, turnarounds and departures** (1, 2, 3, 10). *Quiet morning* becomes playable.
4. **Flight school**: a fleet of four Cessnas flying patterns and trips out and back. *Training day* becomes playable.
5. **Waves and visitors.** *Airline rush* becomes playable. Tune all three.
6. **Menu**: Shifts and Testing groups, with the seed shown.

## 7. How it will be tested

- **A robot controller**, used only in tests, answers every call with standard phrases. It works each shift for 2 simulated hours on 10 different seeds. The run passes when:
  - no 10-minute stretch passes without a new call or a new aircraft (relaxed from 3, by your decision), except when traffic is held back by rule 3
  - every kind of traffic completes its whole journey
  - no aircraft is stuck, on top of another, or south of the border
  - no incident is caused by where traffic appeared
  - the aircraft limits hold
- **Nobody answering:** the same shifts with no controller for 1 hour. Traffic must hold back, not pile up.
- **Testing scenarios:** their existing tests must pass unchanged, so they still give the same results.
- **Browser:** play each shift at 1×, then run it at 32× while watching the maps and the radio log.

## 8. Not included

Runway 32 and wind changes, weather, emergencies, cargo and military traffic, scoring, and saved games.

## 9. Step 1 status

Done: problems 5 to 9, and the danger radar.

- **Departures** with no instructions fly runway heading to 500 ft, then turn north-east (50°).
- **"Make left closed traffic"** is understood. Closed traffic, downwind, base and straight-in are accepted from up to 15 NM. Base and straight-in turn an airborne aircraft into an arrival on the approach.
- **"Resume own navigation" / "proceed on course"** clear the controller's heading and altitude. **"Frequency change approved"** is read back.
- **Instructions with no callsign** keep their whole text. Only this aircraft's own callsign is removed.
- **Danger radar** (`src/sim/radar.ts`): TOO CLOSE (inside 3 NM and 1,000 ft now) and COLLISION COURSE (closest approach inside 1.5 NM and 500 ft within 90 s). Shown as a banner and a red line on the regional map. It changes no state.
- **Testing scenario** "Danger radar test" (new): two aircraft 5 NM apart on a head-on track, for checking the radar. It is a debugging scenario and sits with the other test scenarios.

## 10. Status of steps 2 to 6

- **Step 2, taxiing** (`src/sim/world.ts`, `taxiBlocked`): each taxiway segment holds one aircraft. An aircraft moves on
  only when the next segment is empty and the node at its far end is free; otherwise it waits at its node.
- **Deadlocks** are not solved for you. Aircraft that wait for each other in a ring, through the runway exit too, are
  logged as a ground conflict, which counts as a violation. The banner names them. `#delete <aircraft>` removes one, and
  `#delete` alone removes the selected one.
- **Step 3, traffic director** (`src/sim/director.ts`, `src/sim/shifts.ts`): a parked airliner asks for push and start
  15 to 25 minutes after parking. New departures appear only while gates are left for arrivals. At most 14 aircraft are
  active. A returning flight replaces its old record, so the radio always reaches the current one.
- **Step 4, flight school** (`src/sim/flights.ts`): Cessnas N123AB, N55QQ and N44HV call for taxi from the ramp, for
  closed traffic or a VFR departure. UAL1234 and N218VT are reserved for the sample traffic cards.
- **Step 5, waves and visitors**: the airline rush has banks, with arrivals 1 to 2 minutes apart for 8 minutes of every
  20. The visitor N73MC calls from about 10 NM out, lands, parks and leaves the ramp.
- **Crossings** (`src/sim/transit.ts`): N81RT calls the tower 10 NM east or west and asks to cross the Class D at
  2,000 ft, about twice an hour. "Transition approved" lets it in. Without a clearance it circles about 5 NM out, asks
  once more after 4 minutes and leaves after 10. "Remain outside the class delta" keeps it out. A heading or altitude is
  not a clearance to enter. This is a game rule: in reality two-way radio contact is enough for Class D.
- **Step 6, menu**: the Shifts group and the Testing group, with the seed shown and a New seed button. A shift repeats
  exactly for the same seed and the same instructions.
- **ILS**: an arrival cleared for the approach on a heading that would miss the localizer turns to join it by itself.

## 11. Limits and the result

The robot controller in `src/sim/robot.ts` exists only for the tests. It plays each shift through the same radio commands
as a player, and clears each ground conflict "by hand" by typing `#delete`.

By your decision the limits in section 7 were relaxed: a 10-minute gap (was 3), 10 m between aircraft on the ground (was
40 m), and stuck means 20 minutes (was 10). Stuck now counts time without progress, in one phase and at one taxiway node:
an aircraft that moves up in a long takeoff queue is not stuck. Collisions and mid-air incidents must be zero, and a
shift may need at most 6 deletions.

Result: all 30 runs pass (seeds 1 to 10, two hours each).

| Shift | Flights | Most at once | Longest gap | Deletions | Losses of airline separation |
|---|---|---|---|---|---|
| Quiet morning | 25 to 32 | 9 to 11 | 4.6 min | 0 to 3 | 0 to 1 |
| Training day | 24 to 34 | 8 to 12 | 4.8 min | 0 to 6 | 0 |
| Airline rush | 33 to 39 | 10 to 12 | 5.1 min | 0 to 6 | 1 to 3 |

The tests do not limit losses of separation, because they depend on how the controller spaces arrivals. Quiet morning and
Training day hold more aircraft at once than the table in section 2 planned; parked aircraft are counted too.

An earlier version of this section blamed very short taxi segments and called for a routing redesign. That was wrong. The
segments are about 18 to 100 m long, and the stalls came from ordinary bugs: a gate with no route, a missing link between
taxiways Alpha and Delta, landed aircraft that others could not see, and parked Cessnas that never left.
