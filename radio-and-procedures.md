# KMFE ATC radio and procedures companion

**Implementation reference for the original browser top-down ground and tower simulation**  
**Scope:** airport movement, tower operations, VFR and IFR communication, and Valley Approach controls on the same game desk with their own frequency and authority.  
**Authority baseline checked:** FAA JO 7110.65BB (issued 2025-02-20; FAA order page identifies BB as active and current HTML indicates Change 3 effective 2026-07-09). Verify FAA order landing page before releases because revisions and effective dates change. These procedures are a design reference for the simulator.

## 1. Design principles and terminology

Treat phraseology as a typed command language over explicit flight state. A transmission is not just flavor text: it can grant, deny, amend, or terminate permission; assign a route, altitude, heading, frequency, or code; request a report; or convey advisory information. Acknowledgment is distinct from acceptance where required. Never infer runway permission from taxi permission, pattern permission from a landing clearance, or approach clearance from a vector.

Keep three layers separate:

1. **Airport state:** ramp, taxiway, hold-short point, runway, airborne, landed, clear of runway.
2. **Service/airspace state:** tower communication, radar identification and service, local airspace class/configuration, delegated approach responsibility, and facility hours.
3. **Pilot intent/state:** VFR/IFR, departure/arrival, requested option, requested flight following, assigned route/altitude/heading/code, readbacks, and equipment/emergency status.

ATC services depend on airspace designation and facility setup. KMFE uses the Class D and part-time Class E2 configuration in the airport research, with distinct frequencies for the combined desk. The command model can represent additional fixture profiles (`D`, `C`, `B`, `E_surface`, `uncontrolled`, `custom`) with separately configured lateral/vertical boundaries and tower hours. Class C material below supports neighboring-airspace context and generic fixture tests. For launch decisions and consequences use the [implementation specification](implementation-spec.md).

