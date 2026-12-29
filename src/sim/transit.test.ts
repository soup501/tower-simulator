import { describe, it, expect } from "vitest";
import { createWorld, step, type Aircraft, type World } from "./world";
import { ARP } from "../airport/kmfe";
import { NM } from "./flight";
import { TRANSIT } from "./flights";
import { SHIFT_NAMES } from "./shifts";
import { CLASS_D_NM, TRANSIT_ALT_FT, transitEntry } from "./transit";
import { interpret } from "../radio/interpret";
import { waitingCalls, statusText } from "../ui/traffic";
import { runRobotShift } from "./robot";

const MIN = 600;
const id = TRANSIT.callsign;
const dist = (a: Aircraft) => Math.hypot(a.pos.x - ARP.x, a.pos.y - ARP.y) / NM;

// Only the crossing aircraft, ten miles out, having just asked.
function asking(to: "east" | "west"): World {
  const base = createWorld("departure");
  const ac: Aircraft = {
    ...Object.values(base.aircraft)[0], id, callsign: id, spoken: TRANSIT.spoken, type: TRANSIT.type, node: "", path: [], pendingRequest: false,
    phase: "transit", frequency: "tower", ...transitEntry(to), u: 0, v: 0, altFt: TRANSIT_ALT_FT, speedMs: 46, transit: { to },
  };
  return { ...base, aircraft: { [id]: ac } };
}

function fly(w: World, minutes: number, seen?: (a: Aircraft) => void): World {
  let x = w;
  for (let i = 0; i < minutes * MIN && x.aircraft[id].phase === "transit"; i++) {
    x = step(x);
    seen?.(x.aircraft[id]);
  }
  return x;
}
const say = (w: World, text: string) => interpret(w, text, id);
const calls = (w: World) => w.radio.filter((r) => r.from === id).map((r) => r.text);

describe.each(["east", "west"] as const)("crossing the Class D %sbound", (to) => {
  it("stays outside with no answer, asks again, and leaves", () => {
    let nearest = Infinity;
    const w = fly(asking(to), 60, (a) => { nearest = Math.min(nearest, dist(a)); });
    expect(nearest).toBeGreaterThan(CLASS_D_NM);
    expect(w.aircraft[id].phase).toBe("gone");
    const text = calls(w).join("\n");
    expect(text).toMatch(/holding outside the class delta/);
    expect(text).toMatch(/still holding outside/);
    expect(text).toMatch(/no clearance, remaining outside/);
  });

  it("crosses once cleared, and reports clear on the other side", () => {
    let nearest = Infinity;
    let south = 0;
    const w = fly(say(asking(to), "transition approved").world, 30, (a) => { nearest = Math.min(nearest, dist(a)); south = Math.min(south, a.pos.y); });
    expect(nearest).toBeLessThan(1);
    expect(south).toBeGreaterThan(-5 * NM);
    expect(w.aircraft[id].phase).toBe("gone");
    expect(Math.sign(w.aircraft[id].pos.x)).toBe(to === "east" ? 1 : -1);
    expect(calls(w).filter((t) => t.includes(`clear of the class delta to the ${to}`))).toHaveLength(1);
    expect(calls(w).join()).not.toMatch(/holding outside/);
  });

  it("can be cleared while it circles outside", () => {
    const holding = fly(asking(to), 7);
    expect(calls(holding).join()).toMatch(/holding outside/);
    let nearest = Infinity;
    fly(say(holding, "cleared to transition the class delta").world, 30, (a) => { nearest = Math.min(nearest, dist(a)); });
    expect(nearest).toBeLessThan(1);
  });

  it("obeys remain outside, without asking again, and may be cleared later", () => {
    const told = say(asking(to), "remain outside the class delta");
    expect(told.ok).toBe(true);
    let nearest = Infinity;
    const w = fly(told.world, 12, (a) => { nearest = Math.min(nearest, dist(a)); });
    expect(nearest).toBeGreaterThan(CLASS_D_NM);
    expect(calls(w).join()).not.toMatch(/holding outside/);
    expect(say(w, "transition approved").ok).toBe(true);
  });
});

