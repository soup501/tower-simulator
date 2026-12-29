# McAllen Control
## Browser game implementation specification

Research baseline: 23 December 2026. Working title: McAllen Control.

The player runs Ground and Tower at McAllen International Airport (KMFE) and handles a bounded set of Valley Approach traffic on the same desk. They transmit by speaking or typing informal English. Aircraft answer with aviation-style radio calls and fly the instructions that were actually issued. A guided opening introduces one task at a time, then the airport stays open and offers progressively denser traffic. Controller errors can cause persistent incidents. The shift continues and the end-of-shift review preserves what happened. The first release is the browser game.

### Handoff files and precedence

1. **This specification** defines launch scope, control behavior, incident policy, software interfaces, milestones and release criteria.
2. [KMFE airport and traffic research](airport-and-traffic.md) supplies the source register and effective dates, airport topology, airspace, surface and radio facts, ILS profile references, airline evidence and local flight-school context.
3. [Radio and procedures](radio-and-procedures.md) supplies the command catalog, phraseology and pilot readbacks, FAA references and procedural fixtures. Where it describes optional roles, high-fidelity variants, or a suggested simulator safeguard, apply the launch decisions in this document first.
4. The design concepts compare three layouts on the same example traffic. **Airspace Atlas** is the selected direction. [Interface design specification](interface-design.md) records the layout, visual direction and interaction behavior for implementation.

Treat the attached Navigraph/Jeppesen screenshot as a reference from the user. It supplies the C2 training-area clue and a legible airport layout. Chart notes describe airport operations. Source exact game data from the effective FAA products and draw an original map.

## 1. Launch decisions

| Area | Implementation |
| --- | --- |
| Positions | One Ground/Tower desk with built-in Valley Approach controls. Ground, Tower and Approach keep distinct frequencies, controller labels, contact state and jurisdiction. The player no longer selects a position. |
| Map | Large north-up regional view, permanently available airport inset, and permanently visible radio history and composer. Expand the inset in place for surface work. |
| Airspace | Published KMFE Class D while tower is active. Show neighboring sectors and the US–Mexico boundary when in extent. A 10 NM outward buffer is a camera and traffic-visibility layer with no radio or control authority of its own. |
| Traffic | Scheduled American and United route families supported by airport/airline evidence, GA training from the C2 area and external arrivals, VFR transits, and practice approaches. Gate assignments, callsigns, demand and times are generated for each fictional shift. |
| Radio | A single type-and-send composer, voice push-to-talk and durable callsign-colored history. Clear transmissions commit immediately. Ambiguity prompts a concise confirmation with the candidate value and an edit path. |
| Weather | Use observed KMFE METAR if fresh, then choose an eligible initial active runway. Later observations inform the player. All later runway changes are manual. Typed play works with cached or scenario weather when disconnected. |
| First session | Guided opening and then an open-ended traffic ramp. Pause and End Shift remain accessible. |
| Consequences | Credible instructions can create unsafe situations. Incidents happen in the simulated world and are recorded. Traffic continues after incidents and after collisions. |
| Assistance | Guidance is limited to the opening. After the opening, show pending calls, aircraft status and actual incidents. Pilot readbacks remain consistent. |
| Later work | Score, progression, executable packaging, cloud voice, multiplayer, full sector simulation and advanced procedural variants are later work. |

Working defaults to validate in playtesting include the example demand rates and cooldowns, 1× and 2× time modes, a service cap, target viewport dimensions and simplified aircraft performance. All are versioned tuning data. Browser target for voice is a current Chromium-family browser with working browser speech recognition. Typing is the reference path in all supported browsers.

## 2. Geography, routes and a versioned airport pack

### 2.1 Data ingest

Create a pinned KMFE pack that is validated at build time. Keep raw inputs and reproducible ingest tooling outside the runtime download. The pack carries its own schema version, per-feature source identity, effective period, confidence and an optional modeling note. Use the FAA airport diagram and FAA airport records for runway and ramp facts, the active FAA airspace order plus applicable amendments and verified geometry for the Class D footprint, FAA approach plates for procedures and FAA NASR for waypoints and airport/frequency details. The research date may fall on a product transition, so compare each product's printed effective period and keep a coherent baseline. Source gates and traced taxi centerlines separately from runway survey data. Rebuild the pack in CI from reviewed committed inputs. [FAA NASR subscription](https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/), [FAA airspace designations](https://www.faa.gov/regulations_policies/orders_notices/index.cfm/go/document.current/documentNumber/7400.11)

Store WGS84 runway-end, threshold and airport reference coordinates in the pack. Convert to a local east-north plane in meters to run motion, distance and collision tests. Use one tested inverse transform for map labels and export. Retain geographic geometry for buffer construction near the national boundary. Ground speed and indicated airspeed use knots in the interface. Calculations may use meters and seconds internally. Distinguish altitude feet MSL, height feet AGL, magnetic heading and true track at the type level. Heading 360 and internal 0 represent north. Octal squawks are strings and preserve leading zeros. VHF frequency stores an integer in kHz with one stable display format.

