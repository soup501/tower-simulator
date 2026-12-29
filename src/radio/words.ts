// Stage 1 of freeform-commands-plan.md: the typed text becomes a plain list of words and digits, so that nothing later
// depends on commas, capitals, joined or split words, sound-alikes or a single typing error.
// To teach the game another spelling, add it to a line of SPELLINGS.

// "word: other spellings". Abbreviations, sound-alikes and forms that mean exactly the same.
const SPELLINGS = `
runway: rwy rnwy rway rw runways
taxiway: twy txwy taxiways
heading: hdg
knots: kts kt knot
feet: ft foot
speed: spd airspeed
departure: dep dept departures
approach: app appr apch
tower: twr
ground: gnd grnd
direct: dct directly
localizer: loc localiser
navigation: nav
frequency: freq
traffic: tfc
turbulence: turb
maintain: maint
cleared: clrd clr
approved: apprvd aprvd approve aprove approves approving
expect: exp
requested: req
ils: isl
cancelled: canceled
miles: mile nm
minutes: minute min mins
wind: winds
engine: engines
degrees: degree deg
through: thru
until: til till
please: pls plz
thanks: thx ty
you: u
your: ur
you are: youre
i will: ill
it will: itll
you will: youll
it is: its
there is: theres
that is: thats
ok: okay okey
alright: allright
line up and wait: luaw
cleared for takeoff: cto cft
cleared to land: ctl
touch and go: tng
flight level: fl
start up: startup
taxi: taxy
climb: clime
base: bass
straight: strait
right: write rite wright
descend: desc
wait: weight
taxiing: taxying taxing
line: lign
hold: whole hole
one: won
three: tree
five: fife
four: fower
eight: ate
nine: niner
alpha: alfa
juliett: juliet
whiskey: whisky
the: teh hte
and: adn nad nd
via: vai iva vua voa vie
takeoff: tkoff tkof takof takoff
from: frm
for: fro ofr fpr
established: est estab
`;

// Words often typed in two, or phrases with a shorter form. Applied in this order.
const PHRASES: [string, string][] = [
  ["push back", "pushback"], ["take off", "takeoff"], ["take of", "takeoff"], ["run way", "runway"], ["taxi way", "taxiway"],
  ["down wind", "downwind"], ["cross wind", "crosswind"], ["up wind", "upwind"], ["air space", "airspace"],
  ["sky hawk", "skyhawk"], ["mc allen", "mcallen"], ["i l s", "ils"], ["o clock", "oclock"], ["stand by", "standby"],
  ["t and g", "touch and go"], ["touch go", "touch and go"], ["you guys", "you"], ["in to", "into"], ["can not", "cannot"],
];

const LETTERS = "alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu".split(" ");
const UNITS = "zero one two three four five six seven eight nine".split(" ");
const TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

// Words that refuse a command. They are known words, so a slip in one is never read as something harmless.
export const NEGATIONS = new Set("not no dont never negative unable denied deny cannot cant wont nor neither isnt arent didnt doesnt shouldnt disapproved refused nope".split(" "));
export const CONDITIONS = new Set("after behind when whenever if until unless once before while pending provided later soon shortly minutes seconds".split(" "));
export const ADVICE = new Set("expect expected expecting anticipate plan planning standby request requesting requested maybe probably".split(" "));

