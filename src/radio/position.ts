export type Position = "ground" | "tower" | "approach";

const TOWER = /\b(?:cleared (?:for (?:immediate )?)?takeoff|takeoff clearance|abort takeoff|line up and wait|cleared to land|clear to land|landing clearance|go(?:ing)? around|missed approach|touch and go|stop and go|low approach|option|full stop|closed traffic|remain in the pattern|downwind|crosswind|base|short approach|(?:left|right) traffic|three sixty|360|two seventy|270|circle the airport|taxi off the runway|exit the runway|back taxi|continue approach|landing gear|check gear|gear appears|delta airspace|class (?:delta|d)|transition|final approach speed|aligned with runway)\b|^runway \d\d, continue|^(?:make straight in|straight in approved)|^(?:left|right) turn approved/;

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
