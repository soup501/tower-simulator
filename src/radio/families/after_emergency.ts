// Phrases after landing (§7.4) and emergencies and alerts (§9). Each family recognizes one clause and
// returns its standard form. Recognition only: nothing here changes the simulation.
import { Family, whole } from "./shared";
import { taxiwayName } from "../taxiways";

const RUNWAYS = ["14", "18", "32", "36"];
const RW = "(14|18|32|36)";
// Taxiway as spoken: "alpha three", "alpha 3", "charlie two", "delta".
const TWY = "((?:alpha|alfa|charlie|delta|[acd])(?: ?(?:one|two|three|four|\\d))?)";
const DIR = "(left|right)";
const CLOCK = "(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
const DIST = "(one|two|three|four|five|six|seven|eight|nine|ten)";

export const FAMILIES: Family[] = [
  // T-EXIT: turn left/right at {twy}[, hold short of {rw/twy}]; exit at {twy}; turn left next taxiway.
  [
    new RegExp(`^turn ${DIR} at ${TWY}(?:, hold short of (.+))?$`),
    (m) => {
      const twy = taxiwayName(m[2]);
      if (!twy) return null;
      let hold = "";
      if (m[3] !== undefined) {
        const rw = m[3].match(/^runway (\d\d)$/);
        if (rw) {
          if (!RUNWAYS.includes(rw[1])) return null;
          hold = `, hold short of runway ${rw[1]}`;
        } else {
          const t = taxiwayName(m[3]);
          if (!t) return null;
          hold = `, hold short of ${t}`;
        }
      }
      return `Turn ${m[1]} at ${twy}${hold}`;
    },
  ],
  [
    new RegExp(`^exit at ${TWY}$`),
    (m) => {
      const twy = taxiwayName(m[1]);
      return twy ? `Exit at ${twy}` : null;
    },
  ],
  [/^turn (left|right) next taxiway$/, (m) => `Turn ${m[1]} next taxiway`],

  // T-EXITNOW: exit the runway without delay (expedite off the runway, no delay exiting).
  [
    /^(?:exit the runway without delay|expedite off the runway|no delay exiting)$/,
    () => "Exit the runway without delay",
  ],

  // C-CONTACT to ground after landing. Only the ground frequency 121.8 is accepted.
  [/^contact ground(?: (121\.8))?$/, (m) => (m[1] ? `Contact ground ${m[1]}` : "Contact ground")],
  [/^when clear$/, () => "When clear"],

  // T-BACKTAXI (LATER): taxi back on the runway.
  [new RegExp(`^back taxi runway ${RW}$`), (m) => `Back-taxi runway ${m[1]}`],
  [/^back taxi approved$/, () => "Back-taxi approved"],

  // E-ACK, E-NATURE, E-FUELSOB, E-ASSIST: pilot-facing emergency wording.
  [/^(?:roger your emergency|roger mayday|emergency acknowledged)$/, () => "Roger your emergency"],
  [/^say nature of emergency(?: and intentions)?$/, whole],
  [
    /^say (?:fuel remaining and souls on board|fuel and souls|number of people on board)$/,
    () => "Say fuel remaining and souls on board",
  ],
  [/^do you require assistance$/, () => "Do you require assistance?"],

  // E-7700: squawk 7700 (the alternate "squawk mayday on 7700" gives the same code).
  [/^squawk (?:mayday on )?7700$/, () => "Squawk 7700"],

  // E-TRAFFIC: traffic alert, {position}, advise you turn left/right[ heading {hdg}] and/or climb/descend immediately.
  [
    new RegExp(
      `^traffic alert,? ${CLOCK} o ?'?clock,? ${DIST} miles?,? advise you (?:turn ${DIR}(?: heading (\\d{3}))?|(climb|descend))(?: and/or (climb|descend))? immediately$`,
    ),
    (m) => {
      if (m[4] !== undefined && Number(m[4]) > 360) return null;
      const action = m[3] ? `turn ${m[3]}${m[4] ? ` heading ${m[4]}` : ""}` : m[5];
      const extra = m[6] ? ` and/or ${m[6]}` : "";
      const miles = m[2] === "one" ? "mile" : "miles";
      return `Traffic alert, ${m[1]} o'clock, ${m[2]} ${miles}, advise you ${action}${extra} immediately`;
    },
  ],

  // E-LOWALT: safety alert.
  [
    /^low altitude alert,? check your altitude immediately$/,
    () => "Low altitude alert, check your altitude immediately",
  ],

  // E-WINDSHEAR: "wind shear alert, ..." takes free alert text, but a negation is never read as an alert.
  [
    /^wind shear alert(?:,? ((?!.*\b(?:not|no|never)\b).+))?$/,
    (m) => (m[1] ? `Wind shear alert, ${m[1]}` : "Wind shear alert"),
  ],
  [/^low level wind shear advisories in effect$/, () => "Low level wind shear advisories in effect"],
];
