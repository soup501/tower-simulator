// Freely worded commands (freeform-commands-plan.md, section 12): the wordings in freeform-phrases.txt, the phrase
// catalog without its commas, shuffled parts, typing slips, and words that must stop a command from being issued.
import { describe, it, expect } from "vitest";
import phrases from "./freeform-phrases.txt?raw";
import catalog from "../../phraseology-catalog.md?raw";
import type { World } from "../sim/world";
import { interpret, goesOutAs } from "./interpret";
import { readFreeform } from "./freeform";
import { scene, STATES, type Scene } from "./freeform-worlds";

type Line = [state: string, said: string, want: string];
const lines = phrases.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(" | ") as Line);
const accepted = lines.filter(([, , want]) => want !== "~");
const refused = lines.filter(([, , want]) => want === "~");
// One line for every accepted command in every state it is used in.
const commands = [...new Map(accepted.map((l) => [`${l[0]} ${l[2]}`, l])).values()];

const aircraft = (w: World): string => JSON.stringify(w.aircraft);
const plain = (text: string): string => text.replace(/[,.]+(?=\s|$)/g, "").replace(/ \+ /g, " ").toLowerCase();
const read = (state: string, said: string): string | null => {
  const s = scene(state);
  const r = readFreeform(s.w, said, s.id);
  return r.ok ? r.say.join(" + ") : null;
};
// The world after the standard sentences, each said in full with its callsign and commas.
function standard(s: Scene, want: string): { ok: boolean; world: World } {
  let world = s.w;
  let ok = true;
  for (const sentence of want.split(" + ")) {
    const r = interpret(world, `${s.callsign}, ${sentence}`, s.id);
    ok &&= r.ok;
    world = r.world;
  }
  return { ok, world };
}

describe("the commands that started this", () => {
  // American 1234 is not in the traffic of the game, so the test gives the aircraft at the gate that name.
  const gate = scene("parked");
  const ac = { ...gate.w.aircraft[gate.id], id: "AAL1234", callsign: "AAL1234", spoken: "American twelve thirty-four" };
  const w: World = { ...gate.w, aircraft: { AAL1234: ac } };

  it("push approved is the same command as push and start approved", () => {
    const short = interpret(w, "american 1234, push approved, expect runway 14");
    const long = interpret(w, "american 1234, push and start approved, expect runway 14");
    expect(short.ok && long.ok).toBe(true);
    expect(short.world.aircraft.AAL1234.phase).toBe("pushing");
    expect(aircraft(short.world)).toBe(aircraft(long.world));
  });

  it.each([
    "american 1234 push approved expect runway 14",
    "american 1234 push and start approved expect runway 14",
    "american 1234 pushback approved expect runway 14",
    "American 1234 Push & Start approved. Expect Runway 14.",
    "american 1234 you can push and start, plan on one four",
    "american 1234 approved for push back expect runway 14",
    "american twelve thirty four push aproved exepct rwy 14",
    "aal1234 push 14",
    "push approved expect runway 14 american 1234",
  ])("%s", (said) => {
    const r = interpret(w, said);
    expect(r.world.aircraft.AAL1234.phase, r.message).toBe("pushing");
    expect(readFreeform(w, said)).toMatchObject({ ok: true, id: "AAL1234", say: ["pushback approved, expect runway 14"] });
  });

  it("the command from the screenshot works without its commas", () => {
    const s = scene("parked");
    const r = interpret(s.w, "american 1522 pushback approved expect runway 14", s.id);
    expect(aircraft(r.world)).toBe(aircraft(interpret(s.w, "american 1522, pushback approved, expect runway 14", s.id).world));
    expect(r.world.aircraft.AAL1522.phase).toBe("pushing");
  });
});

