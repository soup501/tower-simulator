# Engine plan: catalog phrases still without simulation

> §1 and §2 are replaced by [one-desk-pattern-approach-plan.md](one-desk-pattern-approach-plan.md).

Status: draft for review. Nothing here is built. The parser already understands every accept-corpus line (209 of 209).
The items below change what the simulation does, so each needs a decision before code.

## 1. Approach phases (catalog section 8.5, A-* and T-* approach rows)
Today: approach control is not simulated, and every approach transmission is rejected.
Needed: an approach state for aircraft inbound to runway 14, with
- cleared ILS / localizer / visual approach, and expect-approach advisories;
- a missed approach, which becomes go-around;
- vectors and intercept headings, which change the aircraft's path;
- altitude and speed restrictions while inbound.
Decision: which of these are in the first version? Default: ILS runway 14 and missed approach only.

## 2. Pattern phases (section 7.2, T-*)
Today: no downwind, base, or crosswind legs; only the final and the go-around circuit exist.
Needed: entry legs, straight-in, extend downwind, base turn, sequencing (number two).
Decision: build the full pattern, or only straight-in and base? Default: straight-in and base.

## 3. Emergency and alert phases (section 9)
Today: no alert or emergency state.
Needed: a priority flag on an aircraft, nature and fuel requests, and a squawk 7700 state.
Decision: is this in scope at all for this game? Default: out of scope; parse only.

## 4. Named exits beyond A3 (T-EXIT)
Today: the landing roll always exits at A3.
Needed: named exit taxiways, and "hold short" at an exit.
Decision: which exits does the airport model need? Default: A3 only, as the catalog says.

## 5. Generic pilot requests (C-APPROVED, C-UNABLE, C-STANDBY)
Today: only pushback as requested is handled, and it's stateless.
Needed: a request store on each aircraft (type, time opened, status), so that "approved", "unable", and "standby" act on an open request.
Decision: what request types can the pilot open? Default: pushback, taxi, and takeoff requests only.

## Suggested order
1. Request store (5), since 1 and 2 depend on it.
2. ILS and missed approach (1).
3. Straight-in and base pattern (2).
4. Named exits (4) and emergencies (3) last, or out of scope.