describe.each([["east", "west"], ["west", "east"]] as const)("the direction the controller says, to an aircraft going %s", (to, other) => {
  it.each([
    "transition %bound approved", "%bound transition approved", "cleared through the class delta %bound",                     // the strict rules
    "you can cross the airspace %bound", "cleared to cross to the %", "ok go % through the class delta", "cross %bound",       // the freeform mapper
  ])("%s", (text) => {
    const good = say(asking(to), text.replace("%", to));
    expect(good.ok).toBe(true);
    expect(good.world.aircraft[id].transit?.cleared).toBe(true);

    const bad = say(asking(to), text.replace("%", other));
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain(`we are ${to}bound`);
    expect(bad.world.aircraft[id].transit?.cleared).toBeFalsy();
  });
});

describe("crossing: radio", () => {
  it.each([
    "transition approved", "class delta transition approved", "transition eastbound approved", "cleared to transition", "cleared through the class delta",
    "cleared into the class D airspace", "cleared to enter the class delta", "proceed through the class delta", "approved as requested",
    "Skyhawk 81RT, transition approved, maintain 2000", "Skyhawk eight one romeo tango, transition through the class delta approved",
  ])("%s clears it", (text) => {
    const r = say(asking("east"), text);
    expect(r.ok).toBe(true);
    expect(r.world.aircraft[id].transit?.cleared).toBe(true);
  });

  it.each([
    "transition not approved", "do not enter the class delta", "transition approved?", "unable transition", "stand by", "radar contact",
    "maintain 2500", "fly heading 090", "resume own navigation", "cleared to land runway 14", "enter left base runway 14", "make straight in runway 14", "cleared ILS runway 14",
    "remain outside delta airspace and stand by",
  ])("%s does not clear it", (text) => {
    const w = say(asking("east"), text).world;
    expect(w.aircraft[id].phase).toBe("transit");
    expect(w.aircraft[id].transit?.cleared).toBeFalsy();
  });

  it("a heading toward the field is not a clearance to enter", () => {
    let nearest = Infinity;
    fly(say(asking("east"), "fly heading 090").world, 15, (a) => { nearest = Math.min(nearest, dist(a)); });
    expect(nearest).toBeGreaterThan(CLASS_D_NM);
  });

  it("a withdrawn clearance keeps it out; inside it is too late", () => {
    const cleared = say(asking("east"), "transition approved").world;
    let nearest = Infinity;
    fly(say(fly(cleared, 2), "remain outside the class delta").world, 12, (a) => { nearest = Math.min(nearest, dist(a)); });
    expect(nearest).toBeGreaterThan(CLASS_D_NM);
    const inside = fly(cleared, 6);
    expect(dist(inside.aircraft[id])).toBeLessThan(CLASS_D_NM);
    expect(say(inside, "remain outside the class delta").ok).toBe(false);
  });

  it("an aircraft that did not ask refuses a transition", () => {
    const w = createWorld("arrival");
    const other = Object.keys(w.aircraft)[0];
    expect(interpret(w, "transition approved", other).world.aircraft).toEqual(w.aircraft);
  });

  it("is a waiting call until answered", () => {
    const w = asking("east");
    expect(waitingCalls(w)).toEqual([{ id, on: "tower" }]);
    expect(statusText(w.aircraft[id])).toBe("Requests to cross the Class D");
    const after = say(w, "transition approved").world;
    expect(waitingCalls(after)).toEqual([]);
    expect(statusText(after.aircraft[id])).toBe("Cleared to cross the Class D");
  });
});

describe("crossings in the shifts", () => {
  it("appear in every shift, and none enters when nobody answers", () => {
    for (const shift of SHIFT_NAMES) {
      let asked = 0;
      for (const seed of [1, 2, 3]) {
        let w = createWorld(shift, seed);
        for (let i = 0; i < 60 * MIN; i++) {
          w = step(w);
          const a = w.aircraft[id];
          if (a?.phase === "transit" && dist(a) <= CLASS_D_NM) throw new Error(`${shift} ${seed}: entered without a clearance`);
        }
        asked += w.radio.filter((r) => r.from === id && r.text.includes("request transition") && r.text.includes("one zero miles")).length;
      }
      expect(asked).toBeGreaterThan(0);
    }
  });

  it("the robot clears them and they come back later", () => {
    const n = [1, 2, 3].flatMap((seed) => runRobotShift({ scenario: "quiet", seed, minutes: 120 }).spawnedIds).filter((x) => x === id).length;
    expect(n).toBeGreaterThanOrEqual(4);
  });
});