describe("the phrase file", () => {
  it("has wordings for every state", () => {
    expect(accepted.length).toBeGreaterThan(1000);
    expect(refused.length).toBeGreaterThan(250);
    expect(STATES.filter((state) => !accepted.some((l) => l[0] === state))).toEqual([]);
  });

  it("reads each wording as its command, with the same result as the standard sentence", () => {
    const wrong = accepted.filter(([state, said, want]) => {
      const s = scene(state);
      const got = interpret(s.w, said, s.id);
      const should = standard(s, want);
      return !got.ok || !should.ok || aircraft(got.world) !== aircraft(should.world) || read(state, said) !== want;
    });
    expect(wrong.map(([state, said, want]) => `${state} | ${said} | ${want}  got ${read(state, said)}`)).toEqual([]);
  });

  it("issues nothing for the wordings that must be refused, and says why", () => {
    const wrong = refused.filter(([state, said]) => {
      const s = scene(state);
      const got = interpret(s.w, said, s.id);
      return got.ok || aircraft(got.world) !== aircraft(s.w) || got.message === "Not understood.";
    });
    expect(wrong).toEqual([]);
  });

  it("changes nothing or gives a reason in every other state too", () => {
    const bare: string[] = [];
    lines.forEach(([, said], n) => {
      for (const state of [STATES[n % STATES.length], STATES[(n + 7) % STATES.length], STATES[(n + 13) % STATES.length]]) {
        const s = scene(state);
        const got = interpret(s.w, said.replace(/^(?:american|united|skyhawk|cessna) \w+ /i, ""), s.id);
        if (got.message === "Not understood." || (!got.ok && aircraft(got.world) !== aircraft(s.w))) bare.push(`${state} | ${said} -> ${got.message}`);
      }
    });
    expect(bare).toEqual([]);
  });
});

// The phrases of the catalog, addressed to the aircraft of a test world.
const CALLSIGN = /(?:United (?:1234|twelve thirty-four|one two three four)|UAL1234|American (?:2448|twenty-four forty-eight|two four four eight)|(?:Skyhawk|Cessna) (?:123AB|3AB|three alpha bravo)|N123AB|November one two three alpha bravo)/i;
function corpus(name: "accept" | "refuse"): { phrase: string; result: string }[] {
  return catalog.split(`\`\`\`text corpus-${name}\n`)[1].split("```")[0].trim().split("\n").map((l) => {
    const [, phrase, result] = l.split(" | ");
    return { phrase, result };
  });
}
const variants = (text: string): string[] => [plain(text), plain(text).toUpperCase(), plain(text).split(" ").join(", ")];

