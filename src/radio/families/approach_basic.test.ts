import { describe, expect, it } from "vitest";
import { FAMILIES } from "./approach_basic";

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

describe("approach basic families", () => {
  it("recognizes identification, heading, altitude and speed phrases", () => {
    // 8.1 Identification and transponder
    expect(recognizeOne("squawk 4312")).toBe("Squawk 4312");
    expect(recognizeOne("squawk 0412 and ident")).toBe("Squawk 0412 and ident");
    expect(recognizeOne("squawk ident")).toBe("Ident");
    expect(recognizeOne("ident")).toBe("Ident");
    expect(recognizeOne("squawk vfr")).toBe("Squawk VFR");
    expect(recognizeOne("squawk 1200")).toBe("Squawk VFR");
    expect(recognizeOne("squawk standby")).toBe("Squawk standby");
    expect(recognizeOne("squawk normal")).toBe("Squawk standby");
    expect(recognizeOne("squawk altitude")).toBe("Squawk altitude");
    expect(recognizeOne("reset transponder, squawk 4312")).toBe("Reset transponder, squawk 4312");
    expect(recognizeOne("radar contact")).toBe("Radar contact");
    expect(recognizeOne("radar contact, one zero miles northwest of mcallen")).toBe(
      "Radar contact, one zero miles northwest of mcallen",
    );
    expect(recognizeOne("radar contact lost")).toBe("Radar contact lost");
    expect(recognizeOne("radar service terminated, squawk vfr, frequency change approved")).toBe(
      "Radar service terminated, squawk vfr, frequency change approved",
    );
    expect(recognizeOne("flight following terminated")).toBe("Flight following terminated");

    // 8.2 Headings and navigation
    expect(recognizeOne("turn right heading 110")).toBe("Turn right heading 110");
    expect(recognizeOne("come left heading 090")).toBe("Come left heading 090");
    expect(recognizeOne("come right to 110")).toBe("Come right to 110");
    expect(recognizeOne("fly heading 090")).toBe("Fly heading 090");
    expect(recognizeOne("heading 090")).toBe("Heading 090");
    expect(recognizeOne("fly present heading")).toBe("Fly present heading");
    expect(recognizeOne("turn 20 degrees left")).toBe("Turn 20 degrees left");
    expect(recognizeOne("20 degrees left")).toBe("20 degrees left");
    expect(recognizeOne("vector to final approach course")).toBe("Vector to final approach course");
    expect(recognizeOne("vector ils runway 14")).toBe("Vector ILS runway 14");
    expect(recognizeOne("vectors for the ils runway 14")).toBe("Vectors for the ILS runway 14");
    expect(recognizeOne("vector for spacing")).toBe("Vector for spacing");
    expect(recognizeOne("expect vectors across final for spacing")).toBe(
      "Expect vectors across final for spacing",
    );
    expect(recognizeOne("cleared direct fator")).toBe("Cleared direct FATOR");
    expect(recognizeOne("when able, proceed direct missi")).toBe("When able, proceed direct MISSI");
    expect(recognizeOne("resume own navigation")).toBe("Resume own navigation");
    expect(recognizeOne("deviation 20 degrees right approved, advise clear of weather")).toBe(
      "Deviation 20 degrees right approved, advise clear of weather",
    );
    expect(recognizeOne("deviations left and right approved")).toBe("Deviations left and right approved");

    // 8.3 Altitude
    expect(recognizeOne("descend and maintain 2000")).toBe("Descend and maintain 2000");
    expect(recognizeOne("descend to 2000")).toBe("Descend to 2000");
    expect(recognizeOne("down to 2000")).toBe("Down to 2000");
    expect(recognizeOne("climb and maintain 10000")).toBe("Climb and maintain 10000");
    expect(recognizeOne("climb and maintain flight level 230")).toBe("Climb and maintain flight level 230");
    expect(recognizeOne("maintain 3000")).toBe("Maintain 3000");
    expect(recognizeOne("stay at 3000")).toBe("Stay at 3000");
    expect(recognizeOne("descend at pilot's discretion, maintain 2000")).toBe(
      "Descend at pilot's discretion, maintain 2000",
    );
    expect(recognizeOne("pilot's discretion 2000")).toBe("Pilot's discretion 2000");
    expect(recognizeOne("cross fator at or above 2000")).toBe("Cross FATOR at or above 2000");
    expect(recognizeOne("expedite climb")).toBe("Expedite climb");
    expect(recognizeOne("expedite descent")).toBe("Expedite descent");
    expect(recognizeOne("expedite through 5000")).toBe("Expedite through 5000");
    expect(recognizeOne("say altitude")).toBe("Say altitude");
    expect(recognizeOne("verify at 3000")).toBe("Verify at 3000");

    // 8.4 Speed
    expect(recognizeOne("reduce speed to 180")).toBe("Reduce speed to 180");
    expect(recognizeOne("slow to 180")).toBe("Slow to 180");
    expect(recognizeOne("increase speed to 210")).toBe("Increase speed to 210");
    expect(recognizeOne("maintain 170 knots")).toBe("Maintain 170 knots");
    expect(recognizeOne("do not exceed 210 knots")).toBe("Do not exceed 210 knots");
    expect(recognizeOne("maintain 170 knots until lobic")).toBe("Maintain 170 knots until LOBIC");
    expect(recognizeOne("maintain 170 knots until 5 mile final")).toBe("Maintain 170 knots until 5 mile final");
    expect(recognizeOne("maintain maximum forward speed")).toBe("Maintain maximum forward speed");
    expect(recognizeOne("best forward speed")).toBe("Best forward speed");
    expect(recognizeOne("maintain slowest practical speed")).toBe("Maintain slowest practical speed");
    expect(recognizeOne("resume normal speed")).toBe("Resume normal speed");
    expect(recognizeOne("delete speed restrictions")).toBe("Delete speed restrictions");
    expect(recognizeOne("say airspeed")).toBe("Say airspeed");
  });

  it("returns null for invalid slots, ambiguous phrases and questions", () => {
    expect(recognizeOne("squawk 9999")).toBeNull();
    expect(recognizeOne("maintain 180")).toBeNull();
    expect(recognizeOne("do not exceed 210")).toBeNull();
  });
});
