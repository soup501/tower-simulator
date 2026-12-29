import { describe, expect, it } from "vitest";
import { FAMILIES } from "./pattern";

const recognizeOne = (body: string) => {
  for (const [re, f] of FAMILIES) {
    const m = body.match(re);
    if (m) {
      const out = f(m);
      if (out) return out;
    }
  }
  return null;
};

describe("pattern and sequencing families (§7.2)", () => {
  it.each<[string, string]>([
    // T-ENTER
    ["enter left downwind runway 14", "Enter left downwind runway 14"],
    ["enter left downwind runway 14, report midfield", "Enter left downwind runway 14, report midfield"],
    ["join right base runway 32", "Enter right base runway 32"],
    ["enter 3 mile left base", "Enter 3 mile left base"],
    ["enter three mile left base", "Enter 3 mile left base"],
    // T-STRAIGHT
    ["make straight in", "Make straight in"],
    ["make straight in runway 14", "Make straight in runway 14"],
    ["runway 14, straight in approved", "Make straight in runway 14"],
    ["straight in approved", "Make straight in"],
    // T-TRAFFICDIR
    ["make right traffic", "Make right traffic"],
    ["make left traffic runway 32", "Make left traffic runway 32"],
    ["runway 32, right traffic approved", "Make right traffic runway 32"],
    // T-REPORT
    ["report midfield", "Report midfield"],
    ["report 3 mile final", "Report 3 mile final"],
    ["report three mile final", "Report 3 mile final"],
    ["report the airport in sight", "Report the airport in sight"],
    ["report midfield left downwind", "Report midfield left downwind"],
    ["call your base", "Call your base"],
    // T-EXTEND
    ["extend downwind", "Extend downwind"],
    ["extend downwind, tower will call your base", "Extend downwind, tower will call your base"],
    ["extend your downwind, i ll call your base", "Extend downwind, tower will call your base"],
    ["continue downwind", "Extend downwind"],
    // T-SHORTAPP
    ["make short approach", "Make short approach"],
    ["short approach approved", "Make short approach"],
    // T-BASE
    ["turn base", "Turn base"],
    ["turn base leg now", "Turn base"],
    ["base approved", "Turn base"],
    // T-360
    ["make right three sixty for spacing", "Make right three-sixty"],
    ["make a left 360 for spacing", "Make left three-sixty"],
    ["make left two seventy", "Make left two-seventy"],
    // T-CIRCLE
    ["circle the airport", "Circle the airport"],
    // T-SEQ
    ["number two, follow the 737 on three mile final", "Number two, follow the 737 on 3 mile final"],
    ["number two following a skyhawk on base", "Number two, follow a skyhawk on base"],
    ["you re number two", "Number two"],
    // T-SPEED
    ["reduce to final approach speed", "Reduce to final approach speed"],
    ["slow to final approach speed", "Reduce to final approach speed"],
    ["keep your speed up", "Keep your speed up"],
    ["slowest practical speed", "Reduce to slowest practical speed"],
    // T-OUTSIDE
    ["remain outside delta airspace and stand by", "Remain outside delta airspace and stand by"],
    ["remain outside the class delta", "Remain outside the class delta"],
  ])("recognizes %s", (body, expected) => {
    expect(recognizeOne(body)).toBe(expected);
  });

  it.each<string>([
    "do not extend downwind",
    "enter left downwind runway 15",
    "report 15 mile final",
  ])("refuses %s", (body) => {
    expect(recognizeOne(body)).toBeNull();
  });
});