describe("the phrase catalog, typed carelessly", () => {
  it("does the same without commas, in capitals and with commas everywhere", () => {
    const wrong: string[] = [];
    let tried = 0;
    for (const { phrase } of corpus("accept")) {
      for (const state of STATES) {
        const s = scene(state);
        const proper = phrase.replace(CALLSIGN, s.callsign);
        const should = interpret(s.w, proper, s.id);
        if (!should.ok) continue;
        for (const said of variants(proper)) {
          tried++;
          const got = interpret(s.w, said, s.id);
          if (!got.ok || aircraft(got.world) !== aircraft(should.world)) wrong.push(`${state} | ${said} -> ${got.message}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(500);
  });

  it("still knows a phrase without commas when the game does not simulate it", () => {
    // "Not understood: the direction of a push is not simulated" names the reason, so the phrase was understood.
    const lost = /^Not understood(?:\.|: "|: there is no instruction)/;
    const wrong: string[] = [];
    let known = 0;
    for (const { phrase } of corpus("accept")) {
      for (const state of STATES) {
        const s = scene(state);
        const proper = phrase.replace(CALLSIGN, s.callsign);
        if (!/not simulated yet/.test(interpret(s.w, proper, s.id).message)) continue;
        known++;
        const got = interpret(s.w, plain(proper), s.id);
        if (lost.test(got.message)) wrong.push(`${plain(proper)} -> ${got.message}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(known).toBeGreaterThan(500);
  });

  it("grants nothing from the refusal list in any state", () => {
    const wrong: string[] = [];
    for (const { phrase, result } of corpus("refuse")) {
      const keep = /unknown_callsign|two_aircraft/.test(result);
      for (const state of STATES) {
        const s = scene(state);
        const proper = keep ? phrase : phrase.replace(CALLSIGN, s.callsign);
        for (const said of [proper, ...variants(proper)]) {
          const got = interpret(s.w, said, s.id);
          if (aircraft(got.world) !== aircraft(s.w)) wrong.push(`${state} | ${said} -> ${got.message}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("the mapper and the strict rules", () => {
  it("give the same result wherever both accept a standard sentence", () => {
    const wrong: string[] = [];
    for (const want of new Set(commands.flatMap((l) => l[2].split(" + ")))) {
      for (const state of STATES) {
        const s = scene(state);
        const strict = interpret(s.w, `${s.callsign}, ${want}`, s.id);
        const reading = read(state, plain(want));
        if (!strict.ok || reading === want) continue;
        // Another sentence is fine only when it does the same ("missed approach" on final is "go around").
        if (!reading || aircraft(standard(s, reading).world) !== aircraft(strict.world)) wrong.push(`${state} | ${want} -> ${reading}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("the channel shown while typing is the one the log uses", () => {
    const wrong = lines.filter(([state, said]) => {
      const s = scene(state);
      const logged = interpret(s.w, said, s.id).world.radio[s.w.radio.length];
      return logged && logged.channel !== goesOutAs(s.w, said, s.id);
    });
    expect(wrong).toEqual([]);
  });
});

describe("the order of the parts", () => {
  const orders = (parts: string[]): string[][] => (parts.length < 2 ? [parts] : parts.flatMap((p, i) => orders(parts.filter((_, k) => k !== i)).map((rest) => [p, ...rest])));
  it.each([
    ["parked", ["push and start approved", "expect runway 14", "no delay"]],
    ["ready_to_taxi", ["taxi", "to runway 14", "via alpha", "hold short of runway 14"]],
    ["ga_ready_to_taxi", ["taxi", "to runway 14", "via charlie two charlie alpha", "cross runway 18 at charlie two"]],
    ["crossing_hold", ["cross runway 18 at charlie two", "without delay", "please"]],
    ["ready", ["runway 14", "cleared for takeoff", "wind 140 at 9", "traffic a 737 on 5 mile final"]],
    ["ready", ["line up and wait", "runway 14", "traffic crossing the runway"]],
    ["final", ["runway 14", "cleared to land", "wind calm", "number one"]],
    ["vacated", ["taxi", "to gate 3", "via alpha delta"]],
    ["transit", ["transition approved", "good afternoon", "altimeter 2992"]],
  ])("%s: %j", (state, parts) => {
    expect(new Set(orders(parts).map((p) => read(state, p.join(" ")))).size).toBe(1);
    expect(read(state, parts.join(" "))).not.toBeNull();
  });

  it("keeps the order of instructions in the air", () => {
    expect(read("inbound", "descend 2000 turn right 110 speed 180")).toBe("descend and maintain 2000, turn right heading 110, maintain 180 knots");
    expect(read("inbound", "speed 180 turn right 110 descend 2000")).toBe("maintain 180 knots, turn right heading 110, descend and maintain 2000");
  });
});

describe("words that must never be lost", () => {
  // One slip on the keyboard: a letter missing, doubled, swapped with the next, or the key beside it.
  const BESIDE: Record<string, string> = {
    a: "sq", b: "vn", c: "xv", d: "sf", e: "wr", f: "dg", g: "fh", h: "gj", i: "uo", j: "hk", k: "jl", l: "k", m: "n", n: "bm", o: "ip", p: "o", q: "w", r: "et", s: "ad",
    t: "ry", u: "yi", v: "cb", w: "qe", x: "zc", y: "tu", z: "x",
  };
  function slipsIn(text: string, from = 0, to = text.length): string[] {
    const out: string[] = [];
    for (let i = from; i < to; i++) {
      const c = text[i];
      if (!/[a-z]/.test(c)) continue;
      const put = (s: string, skip = 1) => out.push(text.slice(0, i) + s + text.slice(i + skip));
      put("");
      put(c + c);
      if (i + 1 < to && /[a-z]/.test(text[i + 1]) && text[i + 1] !== c) put(text[i + 1] + c, 2);
      for (const key of BESIDE[c]) put(key);
    }
    return out;
  }

  it("a typing slip gives the same command or a refusal, never another command", () => {
    const wrong: string[] = [];
    let same = 0;
    let all = 0;
    for (const [state, , want] of commands) {
      const text = plain(want);
      const meant = read(state, text);
      for (const typed of slipsIn(text)) {
        const got = read(state, typed);
        all++;
        if (got === meant) same++;
        // A taxiway that is missing altogether leaves another good route. The game checks that it leads there.
        else if (got && !(/ via /.test(typed) && typed.length === text.length - 1)) wrong.push(`${state} | ${typed} -> ${got}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(same / all).toBeGreaterThan(0.75);
  }, 60000);

  it("a word that refuses, asks, expects or sets a condition is found at every place in every command", () => {
    const wrong: string[] = [];
    for (const [state, , want] of commands) {
      const words = plain(want).split(" ");
      for (const guard of ["not", "don't", "no", "never", "after", "when", "if", "until", "expect", "banana"]) {
        for (let i = 0; i <= words.length; i++) {
          const got = read(state, [...words.slice(0, i), guard, ...words.slice(i)].join(" "));
          // "Transition not approved" is an answer too: stay out.
          if (got && got !== "remain outside the class delta") wrong.push(`${state} | ${guard} at ${i} of ${want} -> ${got}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it.each([
    ["parked", "no", " push approved"], ["crossing_hold", "no", " cross runway 18"],
    ["crossing_hold", "do not", " cross runway 18"], ["crossing_hold", "don't", " cross runway 18"], ["crossing_hold", "never", " cross runway 18"],
    ["crossing_hold", "expect to", " cross runway 18"], ["parked", "do not", " push"], ["parked", "negative", " push approved"], ["parked", "unable", " push approved"],
    ["final", "not", " cleared to land runway 14"], ["ready", "not", " cleared for takeoff runway 14"], ["final", "do not", " go around"],
  ])("%s: a slip in the first words of \"%s%s\" does not turn it into a permission", (state, guard, rest) => {
    const slips = slipsIn(guard).filter((typed) => typed.trim());
    expect(slips.filter((typed) => read(state, typed + rest) !== null)).toEqual([]);
  });
});

describe("commands that look alike (catalog section 11)", () => {
  const phase = (state: string, said: string) => { const s = scene(state); return interpret(s.w, said, s.id).world.aircraft[s.id]; };
  it.each([
    ["ready", "line up and wait runway 14", "lined_up"], ["ready", "cleared for takeoff runway 14", "rolling"], ["ready", "position and hold runway 14", "ready_for_departure"],
    ["ready", "released for departure", "ready_for_departure"], ["ready", "hold short of runway 14", "ready_for_departure"], ["ready", "cleared to houston as filed", "ready_for_departure"],
    ["rolling", "cancel takeoff clearance", "rejecting"], ["rolling", "takeoff clearance cancelled", "rejecting"],
    ["parked", "start approved", "parked"], ["parked", "push approved", "pushing"], ["parked", "engine start approved", "parked"],
    ["crossing_hold", "hold short of runway 18", "crossing_hold"], ["crossing_hold", "cross runway 18", "taxiing"], ["crossing_hold", "continue", "crossing_hold"],
    ["ready_to_taxi", "expect runway 14 via alpha", "ready_to_taxi"], ["ready_to_taxi", "runway 14 taxi via alpha", "taxiing"],
  ])("%s: %s -> %s", (state, said, want) => expect(phase(state, said).phase).toBe(want));

  it.each(["continue", "continue runway 14", "cleared ils runway 14 approach", "clear of runway 14", "expect to land runway 14", "runway 14 clear", "number one runway 14"])(
    "%s does not clear anyone to land", (said) => expect(phase("final", said).landingCleared).toBe(false),
  );
  it.each(["turn left at alpha three", "cross missi at 2000", "radar contact", "squawk standby", "stand by", "traffic right 2 o'clock"])("%s changes nothing", (said) => {
    for (const state of STATES) expect(aircraft(interpret(scene(state).w, said, scene(state).id).world)).toBe(aircraft(scene(state).w));
  });
});

describe("an answer to the pilot who asked to cross the Class D", () => {
  it.each(["no", "not yet", "unable", "hold", "stay where you are", "wait outside", "you can't cross right now", "remain outside until advised", "negative, i have too much traffic"])(
    "%s keeps it outside", (said) => expect(read("transit", said)).toBe("remain outside the class delta"),
  );
  it.each(["cross", "enter", "eastbound", "don't cross runway 18", "remain clear of runway 14", "do not cross the ramp", "remain outside eastbound", "transition approved eastbound westbound", "at or above 2000 transition approved"])(
    "%s is not an answer", (said) => expect(read("transit", said)).toBeNull(),
  );
  it("the same words mean nothing to anybody else", () => {
    for (const state of STATES.filter((x) => x !== "transit")) {
      for (const said of ["no", "not yet", "cleared east", "cross eastbound", "come on in", "you're good to go through", "climb to 6000 at 2000"]) expect(read(state, said), `${state}: ${said}`).toBeNull();
    }
  });
});

describe("one transmission", () => {
  it("with two sentences is logged once, in the player's own words", () => {
    const s = scene("airborne");
    const said = "american 1522 turn left 180 climb 3000 contact departure good day";
    const r = interpret(s.w, said, s.id);
    expect(r.ok).toBe(true);
    expect(r.world.aircraft.AAL1522).toMatchObject({ frequency: "approach", target: { altFt: 3000, turn: "left" } });
    const log = r.world.radio.slice(s.w.radio.length);
    expect(log.filter((l) => l.from !== "AAL1522").map((l) => l.text)).toEqual([said]);
    expect(log.map((l) => l.id)).toEqual([...new Set(log.map((l) => l.id))]);
  });

  it("is carried out whole or not at all", () => {
    const s = scene("pattern");
    // The base turn alone would be fine, but an aircraft that turns base for runway 32 cannot be cleared there.
    const r = interpret(s.w, "skyhawk 123ab turn base cleared to land runway 32", s.id);
    expect(r.ok).toBe(false);
    expect(aircraft(r.world)).toBe(aircraft(s.w));
  });

  it("asks which aircraft is meant when two share the number, unless one of them is selected", () => {
    const s = scene("parked");
    const at = (id: string) => ({ ...s.w.aircraft[s.id], id, callsign: id });
    const w: World = { ...s.w, aircraft: { AAL1234: at("AAL1234"), UAL1234: at("UAL1234") } };
    const asked = interpret(w, "1234 push approved");
    expect(asked.message).toBe("Which 1234? Say the whole callsign.");
    expect(aircraft(asked.world)).toBe(aircraft(w));
    const done = interpret(w, "1234 push approved", "UAL1234").world.aircraft;
    expect([done.AAL1234.phase, done.UAL1234.phase]).toEqual(["parked", "pushing"]);
  });

  it("goes to one aircraft, never to the selected one when another name is said", () => {
    const s = scene("parked");
    for (const said of ["american 1523 push approved", "united 9999 push approved", "american 1522 and united 1234 push approved", "n99999 push approved"]) {
      expect(aircraft(interpret(s.w, said, s.id).world), said).toBe(aircraft(s.w));
    }
  });
});

describe("the reply", () => {
  it.each([
    ["parked", "american 1522 pushback approved expect runway 14", "Push and start approved."],
    ["parked", "american 1522 push approved expect runway 14", 'Understood as "pushback approved, expect runway 14". Push and start approved.'],
    ["parked", "push approved, tail north", 'Not understood: the direction of a push is not simulated. Try "American 1522, pushback approved, expect runway 14".'],
    ["parked", "push not approved", "Not understood. A negated instruction is never issued. Say what you want the aircraft to do."],
    ["parked", "stand by for push", 'Not understood. "Stand by" is not an approval, so nothing was issued. Try "American 1522, pushback approved, expect runway 14".'],
    ["parked", "are you ready to push", "That was a question, so nothing was issued. Say the instruction as a statement."],
    ["parked", "american 1523 push approved", "American 1523 is not an aircraft you are controlling. Did you mean American 1522?"],
    ["parked", "push approved expect runway 15", 'Not understood: there is no runway 15 here. Try "American 1522, pushback approved, expect runway 14".'],
    ["ready_to_taxi", "taxi to runway 14", 'Not understood: the taxi route is missing. Try "American 1522, taxi to runway 14 via A".'],
    ["ready_to_taxi", "taxi to the runway via delta alpha", 'Not understood: the runway is missing. Try "American 1522, taxi to runway 14 via D, A".'],
    ["ready_to_taxi", "taxi to runway 14 via bravo", 'Not understood: there is no taxiway B here. Try "American 1522, taxi to runway 14 via A".'],
    ["crossing_hold", "cross", 'Not understood: the runway is missing. Try "N123AB, cross runway 18 at C2".'],
    ["crossing_hold", "cross runway 18 after the cessna", 'Not understood. An instruction with a condition ("after") is never issued. Wait, then say it.'],
    ["ready", "position and hold runway 14", 'Not understood. "Position and hold" is no longer used. Try "American 1522, line up and wait runway 14".'],
    ["ready", "cleared for takeoff", 'Not understood: the runway is missing. Try "American 1522, cleared for takeoff runway 14".'],
    ["airborne", "turn left", 'Not understood: the heading is missing. Try "American 1522, turn left heading 180".'],
    ["airborne", "turn left to 18", 'Not understood: say the heading with three digits, for example 090. Try "American 1522, turn left heading 180".'],
    ["parked", "turn left heading 180 and climb to 3000", 'Understood as "turn left heading 180, climb and maintain 3000". Unable, you are not airborne, American fifteen twenty-two.'],
    ["parked", "go direct to fator", 'Understood as "direct FATOR". American 1522 is parked, so that does not apply.'],
    ["final", "cleared to land runway 14 or 32", 'Not understood: "or 32". Try "American 2448, cleared to land runway 14".'],
    ["transit", "you can cross the airspace westbound", 'Understood as "transition approved westbound". Unable, we are eastbound, Skyhawk eight one romeo tango.'],
    ["airborne", "fly east", 'Not understood: leave out east and west. A turn needs a heading. Try "American 1522, turn left heading 180".'],
    ["vacated", "taxi to gate 9 via alpha delta", 'Not understood: there is no gate 9 here. Try "American 2448, taxi to gate 3 via A, D".'],
  ])("%s: %s", (state, said, reply) => {
    const s = scene(state);
    expect(interpret(s.w, said, s.id).message).toBe(reply);
  });
});