| Airport pack group | Required shape |
| --- | --- |
| Airport | ICAO, IATA, official display name, reference point, elevation, IANA timezone America/Chicago, modeled tower-open interval and published source. |
| Runway pavement | Physical runway ID, endpoints, surveyed width and surface polygon, thresholds, displaced thresholds, directed runway IDs and magnetic courses, declared distances with sources, category and operating constraints. Physical occupancy is shared by reciprocal ends. |
| Surface | Directed graph of gate stops, apron exits, ramp boundary, taxi centerlines, intersections, approach/exit nodes, holding positions, runway entry/exit and validated crossing edges. Every edge has geometry, width class and provenance. |
| Procedures | Procedure ID, runway, localizer ID and frequency, course, fix list, leg sequence, altitude constraints, GS parameters and missed approach. Mark any simulated vector corridor and assumed terrain floor independently. |
| Airspace | Actual footprint and altitude limits, time applicability, adjacent sectors or providers, national boundary, display bounds and a separately generated 10 NM buffer polygon. |
| Routes | Route family, endpoints and direction, marketing carrier, known or unspecified operating-carrier pool, real route evidence and dates, fictional shift spawn weights and allowed aircraft archetypes. |

Rwy 14/32 is the main runway. Rwy 18/36 is a separately drawn short runway. Preserve actual taxi crossing locations and the C2 apron area. The runways' pavements do not physically intersect. Access dependencies can still create runway-crossing and shared-taxiway conflicts. Encode HS1 and the reported tower visibility limitation north of C2. Run-up activity happens at modeled GA locations away from the terminal apron. Keep gate IDs grounded in public evidence where possible and treat gate airline assignments as scenario data. Place the flight-school spawn at a modeled C2 training apron until an exact operator ramp assignment is verified. Protect the scheduled passenger traffic pool from any runway designation it cannot use, including the published 18/36 restriction. The airport brief controls exact dimensions where the chart and airport records differ.

### 2.2 Airspace and display coverage

KMFE's published Class D is a 4.1 NM footprint around its published reference location, clipped at the Mexican boundary, from the surface through 2,600 feet MSL while active. Apply the Class E surface status for an out-of-hours scenario. The first playable shifts use a tower-open setting. Real-world Harlingen Class C can appear as context when its airspace is in view. Valley Approach is the radar service, with a frequency and simulated service area that remain independent of the plotted Class D. Keep Mexican airspace and neighbor facility control distinct from KMFE. [FAA Order JO 7400.11M](https://www.faa.gov/regulations_policies/orders_notices/index.cfm/go/document.current/documentNumber/7400.11), [FAA AIM airspace](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap3_section_2.html)

Generate the outer camera coverage from a geodesic or locally projected 10 NM buffer around the published Class D polygon. Along its circular arc, the extent reaches roughly 14.1 NM from the center. Render a thin dashed viewing boundary with a plain legend. Call it a viewing buffer, and allow users to zoom beyond it for orientation. The camera's ability to show a target and the simulation's authority to give it an instruction are independent. Display-only traffic on a neighbor frequency continues autonomously. Spawn traffic with enough lead distance for the scenario. Use additional offscreen staging when a sourced fix or realistic vector sequence needs more room.

Ground view uses airport-scale zoom and shows pavement, gate/apron geometry, readable taxi labels, runway hold lines and highlighted taxi assignments for the selected aircraft. Air view shows aircraft icons, short history trails, optional projected tracks, heading/speed/altitude tags, ILS centerline and published fixes at useful scale. Orient the plane nose to true aircraft heading, use the short projection line for ground track, and label headings in magnetic terms. Wind can cause them to differ. Use CSS pixel sizing for tags and a collision-aware label placement with a leader line. If space is tight, preserve selected aircraft labels, urgent state and pending-request visibility. Provide an off-map aircraft list for keyboard navigation and tag occlusion.

### 2.3 Airline generation