// Ordinary words that look like a command word with one slip ("about" and "abort"). They are left as they are.
const ORDINARY = new Set(`
able about above aboard across actual actually again against ago almost along already alter always any anyone anything appear
applied apply appears approached approaches are area around arrived back bad band be been being below best better between bold
both break bring brought but by call called came can care case catch change changed check checked choose class clean cleaner
close closed closer coast cold come comes coming complete copy correct correction could course cost cover crop crops cross
crowd cut date day days did direction disregard do does doing done down each early either else end ended enough even ever
every except exact exactly expert extent extra fact fall false far fast faster feel fell felt few field fight file fill find
fine first fold food fool for forget form fort forward found free from front full gave get gets getting give given gives
glad gone good got great grand grant guess had half halt hand happy hard has hate have having hear heard heavy held hello help
her here high higher him his holy home hope hour house how hurry idea in inform inside instead into is it its just keep kept
kind knew know known lack lake land lane large last late lately later law lead learn least leave led lend less let light like
likely list listen little live load long longer look looking lost lot low lower made main make makes many march mark matter may me
mean meet might mind mine miss missed mistake moment more most move moved much must my name near nearly need needs new next
nice night none noon normal note nothing notice notify now number obtain of off often old on only onto open opinion or order
other our out outer over own pace pack paid part pass passed past path people perhaps person place plain plane plate play
point poor position possible post power present press previous private probable proceed process promise prompt proper prove
pull pulled put quick quiet quite race rain raise ran rate rather reach read ready real really reason receive record
regard release released remain remember remind report resort respond rest result return ride road role roll rolled room
rough round rule run rush safe said sale same save saw say says school second see seem seems seen sell send sense sent
serious set several shall share shift ship shirt shop shore should show shown shut side sign simple since sir sit site
size sky sleep slot small smart smell snow so soft sold some someone something sort sound spare speak special spend spent
spot stage stand star stare stars state stay step steps stick still stood store story street strong stuck such sure swift
take taken takes taking talk tell test than thank that their them then there these they thing think thinking this
those though thought threw through throw time times tire today together told tomorrow tonight too took top total touch tough
toward town track trade trail train trial tried trip truck true trust try turned twice type under understand understood up
upon us use used using usual very visual wake walk wall want wanted wants war warm was wash watch water way we wear week well went were
west wet what where whether which who why wide will window wing wish with within wonder word words work world would wrong
yard year yes yesterday yet you young yours
approval approvals face facing nose tail
animal animals bird birds car cars cart coyote debris deer dog dogs object objects tug vehicle vehicles wildlife worker workers
`.trim().split(/\s+/));

const SPOKEN = new Set([...UNITS, ...TEENS, ...TENS]);
const SAME = new Map<string, string[]>();
for (const line of SPELLINGS.trim().split("\n")) {
  const [word, others] = line.split(": ");
  for (const o of others.split(" ")) SAME.set(o, word.split(" "));
}

// The usual spelling of a word: "you" for "u", "you are" for "youre".
export const spelled = (word: string): string[] => SAME.get(word) ?? [word];

// The words this file works with. freeform.ts adds the words of the commands, and passes them all to tidy().
export const BASIC_WORDS: string[] = [
  ...SAME.keys(), ...[...SAME.values()].flat(), ...PHRASES.flatMap(([a, b]) => `${a} ${b}`.split(" ")).filter((x) => x.length > 1),
  ...LETTERS, ...UNITS, ...TEENS, ...TENS, "thousand", "hundred", "point", "decimal", ...NEGATIONS, ...CONDITIONS, ...ADVICE,
];

// A word of a command as it looks after tidying: "delta" is "d", "one" is "1".
export function tidyWord(word: string): string {
  const letter = LETTERS.includes(word) ? word[0] : null;
  const unit = UNITS.indexOf(word);
  return letter ?? (unit >= 0 ? String(unit) : word);
}

// How many slips (a letter missing, added, wrong, or two swapped) turn `a` into `b`. Stops counting above `max`.
export function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length];
}

// "lands" and "departed" are other forms of a word, not slips for it.
const otherForm = (typed: string, word: string): boolean => typed.startsWith(word) && /^(?:s|es|d|ed|ing|er|ers|r)$/.test(typed.slice(word.length));

const sameLetters = (a: string, b: string): boolean => [...a].sort().join("") === [...b].sort().join("");

// These say the opposite and look alike. "wastbound" is one slip from both, so it is not guessed.
const OPPOSITE: Record<string, string> = { eastbound: "westbound", westbound: "eastbound", increase: "decrease", decrease: "increase" };

