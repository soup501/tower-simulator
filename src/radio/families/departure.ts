// Departure phrases (catalog §7.1): continue holding, taxi off, fly runway heading, closed traffic,
// contact departure, and the runway clearance clause. Each family only recognizes a phrase and
// returns its standard form. Nothing is granted here.
// Lines for T-LUAW, T-TAKEOFF and T-CANCEL as whole clearances are handled elsewhere and are not repeated.
import { type Family, cap } from "./shared";
import { taxiwayName } from "../taxiways";

// KMFE runways: 14/32 and the 18/36 pavement that crossings name.
const RUNWAY = "(14|18|32|36)";

// Taxiway names in the body are spoken words or digits, such as "alpha", "charlie two", "alpha 3".
const twy = (text: string): string | null => taxiwayName(text);

export const FAMILIES: Family[] = [
  // T-CONTHOLD: continue holding (also: hold in position; keep holding)
  [/^(continue holding|keep holding|hold in position)$/, () => "Continue holding"],

  // T-TAXIOFF: taxi off the runway[ via {twy}] (also: exit the runway)
  [
    /^(?:taxi off the runway(?: via ([a-z0-9 ]+))?|exit the runway)$/,
    (m) => {
      if (m[1] === undefined) return "Taxi off the runway";
      const name = twy(m[1]);
      return name ? `Taxi off the runway via ${name}` : null;
    },
  ],

  // T-DEPHDG: fly runway heading (heading to a number is LATER and not matched here)
  [/^fly runway heading$/, () => "Fly runway heading"],

  // T-CLOSED: left/right closed traffic approved[, report {position}] (also: make left/right closed traffic; remain in the pattern)
  [
    /^(?:(left|right) closed traffic approved(?:, report ((?:(?:left|right|midfield) )?(?:downwind|base|crosswind|final|upwind)))?|make (left|right) closed traffic)$/,
    (m) => {
      const dir = m[1] ?? m[3];
      const report = m[2];
      return `${cap(dir)} closed traffic approved${report ? `, report ${report}` : ""}`;
    },
  ],
  [/^remain in the pattern$/, () => "Remain in the pattern"],

  // C-CONTACT: contact departure[, 126.55]
  [/^contact departure(?:,? (126\.55))?$/, (m) => (m[1] ? `Contact departure ${m[1]}` : "Contact departure")],

  // T-TAKEOFF composite clause: "runway NN, cleared for takeoff" (the clause form used with other clauses).
  // "+ wind" is removed before matching, so wind clauses are covered by the same form.
  [
    new RegExp(`^runway ${RUNWAY}, cleared for takeoff$`),
    (m) => `Cleared for takeoff runway ${m[1]}`,
  ],
  // "+ prompt": runway NN, cleared for immediate takeoff ("no delay" is removed before matching)
  [
    new RegExp(`^runway ${RUNWAY}, cleared for immediate takeoff$`),
    (m) => `Cleared for immediate takeoff runway ${m[1]}`,
  ],
  // "+ intersection": runway NN at {twy}, cleared for takeoff (engine refuses unless the aircraft is at {twy})
  [
    new RegExp(`^runway ${RUNWAY} at ([a-z0-9 ]+), cleared for takeoff$`),
    (m) => {
      const name = twy(m[2]);
      return name ? `Cleared for takeoff runway ${m[1]} at ${name}` : null;
    },
  ],
];