Build the starter route set around United KMFE–KIAH and American KMFE–KDFW and KMFE–KPHX. American announced the Phoenix service daily and year-round on the E175, and the airport board shows active service. Store dated evidence and the announced equipment separately from per-flight actual operator or aircraft. Preserve marketed and operated-by fields separately, including regional carriers when known. Validate the route by airport and carrier evidence, never by a broad route-search page that may include connections. Airlines in the researched airport timetable beyond the requested American and United pool remain available as future content. Start with 737 and E175 archetypes on routes supported by the source register, and add more equipment only with verified route compatibility. Use plausible normalized broad fleet sets until date-specific equipment is verified. [McAllen airport departures](https://mcallenairport.com/DeparturesPage.aspx), [American Phoenix launch announcement](https://news.aa.com/news/news-details/2025/American-Airlines-sets-the-stage-for-summer-with-15-new-routes-NET-RTS-12/)

Real callsign presentation is separate from route identity. Use stable internal aircraft ID, pilot spoken label and UI flight label. If a simulated service uses ICAO UAL, render UAL1234 in a data block and speak United twelve thirty-four. Treat UA1234 as an accepted alias. A validated regional operator can use its own telephony while retaining the marketed brand and flight number in the strip. Avoid two near-identical flight IDs in the tutorial, and allow them at higher traffic stages with explicit collision-safe disambiguation. GA registrations are generated, consistent per shift, and distinct. A short GA identifier requires a lawful simulation context and a unique match on frequency. Pilot asks for clarification when the controller uses an unclear alias.

## 3. Radio, natural language and transmission

Read the companion procedure catalog before implementing intent families. It provides grounded phraseology, expected state authority and pilot readbacks. Phraseology formats outgoing pilot replies and optional tutorial examples. Players can speak or type direct natural English.

### 3.1 One authoritative command path

1. A local radio input adapter emits a draft with channel snapshot, source, raw text and stable request ID. Keyboard focus, a selected aircraft and the channel are context.
2. Normalize casing, phonetic digits, facility names, common aliases, units, runway identifiers and known taxiways or fixes. Keep both the raw and normalized text.
3. Resolve recipients against the current channel and acknowledged handoff state. An explicit callsign overrides the selected strip. A selection can fill an omitted callsign when it is on frequency and the draft visibly names that target. Ambiguous target, numeric value, conflicting intent or competing segment consumes no authorization. Stale selections may not silently retarget a draft.
4. Parse a bounded list of typed commands. Recognize paraphrases through composable dictionaries, context-scoped number handling and small grammar modules. For example, “United twelve thirty-four, you can push now and start, plan on fourteen” and “push and start approved, expect runway 14” emit the same approvals and runway expectation in scope. Expectation and advisory verbs never become authorization.
5. Validate candidate structure, position authority, recipient context and command applicability on the latest authoritative tick. Produce explicit accepted, rejected, unable or needs-clarification results. Determine which actions affect aircraft state using the flight and runway modes.
6. Commit a single event transaction and queue canonical readback. Represent advisory, replaced, rejected and accepted parts distinctly. Preserve an intent's actual effect even when its unsafe consequence comes later. Only the engine may issue, cancel or expire authorizations.
7. A retry using the same request ID returns its prior outcome. If two commands target the same aircraft on the same tick, deterministic sequence number resolves order. Pilot hears one logical transmission once. Replay uses the recorded command and outcome, so it never calls an external parser or microphone.

Build the launch parser as local TypeScript. It must handle varied phrasings and explain unknown or ambiguous parts. Design a provider interface so an optional model extractor could later propose structured candidates. Such candidates would pass the same local validator, offline fallback, replay contract and quality suite. The responder never invents headings, taxiways, fixes or clearance state. In an example, “American 2448, come right to one one zero, down to two thousand, then expect the ILS one four” records heading, altitude and expectation, leaving the approach clearance unissued.

Compound commands carry lexical order and explicit conditions. A vector, altitude and approach clearance can be validated together. If the trailing arbitrary phrase could change a safety-critical scope or contradict the first command, show the ambiguity in the draft without committing any part. For a well-formed compound command with a guard failure, commit only the safe-to-interpret independent parts and have the pilot identify the exact part they are unable to comply with. For dependent subcommands, validate the group in order against a temporary state and commit the group atomically. Cancel, correction and “disregard” refer to the intended aircraft, scope and active authorization. Once a movement happened, correction controls future behavior and leaves the history intact.

### 3.2 Voice behavior

- Inputs are a pressed transmit control with release-to-finish PTT, a remappable physical-key equivalent and typed send. Button and key focus show active transmit frequency. Start speech only after an explicit gesture and supported/permission checks. Do not bind PTT while typing in an editable field. Escape, loss of focus, permission loss or change of active frequency during PTT cancels the active session or safely retains its transcript as a labeled draft.
- Use an app-provided speech adapter. Feature-detect SpeechRecognition and the prefixed implementation. On supported browsers, prefer local recognition only when it is available in that browser. Otherwise show where audio goes before enabling browser recognition and preserve typing. Provide keyboard-accessible microphone state, listening indicator, editable ambiguous result and clear retry.
- Release ends capture. Use the final result, never partial text, for submission. A timer ends stalled recognition. Compare alternative transcriptions on callsign, runway, frequency, heading, altitude and squawk. A provider confidence signal alone cannot make a critical token safe to guess. Clear drafts commit without confirmation. Confirmation shows the interpreted target/parameter next to original phrasing when one required field or meaningful intent is ambiguous.
- Do not send synthesized pilot audio into voice recognition. Normal radio queue holds pilot speech during PTT and releases on exit. A busy live channel is visible, and critical interruptions can enqueue higher-priority messages without dropping the original history. Per-channel air time and speech latency are simulation events. Playback speed, mute and captions are preferences. The game remains playable with synthesis muted or unavailable. Do not store raw microphone audio. [MDN Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API), [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)

### 3.3 History structure and examples

Every radio entry carries an event ID, sim tick, timestamp, channel kHz, speaker kind, display label, aircraft ID if known, transcript, related command ID and delivery state. Display entries simultaneously across frequencies by default. Optional filters never hide the whole panel or silently change transmit selection. Channel chips and label text complement color. Render text as text. A transmission's aircraft color follows the aircraft through ground, tower and approach. If a controller addresses one aircraft, use its color for the marker and display the controller label. Multi-aircraft announcements have a neutral or multi-target marker.

If the player is reading earlier history, keep scroll position and show a New Messages button. Keep a compact latest-live area accessible on narrow screens and preserve draft text across map and frequency changes. Screen readers get concise new-entry announcements. Do not narrate physics ticks, pointer hovers or command suggestions during the auto-announce stream.

Sample shift exchange:

    Ground 121.800
    UAL1234: McAllen Ground, United twelve thirty-four, gate three, request push and start.
    Ground: United twelve thirty-four, push and start approved, expect runway one four.
    UAL1234: Push and start approved, expect runway one four, United twelve thirty-four.

    Tower 118.500
    N572MC: McAllen Tower, November five seven two Mike Charlie, holding short runway one four, ready for departure, closed traffic.
    Tower: November five seven two Mike Charlie, runway one four, line up and wait.
    N572MC: Runway one four, line up and wait, November five seven two Mike Charlie.

    Valley Approach 126.550
    AAL2448: Valley Approach, American twenty-four forty-eight, descending through three thousand, information Bravo.
    Valley Approach: American twenty-four forty-eight, turn right heading one one zero, descend and maintain two thousand.
    AAL2448: Right heading one one zero, down to two thousand, American twenty-four forty-eight.

The last exchange illustrates a command, not a valid intercept from an unspecified position. Only scenario trajectories verified for the chosen geometry should train the ILS sequence. Tutorial or UI labels may use digits for legibility. Voice synthesis can use a speech form with digit groups, airline telephony, phonetic letters and the proper reading for a frequency. A pilot request is never clearance. “Ready for departure” belongs to the runway workflow. “Ready for push and start” belongs to apron handling. Simulate local ramp approval for gates where enabled by the scenario, and model small aircraft that start on their apron before calling for taxi.

### 3.4 Supported command families

The release parser needs multiple natural phrasings, values, current state checks, canonical pilot response and test fixtures for each table row. The deeper procedure catalog specifies IFR distinctions, authorization conditions and variants.

| Family | Launch coverage |
| --- | --- |
| Contact and information | Stand by, say again, confirm, contact position/frequency, monitor, remain this frequency, report position/fix/downwind/final/runway clear, current ATIS, wind, altimeter, traffic advisories and sight acknowledgment. |
| Clearance and start | Simplified IFR clearance to destination via loaded route with initial altitude/departure/squawk, as applicable. IFR readback, clearance amendment, hold for release, release, startup/push authorization where modeled, push facing, hold push or cancel. Distinguish expected and assigned runway. |
| Surface | Taxi to runway, gate, ramp or holding point via named route. Hold position, hold short, give way, stop, continue, expedite, cross explicit runway at an authorized point, back-taxi when modeled, exit via named taxiway, frequency handoff. |
| Runway | Line up and wait, cleared for takeoff, cancel takeoff clearance, landing clearance, continue approach, go around, stop on runway for the intended addressed aircraft when physically possible, runway change and wrong-runway clarification. |
| Pattern | Make left/right traffic or join leg, extend downwind, follow, report, sequencing, full stop, touch-and-go, stop-and-go, option where permitted, missed approach and departure from pattern. |
| Terminal radar | Radar identification behavior, vector present/left/right/assigned heading, maintain/climb/descend to altitude, altitude restrictions until fix or established, speed adjustment/resume, direct to loaded fix, expect and clear ILS or published procedure, intercept and report localizer, contact Tower or departure, VFR transit and flight following termination. |
| Transponder | Squawk assigned code, change code, report code, IDENT, altitude reporting/appropriate standby, VFR code, emergency, communications failure and unlawful interference codes represented as simulation state. |
| Non-routine | Acknowledge emergency, ask intentions, say fuel/souls when appropriate, priority and runway coordination, missed approach instructions, unable, rejected takeoff, select alternate runway and log abnormal event. |

Context handling includes assigned-channel switch and acknowledgement, no authority from a nearby position by default, hold-short and runway clearance readback semantics, separate runway reservation from physical occupancy, consistent pilot response to incompatible actions, and deterministic handling of “cancel,” “continue,” “unable,” or “go around.” Further command families such as full en-route routing, visual separation coordination by local directive, or realistic non-precision approach minima can follow the launch pipeline.

## 4. Simulation architecture

### 4.1 Package layout

Use a TypeScript workspace with Vite and React for the browser shell. Use Canvas 2D with camera transforms and HTML semantic controls for both maps. Keep all airport data local to the build. A small Node service serves only the METAR adapter in the initial hosted deployment. Keep the frontend usable when that service is offline. Use browser storage for preferences and recent local shift saves. Use runtime schema validation for packs, command envelopes, and snapshots. Use Vitest for pure logic and Playwright for end-to-end browser paths.

    apps/web/             app shell, Atlas views, panels, Canvas renderers, input adapters
    apps/weather/         fixed upstream route, cache, decode, health and timeout
    packages/sim/         state transitions, time, geometry, movement, conflict detection
    packages/radio/       normalize, extract, resolve, render phraseology, radio scheduling
    packages/airport/    pack schema, KMFE cycle data, ingest transforms and provenance
    packages/scenarios/  tutorial, free shift, demand curve, traffic archetypes, fixtures
    e2e/                 browser workflows, mocked media and weather, responsive checks

Prefer explicit functions and data over ad hoc callback systems. Simulation logic is a deterministic runnable package with no DOM, Date.now, fetch or Math.random. Seed demand, spawn and motion variations with a seeded RNG. Partition random streams for distinct concerns so adding a voice changes neither traffic nor weather fixtures. Web Worker isolation is useful when measured stepping impacts input or canvas, and the package boundary should support it. Gating all progress on workers or backend simulation would slow the first playable slice.

### 4.2 Model and authority

    CommandEnvelope
      shiftId, requestId, source, rawText, normalizedText, channelKhz
      requestedAtTick, selectedAircraftId?, confirmedParameters?

    ValidatedCommand
      id, addressedAircraftId, controllerRole, orderedIntents[]
      expectedStateRevision, sourceEntryId

    Aircraft
      id, trackId, aliases[], callsignDisplay, callsignSpeech, marketingFlight?, operator?
      type, wakeCategory, flightRules, intent, sourceAirport?, destinationAirport?
      positionM, altitudeFtMsl, headingTrueDeg, groundTrackTrueDeg, targetHeadingMagDeg?
      speedKt, verticalSpeedFpm, autopilotModes, assignedFacility, radioState
      transponder, surfaceState, flightState, authorizationRefs[], pendingCallIds[]

    World
      clockTick, revision, seed, rngState, airportPackVersion, scenarioVersion
      runwayConfiguration, weatherSnapshot, aircraftById, reservations
      incidentRecords, pendingEvents, activeTutorialStep?, difficultyState

    Event
      sequence, tick, kind, payload, causingCommandId?, causingAircraftIds[]

Represent states as explicit tagged unions plus separate authorizations. An aircraft can be on a runway while its navigation state is lined up and its contact still assigned to Tower. A runway reservation can lapse without teleporting the aircraft or changing physical occupancy. Persist authorizations with scope, target runway/edge/fix, issuance sequence, conditions and cancellation or fulfillment. Frequency has acknowledged contact, pending transfer, target role and delivery/timeouts. Assign Approach authority only for modeled terminal tracks and service requests, then return to Tower for runway control and to Ground after clear. External facility ghosts can appear on radar context and keep flying independent trajectories.

### 4.3 Fixed time and motion

Run the engine at a fixed 100 ms step initially. Derive wall time from a monotonic adapter. Render at the browser refresh rate with snapshot interpolation. Cap wall-clock catch-up results after hidden tab, device sleep or developer tools halt. Pause on visibility loss by default for launch so the player returns to the same traffic state. Configure an initial 1× live speed, with accelerated time available in free shift. Speed scales simulation time and movement consistently. Avoid consuming radio calls without a chance to react, particularly during PTT and rapid acceleration.

In a tick, process weather and facility events, accept new command envelopes, evaluate clearances, advance aircraft by state, compute occupancy and separation from swept paths, publish incidents and progress timers, then create a checkpoint when due. Agree on and test same-tick tie breaking for reservation and movement events. Use clamped acceleration, turn rates and altitude rates. A jet traveling at cruise speed should not snap toward a new heading or continue at cruise speed down to touchdown. Performance limits come from archetype data. Surface path following uses continuous progress along graph centerlines and respects holding points, aircraft footprint, edge speed and travel direction. Runway distance units and projected map size require fixture measurements. A takeoff clearance can authorize runway entry and departure from the assigned holding position without a separate LUAW. It authorizes roll only after the aircraft aligns, and never substitutes for a crossing clearance on another runway.

### 4.4 Surface and air flows

**Departing airline.** Spawn at compatible gate. Pilot receives or reads back simplified IFR clearance as required by scenario. Ask for push/start where applicable, physically push and start, wait or request taxi, traverse authorized segments, hold short, call or transfer to Tower, line up with valid authorization, wait for takeoff clearance, roll, rotate, climb and transfer to Approach or departure. Release gate and runway occupancy through geometry and clear state.

**Arriving airline.** Enter region with a known flight plan and a Valley Approach check-in. If assigned runway 14 or 32 ILS, follow vectors and altitude assignments, intercept through the validated procedure logic, then contact Tower. Airframe can fly an approach under its own clearance. Landing requires separate Tower clearance. Roll through the selected/available exit, call runway clear when footprint is past the hold line, then transfer to Ground and taxi to a compatible free gate.

**C2 trainer.** Spawn at the modeled apron, start, ask taxi and request closed traffic. Use the eligible runway and an authored right/left pattern determined by the airport pack and scenario. Simulate separate touch-and-go clearances or option where given. After the requested circuits, pilot asks for full stop or departure as appropriate. Include crossing authorization if the routed taxi path intersects runway pavement.

**VFR transition.** Pilot calls before entry with position, altitude, direction and request when participating. Model two-way communication and the requested through route under Class D rules. A stand-by call whose phrasing includes the callsign can establish communication, while an instruction to remain outside stays binding. Keep overflight, airport landing, practice and radar services separate. If communication is absent and entry conditions are unmet, pilot holds or takes a feasible remaining-outside path and calls again. A neighboring boundary crossing never grants the player ownership. [FAA AIM Class D](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap3_section_2.html), [14 CFR § 91.129](https://www.ecfr.gov/current/title-14/section-91.129)

### 4.5 ILS vectors

Implement RWY 14 and 32 from separately validated profiles in the airport pack. Model one procedural arrival and a vectors-to-final path on each. The active cockpit nav state tracks assigned heading, heading capture, armed localizer, localizer capture, GS armed/captured, stable final and runway clear/missed approach. A pilot following a heading stays on the assigned vector unless authorized to intercept or otherwise instructed. Model clearance once established on a published segment and the common vector-with-clearance case before capture, with an assigned altitude to maintain until established. A heading, altitude restriction and approach clearance can be one command. Maintain the assigned altitude until the applicable establishment condition succeeds. ILS clearance does not clear to land. Short runway 18/36 remains available to eligible visual traffic in launch.

Use explicit per-procedure tolerances for course intercept angle, authorized segment position and altitude guard, in line with the simulation's chosen FAA procedural subset. Actual Valley MVA sectors or local agreements require verified data. Use authored vector corridors with versioned scenario altitude floors when that data is unavailable, and label the approximation in the game documentation. Never present those floors as published MVA. A technically valid but poor vector can lead the aircraft to miss the intercept, go around when appropriate or call unable, consistent with physical performance. Keep approach minima and equipment constraints tied to the exact procedure and aircraft profile. Handle reversion to assigned altitude/missed procedure with explicit state transitions. [FAA JO 7110.65 approach clearance](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_9.html), [KMFE ILS/LOC 14](https://www.faa.gov/aero_docs/dtpp/2612/00985IL14.PDF), [KMFE ILS/LOC 32](https://www.faa.gov/aero_docs/dtpp/2612/00985IL32.PDF)

### 4.6 Consequences during play

Implement three layers and make their order observable in tests.

1. **Input and authority.** Invalid fields, stale confirmation, unknown taxiways/fixes and transmissions without controlling authority cannot mutate clearance state. Pilot responds where the transmitted instruction was actually heard. The interface states the ambiguity or critical mismatch in a concise status.
2. **Pilot behavior.** Consistent qualified pilots obey valid, feasible instructions and issue normal readbacks. They give “unable” for modeled physical limitations and apply their scripted safety action when appropriate, such as go-around on an occupied runway in sight. They avoid manufacturing wrong readbacks, random runway incursions or surprise delays that imitate controller error. A deterioration triggered by an intentionally chosen scenario is an event, with a separate origin classification.
3. **World consequences.** The player can assign intersecting taxi paths, issue conflicting authorizations, vector traffic into an unsafe proximity or neglect to clear a busy runway. Do not automatically rewrite or preempt valid instructions because a prediction sees a conflict. At the actual threshold, record runway incursion, loss of applicable modeled separation, wake conflict, hard go-around cause, or collision, as relevant. Incident categories are defined by versioned rule profiles with identifiers for debrief. Avoid applying one global 3 NM or 1,000 ft criterion to every track pair. Distinguish a radio mistake, delayed aircraft, safety incident and physical collision.

On a collision or immobilization, freeze or retire only affected tracks from active movement, retain the incident view, and mark blocked surface segments as unavailable. Incoming aircraft still need sequencing, alternate routing or diversion. Provide a deterministic recovery event after a scenario-configured response interval if the shift would otherwise become impossible. Continue sim time and background events. Show an actual-incident banner when it occurs and log all incidents through End Shift. Availability of replays does not affect whether an incident occurred. The debrief lists event time, related aircraft, position, context, affected published clearance, relevant radio entries and the observed outcome. It has no point totals or ranking.

## 5. Weather and runway configuration

Use a fixed endpoint serving the game's origin such as GET /api/weather/kmfe. The server checks only a bounded KMFE query against NOAA Aviation Weather Center, normalizes the observation, and caches results. AWC does not provide cross-origin access for this API. Aggregate all users at a deployed instance through shared cache or coalesced requests. Do not rotate upstream paths in response to rate limiting. Example upstream is a single METAR fetch by ICAO station with format=json. Parse error or no-data responses, enforce network timeout, apply reasonable backoff and display weather age. Serve the latest good observation on transient failures with its source and timestamp. [NOAA AWC Data API](https://aviationweather.gov/data/api/), [AWC METAR field reference](https://aviationweather.gov/help/data/)

Normalized fields: observed UTC time, station, wind-from true degrees or variable, sustained speed and optional gust, visibility, flight category/ceiling when available, altimeter, raw observation, and provenance live/cached/fixture. Initial engineering defaults are five-minute cache TTL and a 90-minute foreground freshness bound, both tuneable. Cache the most recent usable snapshot in browser storage. Recommend using fresh weather for free shifts and a pinned fixture for the tutorial so instruction order is repeatable. If a user starts a live-weather tutorial, choose the runway-appropriate variant before play. Expose observed timestamp and source. If weather fails, launch promptly with cached data labeled by age or a deterministic fixture. Save the chosen snapshot/events so replays remain identical.

Compute the wind-from vector in the same true coordinate basis as the geometric runway bearing. Compare shortest angular distance, signed headwind and absolute crosswind for each available directed runway. Include gust checks, runway eligibility by aircraft and weather, current closure and any published modeled-use conditions. For the airline configuration compare 14 and 32 first. For variable or calm conditions, use a documented scenario preference. For abnormally high winds or no eligible direction, enter a holding/diversion configuration or offer a published-supported scenario fallback with explanation. A runway marked primary for the UI can coexist with a separate GA assignment only when the scenario and safety rules support it.

In-play wind observations update the status and ATIS letter when material changes occur. Later wind changes never move runway assignments automatically. The player uses a runway configuration control to declare a transition plan and commit the new plan. Keep current aircraft instructions visible during the change. Stop scheduling new cleared operations against the old runway when the transition enters draining state. Give the player explicit ways to amend, cancel or re-clear affected flights. Wind display should communicate units and reference, such as 140°M / 9 kt. Keep raw METAR and synthetic ATIS separate. A published ATIS frequency does not imply access to recorded live audio.

## 6. Demand progression, scenarios and saves

### 6.1 Scenario opening

The tutorial uses source-backed geometry and a fictional deterministic shift. Guide steps tie completion to actual engine events, not click order. A proposed opening:

1. Ground has one gate push request. Highlight the aircraft strip and frequency. Show the example spoken intent and allow any clear equivalent.
2. After push completion, taxi to the specified hold-short point and observe a runway crossing example in a route where it really exists. The tutorial waits for acknowledged movement and a proper stop.
3. Transfer to Tower. Issue line up and wait so the player sees a plane physically enter and hold. Issue takeoff separately and hand to departure.
4. Handle a C2 trainer and a small VFR transit. Teach altitude/route and frequency ownership. Run one touch-and-go and demonstrate full-stop distinction.
5. On Approach, vector a known arrival to a verified intercept, issue an ILS clearance, observe capture, switch to Tower and issue a landing clearance. Send the arrival to Ground and then to a clear gate.
6. Clear the tutorial overlay. Start the demand ramp with the current world state, saved seed and traffic manager. The player may also skip the guide into a clean seeded shift at the start.

Instructional examples cease at step six. Pending calls and actual incidents remain. Do not automatically correct user mistakes during the guided opening. Offer a retry of an isolated tutorial step for training, recorded as a separate branch or fresh fixture.

### 6.2 Open shift demand

Begin with a 10–13 minute low-density band, then use roughly five-minute windows to raise demand. Count pending requests, simultaneous runway operations, small aircraft pattern loops and whether recent spawn backlog has room. Tune a default progression to something like 3, 5, 8, then 11–14 concurrently tracked aircraft across roles as a target cap, not a burst guarantee. Vary mix and arrival interval with seeded bounded distributions. Bias bursts toward plausible banked arrivals and departures, limit simultaneous spawns, and leave small recovery gaps. Track surface congestion and keep unavailable gates in queue. Add orbiting or diverting flows when delay thresholds are reached rather than piling aircraft up outside the camera. Ramp decisions are primarily based on elapsed sim time and scenario gates and never depend on a hidden score.

| Scenario | Acceptance journey |
| --- | --- |
| Guided opening | One departure, one trainer pattern, one transit, one ILS arrival. Every instruction can be typed in natural paraphrases. |
| Live open shift | Begin from fresh KMFE observation, leave training behind, ramp incoming mix, manage all frequencies and end shift with saved history. |
| Runway 32 reversal | Start on 14, receive meaningful wind shift, manually transition to 32, replan outstanding traffic and vector an arrival to the 32 profile. |
| Busy surface | C2 trainer and airline departures with conflict on crossing or common taxi segment. Detect actual incursion or confirm a proper hold. |
| Recoverable incident | Controller commits valid conflicting instructions, incident records persist, unaffected traffic continues, review confirms the radio history. |
| Offline typed session | Start browser game from packaged assets and fixture/cached weather. Audio recognition can be unavailable. All critical operations remain available. |

Save a checkpoint every 30 simulation seconds, on explicit pause and on end shift. Save engine version, pack ID, scenario version, tick, canonical state, traffic RNG state, radio history and event pointers. IndexedDB schema migrations should keep older local saves readable when feasible. When an incompatible pack or version cannot be loaded, expose a user-readable label and preserve the debrief/export rather than resetting invisibly. Use stable IDs when restoring. For replays, pin canonical events and periodic checkpoints and compare hashes of deterministic state for fixed fixtures. Aircraft snapshot fields used exclusively for rendering should not affect simulation checksums.

## 7. Implementation order and gates

| Milestone | Scope | Definition of done |
| --- | --- | --- |
| A. Build foundation and data pack | Monorepo, app shell, KMFE schema and baseline source set. Assert known facts and trace the first real surface routes. Load one pinned demo scenario and both cameras. | Clean install/build, deterministic pack validation, visible gates and taxi labels, correct N orientation, map coverage and traceable asset provenance. |
| B. Ground and Tower vertical slice | Pure engine, holds and reservations, one airline gate/yaw/push/taxi route, readbacks, line up and wait, takeoff, landing, rollout, exit and handoff. Build typed parser and persistent radio projection. | A player can handle departure and arrival end to end from normal UI with multiple natural phrasings. Improper generic taxi does not cross a runway. |
| C. GA and Approach | C2, pattern activity, touch-and-go, transits, squawk/IDENT and ownership, heading and altitude, both ILS profiles, handoff and go-around. | Pilots follow assigned targets via real timing/geometry, proper transitions, and separate approach/landing authority. |
| D. Live adapters and runtime | METAR endpoint, cache/fallback, startup runway selection and manual in-shift change. Browser PTT, voice fallback and optional synthesis. Save, pause and restore. | Browser permission denial and network outage exercise playable typed flow. Clear spoken/typed transmissions skip confirmation. Ambiguous tokens never silently mutate state. |
| E. Play loop and incidents | Guided start, deterministic ramp, scenario recipes, incident conditions and end-of-shift review. Profile balance, input and map rendering. | Uncoached controller can run 30+ minutes, provoke a modeled incident, handle traffic afterward and recover the right event in debrief. |
| F. Release readiness | Accessibility and narrow-screen layout, source audit, deployment smoke and documentation. | Fresh user can discover and finish the guide with keyboard or voice, then load a second shift. Browse-only app deploys with no executable dependency. |

For the first buildable commit after repository initialization, use one airline gate-to-takeoff slice with the KMFE pack and typed UI. It must prove that actual controlled aircraft moves from one state to the next through radio commands. Keep time shortcuts in fixtures explicit. Add GA, approach and live weather incrementally after that slice can be played.

## 8. Verification matrix

- **Data and geography.** Runway endpoint order and magnetic labels agree with sources. Confirm distinct pavement polygons, valid hold bars, every supported aircraft path to gate or apron, and at least one legitimate crossing. Test Class D point inside, clipped-in-Mexico point excluded, above ceiling excluded, boundary convention inclusive at 2,600 feet MSL and time/status controlled. Extent covers 10 NM outward along the design coverage, including the irregular edge, without affecting airspace entry rules.
- **Parser.** Provide at least three paraphrases for every common command family and a curated corpus of complete pilot-controller exchanges. Include common spoken callsign styles, N-number spelling, incomplete numeric values, similar flights, 090 versus 190, 14 vs 18, leading-zero squawks and squawk 8/9 rejection. Assert that “expect,” “continue,” questions and readback text do not grant clearance.
- **Transmit.** Explicit names override selection. Frequency mismatch shows inability or fails authority deterministically. Directory alias maps Ground/Tower/Approach correctly. Replaying confirmation after the recipient changes state produces fresh validation. PTT permission denial, unsupported browser, duplicate end event, and stale results after cancel leave voice clean and typing available.
- **Surface.** Push at blocked exit continues to wait. Taxi stops at hold short. Line up and wait arms runway occupancy without accelerating into takeoff. Takeoff cancellation before roll stops the authorization, while a later abort respects flight state. No automatic crossing or locking the next occupied runway. Wingtip or tail still within region prevents runway-clear. Reciprocal physical runway identity is shared.
- **Air.** Vector reaches commanded target with finite turn rate and true/magnetic conversion. Published and vector-to-final approaches for 14 and 32 recognize actual named fixes and eligible intercepts. An off-angle/altitude arrival fails capture naturally. Landing without clearance or with a lost approach exercises the appropriate pilot rule. VFR transition calls and pattern request flows use correct roles. Code and IDENT model radar labels and clear at FIR handoff or at designed expiration, and emergency state preserves history until resolved.
- **Weather.** Opposite winds prefer opposite main runway in eligible fixtures. Calm/variable winds produce a deterministic result. Gusts and safety floor handling leave a comprehensible configuration. AWC empty, malformed, no-CORS and offline responses use fallback path. A simulated change updates weather/ATIS while the chosen runway remains until player action.
- **Traffic and consequences.** Same seed replays same calls and spawn order. More dense later windows without guaranteed congestion. Crew problems are not random in free shift. Trigger simulated loss of separation, runway incursion and collision fixtures. End-of-shift records all exact events and causal context after continued play. No point totals.
- **UI.** Regional map, inset and radio remain available during resize; the active transmit channel is visible next to composition. Map icon orientation matches actual heading. Color is complemented by labels. Fixture with 14 tracks leaves selected aircraft and pending calls readable. Keyboard-only pilot selection, frequency cycling, transcript confirmation, in-place inset expansion and contact controls are functional.
- **Performance.** Target 60 fps on a common desktop for the supported cap; retain responsive input and readable history when running 2×. Establish measured budgets after the first vertical slice. Sim tick stepping is testable without a browser. Long replay and resume use no external calls.
- **Release proof.** Capture deterministic runs for push/start, hold-short/crossing, line up/takeoff, touch-and-go, through traffic, both ILS directions, and an incident that does not stop the shift. Verify that every public link in the source register identifies the data claimed or records when it needs reviewing.

## 9. What must be confirmed during the first data build

- Pin the chosen FAA publication dates for every asset and resolve any geometry or runway-length discrepancy against the most directly applicable airport record. Retain raw data with a source ledger.
- Verify the exact C2 ramp edge used by training aircraft, gate split labels, pushback authority boundaries, local pattern specifics and any date-specific changes to the sourced service hours. Where local procedures are unpublished, record a simulator default and retain a corpus test.
- Populate the known airline route set with dated evidence for seasonal and regional operating carriers. Flight numbers, times and gate assignments remain fictional in the shift.
- Extract actual waypoint coordinates and verify procedures using plotted legs and published plate profiles. Keep a visible acceptance lead-in altitude and vector area for each guided ILS scenario. Use documented scenario assumptions until a suitable authoritative vector-altitude source is available.
- Test live voice against target browsers and a few accents using intentional consent and test transcripts. Ship fallback first and track whether optional recognition providers improve natural English coverage later.
- Playtest progression rate, tag density and incident recoverability. These can change within the decisions in section 1.