// The one known word this was meant to be, or null when there is none or more than one.
function corrected(typed: string, known: ReadonlySet<string>, max: number): string | null {
  if (typed.length < 3 || !/^[a-z]+$/.test(typed)) return null;
  let best: string[] = [];
  for (const word of known) {
    if (word.length < 2 || otherForm(typed, word)) continue;
    if (word[0] !== typed[0] && !(word[0] === typed[1] && word[1] === typed[0])) continue;
    const n = slips(typed, word, max);
    if (n > max || (n > 1 && word.length < 8)) continue;
    // So short a word may only miss a letter ("lan", "hol"), and is never guessed to be a number: "ine" may be one or nine.
    if (typed.length === 3 && (word.length !== 4 || SPOKEN.has(word))) continue;
    if (n < max) best = [];
    max = n;
    best.push(word);
  }
  // Two spellings of one word are one answer.
  const several = () => new Set(best.map((word) => SAME.get(word)?.join(" ") ?? word)).size > 1;
  // "strat" is "start" with two letters swapped, rather than "strait" with one missing. "cleard" keeps its last letter.
  if (several() && best.some((word) => sameLetters(word, typed))) best = best.filter((word) => sameLetters(word, typed));
  if (several()) best = best.filter((word) => word[word.length - 1] === typed[typed.length - 1]);
  if (!best.length || several()) return null;
  const opposite = OPPOSITE[best[0]];
  return opposite && slips(typed, opposite, max) <= max ? null : best[0];
}

// "clearedfor" and "runway14via" are several known words written as one. Null when they are not.
function pulledApart(typed: string, known: ReadonlySet<string>): string[] | null {
  const pieces = typed.match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [];
  if (pieces.length > 1 && pieces.join("") === typed) {
    // Real names stay whole: c2, n123ab, e175. So does the end of a callsign, 81rt, but not 180kt or 3000ft.
    if (/^\d+[a-z]{2}$/.test(typed) && !/(?:kt|ft|nm)$/.test(typed)) return null;
    return pieces.every((p) => /^\d/.test(p) || (p.length > 1 && known.has(p))) ? pieces : null;
  }
  if (typed.length < 6 || !/^[a-z]+$/.test(typed)) return null;
  const best: (string[] | null)[] = [[]];
  for (let end = 1; end <= typed.length; end++) {
    best[end] = null;
    for (let start = 0; start <= end - 2; start++) {
      const word = typed.slice(start, end);
      const front = best[start];
      if (front && known.has(word) && (!best[end] || front.length + 1 < best[end]!.length)) best[end] = [...front, word];
    }
  }
  const words = best[typed.length];
  return words && words.some((x) => x.length > 3) ? words : null;
}

// Spoken numbers as digits. Digits said one by one stay apart ("1 4"), because only the command knows how many belong together.
function numbers(words: string[]): string[] {
  const out: string[] = [];
  let run = 0;            // how many entries at the end of `out` are digits still being said
  let sum = false;        // the last entry ends in "thousand" or "hundred", so a smaller number adds to it
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let n: string | null = null;
    if (/^\d+$/.test(w)) n = w;
    else if (UNITS.includes(w)) n = String(UNITS.indexOf(w));
    else if (TEENS.includes(w)) n = String(10 + TEENS.indexOf(w));
    else if (TENS.includes(w)) {
      const unit = UNITS.indexOf(words[i + 1]);
      n = String(20 + 10 * TENS.indexOf(w) + Math.max(unit, 0));
      if (unit > 0) i++;
    }
    if (n !== null) {
      const next = words[i + 1];
      const round = sum && out[out.length - 1].endsWith("00") && n.length <= 2 && next !== "hundred" && next !== "thousand" && Number(out[out.length - 1]) < 1000;
      if (round) out.push(String(Number(out.pop()) + Number(n)));  // "two hundred ten"
      else { out.push(n); run++; }
      if (round) sum = false;
      continue;
    }
    if ((w === "thousand" || w === "hundred") && run) {
      const said = Number(out.splice(out.length - run).join("")) * (w === "thousand" ? 1000 : 100);
      const more = sum && w === "hundred" && Number(out[out.length - 1]) >= 1000;
      out.push(String(said + (more ? Number(out.pop()) : 0)));     // "two thousand five hundred"
      run = 0;
      sum = true;
      continue;
    }
    out.push(w === "decimal" ? "point" : w);
    run = 0;
    sum = false;
  }
  // "118 point 5" and "1 1 8 point 5"
  for (let i = 1; i < out.length - 1; i++) {
    if (out[i] !== "point" || !/^\d+$/.test(out[i - 1]) || !/^\d+$/.test(out[i + 1])) continue;
    let from = i - 1;
    while (from > 0 && /^\d$/.test(out[from - 1]) && out.slice(from - 1, i).join("").length <= 3) from--;
    let to = i + 2;
    while (to < out.length && /^\d$/.test(out[to]) && out.slice(i + 1, to + 1).join("").length <= 3) to++;
    out.splice(from, to - from, `${out.slice(from, i).join("")}.${out.slice(i + 1, to).join("")}`);
  }
  return out;
}

