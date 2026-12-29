// Landing phrases (catalog section 7.3). Each family recognizes one standard form and returns it readable.
// Nothing here grants a clearance or changes the simulation. Wind, traffic and sequence details are stripped
// before matching, so the plain "runway NN, cleared to land" and plain "go around" are not covered here.
import { type Family, whole } from "./shared";
import { taxiwayName } from "../taxiways";

// Hold short places: a runway or a known taxiway. Anything else is refused.
const PLACE_OK = (p: string): boolean => /^runway (14|32)$/.test(p) || taxiwayName(p) !== null;

export const FAMILIES: Family[] = [
  // T-CONTINUE: keep coming. Not cleared to land.
  [/^runway (14|32), continue(, traffic holding in position)?$/, whole],
  [/^(continue approach|continue inbound|continue, expect landing clearance shortly)$/, whole],

  // T-LAND alternatives, and the + sequence, + traffic and + unseen rows.
  [/^cleared to land runway (14|32)$/, whole],
  [/^runway (14|32) clear to land$/, whole],
  [/^(you're|youre) cleared to land runway (14|32)$/, whole],
  [/^not in sight, runway (14|32), cleared to land$/, whole],
  [/^(number two|number 2), runway (14|32), cleared to land$/, whole],
  [/^runway (14|32), cleared to land, (number two|number 2) following [a-z0-9 ]+$/, whole],
  [/^runway (14|32), cleared to land, traffic will depart prior to your arrival$/, whole],

  // T-CHANGERWY: the new runway is named twice and must match.
  [/^change to runway (14|32), runway \1 cleared to land$/, whole],

  // T-LAHSO: recognized as a whole. Never reduced to a plain landing clearance.
  [/^runway (14|32), cleared to land, hold short of ([a-z0-9 ]+)$/, (m) => (PLACE_OK(m[2]) ? whole(m) : null)],

  // T-TGO and T-SGO.
  [/^runway (14|32), cleared touch[ -]?and[ -]?go$/, whole],
  [/^cleared for touch[ -]?and[ -]?go runway (14|32)$/, whole],
  [/^runway (14|32), cleared stop[ -]?and[ -]?go$/, whole],

  // T-LOWAPP and T-OPTION.
  [/^runway (14|32), cleared low approach$/, whole],
  [/^low approach approved$/, whole],
  [/^runway (14|32), cleared for the option$/, whole],
  [/^option approved$/, whole],

  // T-FULLSTOP.
  [/^make this a full stop$/, whole],
  [/^(unable option, )?full stop only$/, whole],

  // T-CANCELLAND, with an optional instruction.
  [/^(cancel landing clearance|landing clearance cancelled)(, (continue|go around))?$/, whole],

  // T-GOAROUND reasons, and the + instructions row.
  [/^going around$/, whole],
  [/^go around, (traffic on the runway|you appear to be aligned with the wrong runway)$/, whole],
  [/^go around, fly runway heading$/, whole],
  [/^go around, make left traffic$/, whole],
  [/^go around, climb and maintain \d+$/, whole],

  // T-VERIFYRWY.
  [/^verify you are aligned with runway (14|32)$/, whole],

  // T-GEAR.
  [/^(landing gear appears down|check gear down|gear appears up)$/, whole],
];