Sources: [FAA JO 7110.65BB order page and revisions](https://www.faa.gov/regulations_policies/orders_notices/index.cfm/go/document.current/documentNumber/7110.65), [current FAA 7110.65 HTML](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/index.html), [FAA AIM](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/). The order applies to controllers; AIM explains pilot/controller operations. Local LOAs and directives can alter delegated boundaries and procedures.

## 2. Radio model: command, response, and readback

### 2.1 Call construction

Normalize input into a structured message while preserving the displayed radio line. Suggested record:

```json
{"speaker":"pilot|ground|tower|valley_approach","callsign":"N123AB","frequency":"ground|tower|approach","intent":"taxi_request","fields":{"position":"ramp","destination":"runway 18","route":"A"},"valid":true,"reason":null,"acknowledged":false,"timestamp":0}
```

Parse callsigns, runway numbers and sides, taxiway labels, headings, altitudes, squawk codes, frequencies, fixes, traffic-pattern legs, and request verbs as slots. Resolve a callsign alias only after valid initial contact. For unique US civil registrations, permit the prefix and last three characters after establishing contact. Pilots wait for controller-initiated abbreviation. Keep airline, military, foreign and similar-sounding IDs in full (7110.65 2-4-9, AIM 4-2). Use aviation digit rendering for speech; UI can display ordinary numerals. Add phonetics on request and for ambiguity (7110.65 2-4-3).

Canonical acknowledgments: `ROGER` means received; it does not itself approve an action. `WILCO` means will comply. `AFFIRMATIVE/NEGATIVE` answer yes/no questions. `STANDBY` is not approval or denial. `UNABLE` is refusal, ideally with reason and alternative. Enforce these distinctions in state (7110.65 2-1-18; AIM 4-2-3/4-2-4).

### 2.2 Readback obligations and game validation

Require callsign plus safety-critical portions in a readback. In this sim, require explicit full readback of:

- runway assignment in taxi, departure, landing and crossing messages;
- each hold-short instruction and runway crossing clearance;
- takeoff/landing clearance and line-up-and-wait instruction;
- assigned heading, altitude, speed, route/approach, and squawk code;
- frequency change when the pilot is expected to switch.

FAA controller rules require acknowledgment, correction of items read back, hold-short readback and aircraft identification. FAA pilot guidance recommends reading back the numbers and including the assigned runway when initially reading back taxi, departure or landing. The full list above is the game's consistent pilot behavior (7110.65 2-4-3 and AIM 4-2-3). Allow a correct readback to paraphrase connective words while retaining protected values. Mark incorrect/incomplete readback and request correction or repeat the critical clause: `READ BACK HOLD SHORT INSTRUCTIONS`. Do not accept a guessed runway number. Pilot may query `SAY AGAIN`, `VERIFY`, `CONFIRM`, `UNABLE`, or request progressive taxi/clarification.

Store route, hold-short, crossing and handoff as individually addressable clauses. For example, authorize taxi up to the Runway One Eight hold line. In a later transmission, explicitly authorize crossing at the named graph position and specify when to contact Tower 118.5. Keep the crossing and frequency change independently testable. Accept a partial readback only for clauses actually acknowledged; aircraft may not perform any clause requiring readback until that clause is correctly acknowledged. Controller may authorize a subset by repeating only that subset; unacknowledged clauses remain pending. Never silently discard a runway hold short because another clause was read back.

Phraseology variation: FAA-standard is canonical output. A configurable relaxed “sim chat” layer can map `ready`, `request taxi`, `can I go`, `short final`, `going around`, `request touch and go`, etc. to typed intents. Ambiguous commands get clarification, not an unsafe guess. Chat logs should show accepted meaning and exact operational clearance.

## 3. State machine and guards

### 3.1 Aircraft states

```text
PARKED -> START_REQUESTED/START_APPROVED -> TAXI_REQUESTED -> TAXIING
TAXIING -> HOLD_SHORT (one or more protected boundaries) -> LINE_UP_AND_WAIT
LINE_UP_AND_WAIT -> TAKEOFF_CLEARED -> DEPARTING -> AIRBORNE
AIRBORNE -> APPROACH/BASE/FINAL -> LANDING_CLEARED -> LANDING_ROLL
LANDING_ROLL -> TOUCH_AND_GO_DEPARTING -> AIRBORNE
LANDING_ROLL -> STOP_AND_GO_STOPPED -> TAKEOFF_CLEARED (or separate stop-and-go authorization)
LANDING_ROLL -> EXITING -> CLEAR_OF_RUNWAY -> TAXIING/PARKED
AIRBORNE -> GO_AROUND -> MISSED_APPROACH/RESEQUENCING
```

Separate `clearance` from `position`. Aircraft can physically be at a hold line without permission to cross it. A takeoff clearance can be issued to an aircraft at the assigned holding point and permits entry and departure on that runway. The aircraft starts the takeoff roll only after aligning. LUAW is optional and grants positioning only. A clearance can be allocated while a runway is still busy if applicable separation will exist at the required moment. Evaluate the simulated rule at the relevant event. Landing clearance is valid only for its named runway. Runway is occupied from line-up-and-wait (or configured runway occupancy start) until clear-of-runway. Arriving aircraft remains an arrival until touchdown; touch-and-go/low approach becomes departing after touchdown/threshold (7110.65 3-8-2).

### 3.2 Controller/sector handoff states

Use `controller_owner = ground | tower | valley_approach | none`. Handoff is not complete merely because controller says `contact`; complete on acknowledgment/frequency change and contact, according to chosen simplification. Handoff clears only explicitly delegated responsibility. VFR flight following can terminate with a change to tower/CTAF; arrival transfer carries runway/sequence/traffic context. Ground and tower exchange runway, taxi and aircraft status. Never let two controllers issue conflicting movement clearances.

### 3.3 Safety/permission guards

Before ground instruction: check movement-area graph, runway closure, occupancy, hold-short boundary, crossing route, and aircraft type/size. Before landing/takeoff: runway assignment, occupancy/conflict, sequence, wake minima, wind configuration and relevant traffic. Before heading/altitude: valid airspace and terrain floor in configured sim. Approach clearance can be issued once established on an eligible published segment or with an assigned protective altitude until established. For vectors, track position relative to the fix, final-intercept vector and clearance by the approach gate. Apply the simulated facility limits and the chosen launch incident policy. Syntax, access and capability constrain commands, and advisory safety checks inform actual event evaluation (7110.65 5-9-4).

## 4. Ground and tower procedures

### 4.1 Push/start and ramp transition

Pushback and engine start are airport/local operations, not universal tower clearances. AIM 4-3-3 recommends departing pilots contact tower/ground/clearance delivery before starting engines for engine-start, taxi or clearance information. 7110.65 explicitly uses `START ENGINES, ADVISE WHEN READY TO TAXI` in the gate-hold departure-delay procedure (3-9-2), not as a universal routine-start rule. Model local push/start policy as configurable. If included, require push/start request from parking, check ramp conflict, approve/deny/standby, and do not authorize entry to movement area until taxi clearance.

```text
Pilot: McAllen Ground, Cessna One Two Three Alpha Bravo, west ramp, VFR northbound, request start and taxi, information Bravo.
Ground: Cessna One Two Three Alpha Bravo, start approved, advise ready to taxi.
Pilot: Start approved, will advise ready, Cessna One Two Three Alpha Bravo.
Pilot: McAllen Ground, Cessna One Two Three Alpha Bravo, ready to taxi.
Ground: Cessna One Two Three Alpha Bravo, hold position, expect Runway One Four.
Pilot: Holding position, expect Runway One Four, Cessna One Two Three Alpha Bravo.
```

Do not make “pushback approved” imply start approval or taxi authorization. Ramp movement can be abstracted if tractor/vehicle geometry is absent.

### 4.2 Taxi and runway crossing

Ground instructions need a specific taxi route. “Taxi to [runway]” does not authorize crossing a runway. Explicitly name every runway crossing. If holding short, route terminates at hold point and instruction uses `HOLD SHORT OF RUNWAY ...`; crossing clearance names runway and crossing point/route. A landing aircraft is not a conditional instruction dependency: FAA disallows conditional “behind landing traffic” runway-movement phraseology. `FOLLOW [traffic]` on movement area is allowed only when unambiguous and lead is moving under ATC instruction (7110.65 3-7-1/3-7-2).

Progressive taxi: accept request, issue short route chunks with visible position, next taxiway and hold-short point. An aircraft at hold short may need revised route after crossing authorization. Surface graph distinguishes runway occupancy from crossing.

### 4.3 Line up, takeoff, departure

`LINE UP AND WAIT` authorizes entering and lining up on a runway, not takeoff. Explicit takeoff clearance is required. Never permit takeoff after line-up-and-wait without separate clearance. Include runway in readback. If no immediate departure, use hold short rather than LUAW where possible. Departure frequency change is separate; tower can instruct VFR pilot to contact Valley Approach after departure if radar service is requested/available.

```text
Ground: Cessna One Two Three Alpha Bravo, contact McAllen Tower one one eight point five.
Tower: Cessna One Two Three Alpha Bravo, Runway One Four, line up and wait.
Pilot: Runway One Four, line up and wait, Cessna One Two Three Alpha Bravo.
Tower: Cessna One Two Three Alpha Bravo, fly runway heading, Runway One Four, cleared for takeoff.
Pilot: Runway heading, Runway One Four cleared for takeoff, Cessna One Two Three Alpha Bravo.
Tower: Cessna One Two Three Alpha Bravo, contact Valley Departure one two six point five five.
```

Partial compound response test: if pilot reads back `Runway One Four, cleared for takeoff` but omits the assigned heading, reissue or solicit missing operational clause; aircraft must still respect clearance already transmitted but game can hold progression pending complete acknowledgment. If a deliberately malformed test readback substitutes another runway, keep roll pending and request correction.

### 4.4 Pattern entry, sequencing and landings

Tower can instruct VFR aircraft to enter a pattern leg and report a leg/traffic. Pattern entry does not authorize landing. Use standard left/right pattern from configured airport/runway data; do not invent right traffic. Sequence by runway and aircraft performance. Calls: `enter left downwind Runway One Four`, `report midfield left downwind`, `extend downwind`, `make left three-sixty`, `number two, follow [traffic]`, `traffic [description/location]`, `cleared to land runway ...`, `go around`.

`CONTINUE` is not landing clearance. `CLEARED TO LAND` is the landing permission in this model. `CLEARED FOR THE OPTION` permits the pilot option (full stop, stop-and-go, touch-and-go, low approach, missed approach) only where supported and approved. Keep it explicit and optional. A touch-and-go is arrival until touchdown then departure. After full stop, pilot exits on available taxiway and reports clear; tower should not assume runway clear until confirmed/observed. AIM 4-3-20 says pilots should exit beyond hold-position markings and must not exit onto another runway unless authorized.

```text
Pilot: McAllen Tower, Cessna One Two Three Alpha Bravo, five miles north, 2,500, full stop.
Tower: Cessna One Two Three Alpha Bravo, enter left downwind Runway One Four, report midfield.
Pilot: Left downwind Runway One Four, will report midfield, Cessna One Two Three Alpha Bravo.
Pilot: Cessna One Two Three Alpha Bravo, midfield left downwind Runway One Four.
Tower: Cessna One Two Three Alpha Bravo, number two, follow Cherokee on base, report traffic in sight.
Pilot: Number two, traffic in sight, Cessna One Two Three Alpha Bravo.
Tower: Cessna One Two Three Alpha Bravo, Runway One Four, cleared to land.
```

If traffic not in sight, do not invent visual-follow acceptance: provide spacing/vector/sequence alternative. Pilot can go around at any time; tower acknowledges and issues safe pattern/missed-approach instruction.

Touch-and-go test: a cleared touch-and-go holds runway occupancy through touchdown and roll; update aircraft role from arrival to departure at touchdown. Evaluate the following aircraft against the applicable runway separation at its threshold event. The launch sim may allow a poor clearance to produce an incident, subject to consistent pilot behavior. Do not model touchdown as runway immediately free.

### 4.5 Ground/tower frequency transitions

Initial call contains facility, full callsign, position, request and relevant information (ATIS letter, VFR/IFR, destination/direction). Read Ground 121.800, Tower/CTAF 118.500, Valley Approach/Departure 126.550 and ATIS 128.500 from the airport pack. Taxiing aircraft use ground; runway/airborne operations use tower/local. Tower may retain control if no separate ground position. Tower-to-approach transfer occurs after departure or for arrival sequence. After landing, frequency change to ground may be given after runway exit. Tower hours affect service: Class D is normally effective during tower hours (AIM 3-2-5); do not assume a closed tower continues Class D voice service.


### 4.6 IFR clearance and departure release

The pilot requests an IFR clearance to a destination while parked or otherwise safely on the surface. The controller reads a clearance limit, assigned route or filed route when applicable, initial altitude, additional expected altitude and time if applicable, departure frequency, and beacon code. Keep the route and clearance limit distinct. Treat a route amendment as a new version and require that the changed route and altitude are acknowledged. Store any expectation as information for the pilot. The authorization model separately records a valid departure release and a Tower takeoff clearance, so the same aircraft can have a complete IFR route with departure still held.

```text
UAL1234: McAllen Ground, United twelve thirty-four, gate three, IFR to Houston, information Bravo.
Ground: United twelve thirty-four, cleared to Houston Intercontinental Airport as filed. Maintain three thousand. Expect flight level two three zero one zero minutes after departure. Departure one two six point five five, squawk four three one two.
UAL1234: Cleared to Houston Intercontinental as filed, maintain three thousand, expect flight level two three zero ten minutes after departure, departure one two six point five five, squawk four three one two, United twelve thirty-four.
```

This is a scripted example with scenario altitudes. Implement the authorized route as an ordered path plus an optional departure procedure reference. Retain the source and amendment revision, and wait for acknowledgment of changed values. Mark a held departure as `heldForRelease` until fulfilled or canceled. An expected time or earliest departure time does not constitute a release or runway clearance. [FAA JO 7110.65 Chapter 4 IFR departure procedures](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_3.html)

## 5. VFR airspace and Valley Approach

### 5.1 Distinctions that matter

- **Class D:** establish two-way radio communication before entry and maintain inside. VFR aircraft do not receive separation services (AIM 3-2-5). A response with callsign, including `standby`, can establish communications; game should make authorization states explicit.
- **Class C (only if charted/configured):** two-way communication and operating transponder normally required; services keep ATC informed, not exclude. Includes sequencing all aircraft to primary airport, standard IFR service, and separation/traffic advisories/safety alerts between IFR and VFR (7110.65 7-8-1/2). Two-way communications must be established before entry; `cleared into Class C` is not the entry mechanism. Distinguish Class C boundary from associated outer area; do not infer outer-area entry needs same legal entry authorization (AIM 3-2-4).
- **Class B (if supported):** explicit clearance to enter required; do not use Class C logic (AIM 3-2-3).
- **E/G:** no tower-controlled surface permission unless separately configured. VFR cloud/visibility minima vary by class, altitude and day/night (14 CFR 91.155; AIM 3-1). VFR cruising altitudes above 3,000 feet AGL follow 91.159 by magnetic course unless ATC authorizes otherwise. Do not encode one fixed visibility floor as universal.
- **TRSA / basic radar services:** distinct from airspace class. Participation/service and separation differ; ordinary flight following is not “Class C-like.” See AIM 4-1-18 and Pilot/Controller Glossary.

### 5.2 Flight following lifecycle

The combined game desk provides Valley Approach radar services on 126.550 with a separate radio identity and a documented simulated service area. Configure radar availability, simulated vector altitude floor, procedures and handoff points. A scenario can disable radar service to exercise the outage path while Tower still works. Flight following starts by request and acceptance.

VFR flight following is workload-permitting radar service, not a VFR flight plan and not a guarantee of separation in every airspace. Initial request may be made to ground/clearance delivery for departure; include callsign, aircraft type, position, destination, direction, altitude and request. Approach acknowledges, assigns discrete code, establishes radar identification and provides traffic advisories; pilot remains responsible for see-and-avoid. On termination, explicitly say `radar service terminated, squawk VFR, frequency change approved` or transfer to tower. FAA AIM 4-1-18 and FAA’s explainer describe basic radar service/flight following; 7110.65 5-1-9 covers termination.

```text
Pilot: Valley Approach, November Eight One Papa Quebec, Cherokee, ten miles west of McAllen, two thousand five hundred, eastbound, request flight following.
Approach: November Eight One Papa Quebec, squawk four six two one.
Pilot: Four six two one, November Eight One Papa Quebec.
Approach: November Eight One Papa Quebec, radar contact west of McAllen. Advise destination.
Pilot: Weslaco, November Eight One Papa Quebec.
```

`Maintain VFR` is not an altitude clearance. An assigned altitude/heading is a control instruction and must be read back. When VFR aircraft receives altitude contrary to 91.159 for traffic/separation, controller must later say `RESUME APPROPRIATE VFR ALTITUDES` when assignment no longer needed (7110.65 7-8-5 for Class C).

### 5.3 ILS vectoring and approach transition

Represent Valley ILS support as deterministic scripted procedure, not open-ended real radar control. Configure final course, IAF/fixes, approach gate, approach-clearance point, minimum vector altitude, intercept side/angle limit, final runway, missed-approach path and handoff. The player can issue headings, altitudes, position relative to the final fix, a vector to intercept the localizer and an approach clearance. Clearance can precede capture with an assigned altitude until established, or be issued on an eligible published segment (7110.65 5-9-2 through 5-9-4). If vector crosses final, tell pilot why (`EXPECT VECTORS ACROSS FINAL FOR SPACING`). Pilot report of established is a state event. `Cleared ILS Runway One Four approach` is not landing clearance; tower owns landing clearance after handoff. KMFE supports ILS on 14 and 32. The scripted heading and altitude example below requires a validated starting position and terrain-floor fixture. Treat it as a simulator radio example.

```text
Pilot: Valley Approach, November One Two Three Alpha Bravo, three thousand, request ILS Runway One Four.
Approach: November One Two Three Alpha Bravo, turn right heading one one zero, descend and maintain two thousand, vectors ILS Runway One Four.
Pilot: Right one one zero, two thousand, November One Two Three Alpha Bravo.
Approach: November One Two Three Alpha Bravo, five miles northwest of MISSI, maintain two thousand until established on the localizer, cleared ILS Runway One Four approach.
Pilot: Maintain two thousand until established, cleared ILS Runway One Four approach, November One Two Three Alpha Bravo.
Approach: November One Two Three Alpha Bravo, contact McAllen Tower one one eight point five.
Pilot: Tower one one eight point five, November One Two Three Alpha Bravo.
Tower: November One Two Three Alpha Bravo, Runway One Four, cleared to land.
```

Partial compound test: pilot reads back turn heading but not altitude; leave altitude command outstanding and reissue. Pilot says `cleared to land` during approach segment; reject as malformed because only Tower can issue landing clearance. Pilot intercepts localizer before approach clearance; do not automatically set `approach_cleared`; reply with vector/approach clearance as sequence permits.


### 5.4 Practice instrument approaches and the final approach gate

Treat VFR practice and IFR approaches separately in the flight-rules state. An IFR practice approach retains the IFR handling applicable to that aircraft until landing or cancellation. Direct a VFR pilot requesting instrument practice to maintain VFR. Use a verified facility configuration for the practice-service/separation difference. Where the profile provides no IFR separation for VFR practice, acknowledge the practice approach and advise the pilot of that service limitation. Preserve normal Tower coordination, conflicting traffic priorities, and a VFR pilot's separate requested and approved missed approach. A requested touch-and-go, option, full stop, or low approach is an independent runway intent. [FAA JO 7110.65 §§ 4-8-11 and 4-8-12](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_8.html)

The FAA approach gate is a constructed point on the final approach course, one nautical mile outside the final approach fix and at least five nautical miles from the landing threshold. The FAA radar table uses up to 20° track intercept angle when the interception point is less than two miles from the gate, and up to 30° when it is two miles or more from the gate, for the conventional single-aircraft fixed-wing case modeled here. Measure the wind-corrected intercept track. Keep projected intercept, eligible intercept distance, approach clearance and actual capture as separate values. Review the applicable exception handling before expanding the simulator to near-gate vectors or other specialized cases. [FAA Pilot/Controller Glossary](https://www.faa.gov/air_traffic/publications/atpubs/pcg_html/glossary-a.html), [FAA JO 7110.65 §§ 5-9-2 and 5-9-4](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_9.html)

## 6. Squawk, transponder and equipment

Use four octal digits (0–7 only); reject 8/9. State codes are configurable/discrete, so avoid fixed sequence except common/emergency codes. `1200` is common U.S. VFR code absent another assignment. `7700` emergency, `7600` radio failure, `7500` unlawful interference. Codes signal information, not complete state transitions. On `7600`, controller tries other frequencies/relay and follows communications-failure branch; on `7700`, acknowledge, ask nature/intentions if time, give priority, clear immediate route and coordinate runway/emergency vehicles; `7500` enters security-event handling in game scope. Never force a discrete code that conflicts with urgent declared priority.

Transponder states: standby/on/altitude-reporting/unserviceable, code, radar identification (`IDENT`), radar identified, and service active. `IDENT` flashes identifier; it is not a squawk code. On VFR handoff to tower, retain code while under radar service until ATC says `squawk VFR`/code change. Equipment-failure report asks desired assistance, not an automatic emergency; transponder failure permissions depend on profile. Sources: AIM 4-1-20, 6-4; 7110.65 5-2/5-3 and 2-1-7.

Emergency phrases: `MAYDAY` (distress) / `PAN-PAN` (urgency); callsign, nature, intentions, position/altitude, persons/fuel as relevant. `Minimum fuel` is advisory, not emergency; if fuel requires priority for safe landing, pilot declares an emergency and reports fuel remaining in minutes (7110.65 10-1-1). A sim should increase attention for `minimum fuel` but not automatically mark emergency. Safety alert is immediate and distinct from traffic advisory (7110.65 2-1-6/2-1-21).

## 7. Traffic, wake, and separation model

Represent `separation` as per-operation policy selected from aircraft category, runway geometry, operation (arrival/departure/touch-and-go), visibility, visual contact and local approval. Do not reduce all safety to one fixed distance. Tower local separation includes runway occupancy and sequencing; radar separation belongs to Valley if enabled/delegated. VFR see-and-avoid responsibility persists under radar advisories. Outside B/C/TRSA, VFR-VFR separation generally is not provided; issue traffic advisories when proximity warrants (7110.65 2-1-21). Class C has IFR/VFR separation but not a generic VFR/VFR guarantee (7-8-2). Class D provides no VFR separation (AIM 3-2-5).

Wake classes/categorization change by order version; use active order tables rather than a hardwired folk rule such as “always 3 minutes behind heavy.” Current order incorporates consolidated wake turbulence rules; aircraft category and operation determine interval. Use deterministic fixtures that specify category/time requirement directly and display a wake caution. 7110.65 3-9-6/3-9-7 and 3-8-4 cover same-runway/departure and pattern wake separation. Keep advisory `CAUTION WAKE TURBULENCE, [traffic description/position]` distinct from mandatory interval guard.

Traffic report format: relative clock position, distance, direction/type/altitude when available, movement. `TRAFFIC 10 O'CLOCK, 2 MILES, SOUTHBOUND, CESSNA, 2,000 FEET.` Pilot response `traffic in sight` or `negative contact`; do not imply a sighting. Visual separation acceptance is explicit and only offered when service/profile allows it; otherwise “follow”/spacing is a sequence instruction rather than transfer of separation responsibility.

## 8. Chat phrase catalog and semantics

| Intent | Accepted examples | State effect / response |
|---|---|---|
| start/push | “request start”, “request pushback”, “ready to taxi” | local policy; no movement-area access until taxi clearance |
| taxi | “request taxi”, “taxi to runway 18 via Alpha” | route permission; crossings remain individually guarded |
| crossing | “request cross runway 12 at Alpha 2” | explicit crossing approval and readback required |
| hold | “hold short runway 12” | stop at named boundary; readback required |
| line up | “line up and wait runway 18” | occupy runway, no takeoff permission |
| takeoff | “ready for departure”, “cleared for takeoff runway 18” | explicit departure permission; runway/sequence checks |
| pattern | “request left traffic”, “report midfield downwind” | pattern entry/report state only |
| land | “full stop”, “touch and go”, “option” | request and authorization distinct; landing clearance required |
| go-around | “going around”, “go around” | abort landing progression; resequence/missed approach |
| traffic | “traffic in sight”, “negative contact” | updates visual state only; no runway/landing permission |
| radar service | “request flight following”, “cancel flight following” | if Valley radar service is available and workload permits; assign/terminate |
| vectors | “turn left heading 270”, “maintain 2,000” | assigned heading/altitude; readback required |
| approach | “request ILS runway 14” | request only; Valley must issue approach clearance |
| emergency | “Mayday”, “Pan-Pan”, “radio failure”, “minimum fuel” | emergency/advisory workflow |
| correction | “say again”, “verify”, “unable”, “standby” | repeat/query/decline/wait; no implicit permission |

Use templates from structured slots, with aliases for conversational input. Avoid invented phraseology when standard wording exists. Casual UI can accept relaxed readbacks but must preserve runway, hold-short, heading, altitude, code and approach values.

## 9. Deterministic fixtures (acceptance design)

Fixture times and distances are chosen for reproducible state coverage. Fix traffic IDs and clock. Inject wrong or incomplete readbacks in unit tests only. Launch pilots deliver consistent readbacks in normal play.

1. **Ramp start:** `N123AB` parked; start approved; taxi route A to 18. Verify no movement on start approval; taxi state only after taxi clearance/readback.
2. **Crossing clause:** issue a taxi route ending at the approved 18/36 hold marking. Later issue a separate crossing clearance at the actual graph edge. Correct readback allows movement only after explicit crossing permission. Omit crossing readback: remain stopped. A test-injected wrong runway readback keeps the aircraft short pending correction.
3. **LUAW boundary:** aircraft at 18; LUAW issued/read back. Advance 30 seconds; no takeoff absent clearance. Then takeoff clearance sets departure state.
4. **No runway exit shortcut:** landing aircraft occupies runway; crossing route to another runway denied absent explicit permission; clear-of-runway only after exit past hold markings/position state.
5. **Pattern and landing:** VFR north entry, left downwind 18, midfield report, sequence #2. `continue` does not grant landing. Explicit cleared-to-land does. `negative contact` does not accept visual follow.
6. **Option/touch-and-go:** option disabled => `unable option`; enabled => pilot selects touch-and-go. Runway occupied touchdown through takeoff roll; aircraft becomes departing at touchdown. Evaluate the follower at the proper separation point, logging an actual event when applicable.
7. **No Class C assumption:** D profile requires two-way contact before entry and does not issue Class C separation. C profile requires configured two-way communication/transponder and provides modeled C service. Custom profile uses configured boundaries.
8. **Flight following unavailable:** scenario radar outage => unable/service unavailable; no code, vectors or approach clearance. Tower unaffected.
9. **Flight following handoff:** enabled; request gets discrete code, readback, radar contact only after simulated identification; traffic advisory; terminate with squawk VFR/frequency switch.
10. **ILS vector sequence:** issue intercept vector and protective altitude with the approach clearance, maintain altitude until establishment, capture final, then contact Tower. Exercise a second fixture where the pilot is already established when clearance is issued. Landing clearance comes from Tower. Missing altitude in compound readback leaves command unresolved. Wrong runway rejected.
11. **Wake policy:** fixed leader category/operation and interval. Test the measured following interval and a simulated breach with the launch consequence rules. Caution names leader. Different category uses different configured threshold.
12. **Emergency:** `Mayday, engine failure, 5 miles north, 2,000, landing Runway 18`; controller prioritizes/clears runway, asks intentions only if time, coordinates response. `minimum fuel` alone does not mark emergency.
13. **Squawk parser:** accept 4621; reject 4821. 7600/7700/7500 enter distinct paths. `IDENT` changes ident pulse only.
14. **Class D standby:** inbound calls before boundary; controller answers `N123AB standby`; communication established, but no landing/runway permission.
15. **Class B only:** B profile requires explicit entry clearance; two-way communication alone fails (negative regression test).
16. **Airspace close:** tower closes; stop tower movement services and update surface-airspace profile; no continued tower voice operations.

## 10. Primary references by implementation topic

### FAA JO 7110.65BB (controller procedures)

- [Order/current changes](https://www.faa.gov/regulations_policies/orders_notices/index.cfm/go/document.current/documentNumber/7110.65) — active document metadata and change PDFs. Current HTML: [7110.65](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/index.html).
- [2-1 General Control](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_1.html) — alerts, requests, advisories, equipment malfunction.
- [2-4 Radio Communications](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_4.html) — readback, callsign, phraseology.
- [3-1 General](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap3_section_1.html) — responsibilities/coordination.
- [3-7 Taxi and Ground Movement](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap3_section_7.html) — routes, runway crossing, hold-short, start advisory.
- [3-8 Spacing and Sequencing](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap3_section_8.html) — option and touch-and-go roles.
- [3-9 Departure Procedures](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap3_section_9.html) — runway/takeoff spacing, wake.
- [3-10 Arrival Procedures](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap3_section_10.html) — arrival/landing clearance.
- [5-9 Radar Arrivals](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_9.html) — vectors/final intercept and approach gate.
- [7-8 Class C Service](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/chap7_section_8.html) — conditional Class C behavior.
- 5-1-9 radar service termination, 5-2/5-3 beacon code/identification, 10-1 emergencies, 3-8-2 options, 3-9-6/7 wake separation: navigate through the [current 7110.65 chapter index](https://www.faa.gov/air_traffic/publications/atpubs/ATC_html/index.html).

### FAA AIM (pilot-facing context)

- [3-2 Airspace Classification](https://www.faa.gov/air_traffic/publications/aim_html/chap3_section_2.html) — B/C/D/E distinctions and operating requirements.
- [3-1 General](https://www.faa.gov/air_traffic/publications/aim_html/chap3_section_1.html) — VFR minima, regulatory context.
- [4-1 ATC Services](https://www.faa.gov/air_traffic/publications/aim_html/chap4_section_1.html) — radar services for VFR / flight following and terminal service.
- [4-2 Radio Communications](https://www.faa.gov/air_traffic/publications/aim_html/chap4_section_2.html) — communication technique, initial calls/readbacks.
- [4-3 Airport Operations](https://www.faa.gov/air_traffic/publications/aim_html/chap4_section_3.html) — startup, taxi, runway movement, pattern and runway exit.
- [6-4 Two-way Radio Communications Failure](https://www.faa.gov/air_traffic/publications/aim_html/chap6_section_4.html) — simulated failure handling.
- [FAA flight-following explainer](https://www.faa.gov/blog/clearedfortakeoff/weather-plan-you-never-write-down-understanding-flight-plans-flight) — distinguishes VFR flight following from VFR flight plan.

### Regulatory cross-checks

- [14 CFR 91.155](https://www.ecfr.gov/current/title-14/section-91.155) — basic VFR visibility/cloud clearance.
- [14 CFR 91.159](https://www.ecfr.gov/current/title-14/section-91.159) — VFR cruising altitudes.
- [14 CFR 91.215](https://www.ecfr.gov/current/title-14/section-91.215) — transponder requirements. Refresh before shipping because rules can change.

## 11. Implementation notes and limits

Attach each requirement to a versioned source key, e.g. `FAA.7110.65BB.3-7-2` or `FAA.AIM.4-3-18`, rather than scattering phrase text through code. Log source edition/date in scenario. Airport-specific facts (airspace class, hours, runway geometry, frequencies, official instrument procedures) must be separately researched and supplied. Keep game guards explicit: an arcade abstraction simplifies radar/separation and is not a live ATC trainer. This document uses short phrase examples and paraphrases FAA requirements.