const NUMBER = `(?:\\d+|${[...UNITS, ...TEENS, ...TENS].join("|")}|thousand|hundred|miles|oclock)`;
const AFTER_FOR = "(?:the|a|an|immediate|takeoff|landing|push|pushback|ils|approach|touch|option|low|stop|straight|transition|departure)";
// Sound-alikes that only the neighbouring words can decide.
const NEIGHBOURS: [RegExp, string][] = [
  [new RegExp(`(?<= (?:cleared|clear|taxi|switch|proceed|back|over|go|up|down) )(?:two|too|2|ot|tp|ro|yo)(?= (?!${NUMBER} ))`, "g"), "to"],
  [new RegExp(`(?<= (?:cleared|clear|approved) )(?:four|fore|4)(?= ${AFTER_FOR} )`, "g"), "for"],
  [new RegExp(`(?<= runway (?:one|1) )for(?= (?!${AFTER_FOR} ))`, "g"), "four"],
  [/(?<= \d+ )nots(?= )/g, "knots"],
  [/ rt(?= (?:turn )?(?:to )?(?:heading )?\d)/g, " right"],
  [/ lt(?= (?:turn )?(?:to )?(?:heading )?\d)/g, " left"],
  [/ tr(?= (?:to )?(?:heading )?\d)/g, " turn right"],
  [/ tl(?= (?:to )?(?:heading )?\d)/g, " turn left"],
  [/ x(?= (?:runway )?(?:18|36|eighteen|1 8|3 6|one eight|three six) )/g, " cross"],
  [/(?<= (?:push|pushback|start|up|climb|descend|touch|stop) )n(?= )/g, "and"],
  [/ clear(?= (?:to|for|takeoff|land|landing|ils|direct|touch|option|low|approach|push|pushback|cross|taxi|straight|immediate|through|into) )/g, " cleared"],
];

export function tidy(raw: string, known: ReadonlySet<string>): string[] {
  const typed = raw.normalize("NFKC").toLowerCase()
    .replace(/[’‘'`´]/g, "")                             // you're, don't
    .replace(/\bt\/o\b/g, "takeoff").replace(/\bp\/b\b/g, "pushback")
    .replace(/#(?=\d)/g, " number ")
    .replace(/(?<!\d)(\d{1,2}),(\d{3})(?!\d)/g, "$1$2")  // 2,000
    .replace(/[&+]/g, " and ")
    .replace(/@/g, " at ")
    .replace(/\.(?!\d)|(?<!\d)\./g, " ")                 // a point stays only inside a number: 118.5
    // Anything not listed here stays in its word, which is then unknown: a sign or another alphabet is never skipped.
    .split(/[\s,;:!?"“”()[\]{}/\\_*~|…–—-]+/)
    .filter(Boolean);

  let words = typed.flatMap((w) => {
    const thousands = /^(\d{1,2})k$/.exec(w);
    if (thousands) return [`${thousands[1]}000`];
    if (known.has(w) || ORDINARY.has(w)) return spelled(w);
    // Two slips are tried only after pulling the word apart, so that "approvedno" keeps its "no".
    const fixed = corrected(w, known, 1);
    if (fixed) return spelled(fixed);
    const pieces = pulledApart(w, known);
    if (pieces) return pieces.flatMap(spelled);
    const far = w.length >= 6 ? corrected(w, known, 2) : null;
    return far ? spelled(far) : [w];
  });

  let text = ` ${words.join(" ")} `;
  for (const [said, short] of PHRASES) text = text.replace(new RegExp(` ${said}(?= )`, "g"), ` ${short}`);
  for (const [re, word] of NEIGHBOURS) text = text.replace(re, word);
  words = numbers(text.trim().split(" ")).map(tidyWord);

  // "charlie 2" is taxiway C2. "a 3 mile final" is not a taxiway.
  return words.reduce<string[]>((out, w, i) => {
    const letter = out[out.length - 1];
    if (/^\d$/.test(w) && /^[a-z]$/.test(letter ?? "") && !/^(?:miles|oclock|minutes|knots|degrees)$/.test(words[i + 1] ?? "")) out[out.length - 1] = letter + w;
    else out.push(w);
    return out;
  }, []);
}
