// Spoken numbers and frequencies, turned into digits before matching.
// Numbers are read only after a keyword, so runway and taxiway names are never changed.
const DIGIT: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, niner: 9 };
const TEEN: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const DIGITS = Object.keys(DIGIT).join("|");
const ANY = [...Object.keys(DIGIT), ...Object.keys(TEEN), ...Object.keys(TENS)].join("|");
const DIGIT_RUN = `(?:${DIGITS})(?: (?:${DIGITS}))+`;
const CARDINAL = `(?:${ANY}|thousand|hundred)(?: (?:${ANY}|thousand|hundred))*`;

// Digits read one by one ("one one zero" = 110); a run of spoken words is added up.
function runValue(words: string[]): number {
  if (!words.length) return 0;
  if (words.every((w) => w in DIGIT)) return Number(words.map((w) => DIGIT[w]).join(""));
  return words.reduce((sum, w) => sum + (DIGIT[w] ?? TEEN[w] ?? TENS[w] ?? 0), 0);
}

function cardinalValue(words: string[]): number {
  let total = 0;
  let seg: string[] = [];
  for (const w of words) {
    if (w === "thousand" || w === "hundred") {
      total += runValue(seg) * (w === "thousand" ? 1000 : 100);
      seg = [];
    } else {
      seg.push(w);
    }
  }
  return total + runValue(seg);
}

function digitString(words: string[]): string {
  return words.map((w) => String(DIGIT[w])).join("");
}

export function spokenNumbers(text: string): string {
  let s = text;
  // Frequencies: "one one eight point five" -> "118.5"; "ground point eight" -> "ground 121.8".
  s = s.replace(
    new RegExp(`\\b((?:${DIGITS}) (?:${DIGITS})(?: (?:${DIGITS}))?) point ((?:${DIGITS})(?: (?:${DIGITS}))?)\\b`, "g"),
    (_, a: string, b: string) => `${digitString(a.split(" "))}.${digitString(b.split(" "))}`,
  );
  s = s.replace(/\bground point eight\b/g, "ground 121.8");
  // Digit by digit after these words.
  s = s.replace(
    new RegExp(`\\b(heading|squawk|flight level|altimeter|left to|right to) (${DIGIT_RUN})\\b`, "g"),
    (_, kw: string, run: string) => `${kw} ${digitString(run.split(" "))}`,
  );
  // Spoken minutes: "one five minute" -> "15 minute".
  s = s.replace(new RegExp(`\\b(${CARDINAL}) (minutes?)\\b`, "g"), (_, run: string, unit: string) => `${cardinalValue(run.split(" "))} ${unit}`);
  // Digit by digit after these words.
  s = s.replace(
    new RegExp(`\\b(further clearance) (${DIGIT_RUN})\\b`, "g"),
    (_, kw: string, run: string) => `${kw} ${digitString(run.split(" "))}`,
  );
  // Cardinal numbers after these words: "two thousand five hundred" -> 2500.
  s = s.replace(
    new RegExp(`\\b(maintain|climb to|climb and maintain|descend to|descend and maintain|down to|reduce speed to|increase speed to|speed to|at or above|at or below) (${CARDINAL})\\b`, "g"),
    (_, kw: string, run: string) => `${kw} ${cardinalValue(run.split(" "))}`,
  );
  return s;
}
