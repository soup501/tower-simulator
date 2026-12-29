// Free-text remarks and short forms that the catalog lists but no other family covers.
// Recognition only: each family returns a readable phrase and never changes simulation state.
import { Family, cap } from "./shared";
import { taxiwayName } from "../taxiways";

export const FAMILIES: Family[] = [
  // Pattern: pilot will call the base leg (catalog T-EXTEND, remark form).
  [/^(?:i'll|i will) call your base$/, () => "I'll call your base"],
  // VFR departure direction (catalog T-DEPDIR).
  [/^(left|right) turn approved$/, (m) => cap(`${m[1]} turn approved`)],
  // C-UNABLE: refuses the open request, with the request named.
  [/^unable ([a-z0-9 ]+)$/, (m) => cap(`unable ${m[1]}`)],
  // G-PUSHDIR: push onto a place, alone or after pushback approval.
  [/^(?:pushback approved, )?push onto (the )?(ramp|parking|gate [a-z0-9]+)$/, (m) => `Push onto ${m[1] ?? ""}${m[2].replace(/gate (\w+)/, (_, x: string) => `gate ${x.toUpperCase()}`)}`],
  // G-TAXIPLACE: taxi to a gate or ramp with no route given (catalog "taxi to parking").
  [/^(?:taxi|proceed) to (the )?(parking|ramp|gate)$/, (m) => `Taxi to ${m[1] ?? ""}${m[2]}`.replace(/ +/g, " ")],
  // G-PROGRESSIVE: step-by-step taxi alternatives listed in the catalog.
  [/^next (left|right)$/, (m) => `Turn ${m[1]} at the next taxiway`],
  [/^straight ahead$/, () => "Continue straight ahead"],
  // G-INTERSECT: intersection departure approval.
  [/^intersection departure at ([a-z0-9 ]+) approved$/, (m) => (taxiwayName(m[1]) ? `Intersection departure at ${taxiwayName(m[1])} approved` : null)],
  // A-FIELD: a question the controller asks; recognized, nothing issued.
  [/^do you have (?:the )?(field|airport) in sight$/, (m) => `Do you have the ${m[1]} in sight?`],
  // Short form of the ILS expectation with the runway number spoken as digits.
  [/^expect (?:the )?ils (?:runway )?(14|18|32|36)$/, (m) => `Expect ILS runway ${m[1]} approach`],
];
