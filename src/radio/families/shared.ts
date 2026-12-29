// Shared helpers for phrase families. A family recognizes one standard phrase in the normalized
// body text and returns its readable standard form. Recognized phrases never change aircraft state.
export type Family = [RegExp, (m: RegExpMatchArray) => string | null];

// Fix names that must be written in capitals, e.g. MISSI, FATOR.
export const FIX = "(fator|missi|lobic|gashs|oyicu|sanca)";
const FIX_WORDS = /fator|missi|lobic|gashs|oyicu|sanca/g;

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
// Returns the whole matched phrase, capitalized.
export const whole = (m: RegExpMatchArray): string => cap(m[0]);
// Like whole, but writes fix names in capitals.
export const shout = (m: RegExpMatchArray): string => cap(m[0]).replace(FIX_WORDS, (w) => w.toUpperCase());
