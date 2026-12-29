// Runs the refusal corpus from phraseology-catalog.md (§14.2) through interpret().
// Nothing in that list may change any aircraft, whatever the state of the world it is sent into.
import { describe, it, expect } from "vitest";
import catalog from "../../phraseology-catalog.md?raw";
import { createWorld, step, type World } from "../sim/world";
import { interpret } from "./interpret";

type Channel = "ground" | "tower" | "approach";
interface Line { channel: Channel; phrase: string; reason: string }

function corpus(): Line[] {
  const block = catalog.split("```text corpus-refuse\n")[1].split("```")[0];
  return block.trim().split("\n").map((l: string) => {
    const [channel, phrase, reason] = l.split(" | ");
    return { channel: channel as Channel, phrase, reason };
  });
}

// Worlds a refusal line may be sent into, so a wrong grant is caught in the state where it would work.
function worlds(): { name: string; w: World; selected: string }[] {
  let crossing = createWorld("ga");
  crossing = interpret(crossing, "N123AB, taxi to runway 14 via charlie two, charlie, alpha, hold short runway 14", "N123AB").world;
  for (let i = 0; i < 9000 && crossing.aircraft.N123AB.phase !== "crossing_hold"; i++) crossing = step(crossing);
  let ready = createWorld("departure");
  ready = interpret(ready, "United 1234, pushback approved, expect runway 14").world;
  for (let i = 0; i < 9000 && ready.aircraft.UAL1234.phase !== "ready_to_taxi"; i++) ready = step(ready);
  return [
    { name: "ready to taxi", w: ready, selected: "UAL1234" },
    { name: "shift", w: createWorld("shift"), selected: "UAL1234" },
    { name: "crossing hold", w: crossing, selected: "N123AB" },
    { name: "final", w: createWorld("arrival"), selected: "AAL2448" },
  ];
}

describe("refusal corpus from the phrase catalog", () => {
  const lines = corpus();
  it("loads every line", () => {
    expect(lines.length).toBeGreaterThan(50);
  });

  for (const world of worlds()) {
    it.each(lines.map((l) => [l.channel, l.phrase, l.reason] as const))(
      `[${world.name}] changes nothing: %s | %s (%s)`,
      (channel, phrase) => {
        const before = world.w.aircraft;
        const r = interpret(world.w, phrase, world.selected);
        expect(r.world.aircraft).toEqual(before);
      },
    );
  }
});
