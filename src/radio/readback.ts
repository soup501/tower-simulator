// Readback text for typed airborne instructions (plan 7.7). Numbers are spoken digit by digit for headings
// and speeds, and in group form for altitudes. Each instruction has one readback part; the caller joins them.
import type { AirInstruction } from "./air";

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// "110" -> "one one zero"
export function digitsSpoken(n: number): string {
  return String(n).split("").map((d) => WORDS[Number(d)]).join(" ");
}

// Plain number words up to 99: 7 -> "seven", 45 -> "forty five".
export function numberSpoken(n: number): string {
  if (n < 20) return WORDS[n];
  return n % 10 ? `${TENS[Math.floor(n / 10)]} ${WORDS[n % 10]}` : TENS[Math.floor(n / 10)];
}

// "2500" -> "two thousand five hundred", "2000" -> "two thousand".
export function altitudeSpoken(ft: number): string {
  const thousands = Math.floor(ft / 1000);
  const hundreds = Math.floor((ft % 1000) / 100);
  const parts = [];
  if (thousands) parts.push(`${numberSpoken(thousands)} thousand`);
  if (hundreds) parts.push(`${WORDS[hundreds]} hundred`);
  return parts.join(" ");
}

// The part of the readback for one instruction, in lower case.
export function readbackOf(ins: AirInstruction): string {
  switch (ins.kind) {
    case "go_around":
      return "going around";
    case "runway_heading":
      return "fly runway heading";
    case "heading": {
      const mag = ins.mag === 0 ? 360 : ins.mag;
      const digits = digitsSpoken(mag);
      return ins.turn ? `${ins.turn} heading ${digits}` : `fly heading ${digits}`;
    }
    case "altitude": {
      const verb = ins.verb === "maintain" ? "maintain" : `${ins.verb} and maintain`;
      return `${verb} ${altitudeSpoken(ins.feet)}${ins.untilEstablished ? " until established" : ""}`;
    }
    case "cleared_ils":
      return "cleared ILS runway one four approach";
    case "straight_in":
      return "make straight in runway one four";
    case "resume_own":
      return "resume own navigation";
    case "frequency_approved":
      return "frequency change approved";
    case "intercept_localizer":
      return "intercept the localizer";
    case "cancel_approach":
      return "cancel approach clearance";
    case "missed_approach":
      return "execute missed approach";
    case "direct":
      return `direct ${ins.fix}`;
    case "speed":
      if (ins.value === "normal") return "resume normal speed";
      if (ins.verb === "maintain") return `maintain ${digitsSpoken(Number(ins.value))} knots`;
      return `${ins.verb} speed to ${digitsSpoken(Number(ins.value))}`;
    case "extend_downwind":
      return "extending downwind";
    case "turn_base":
      return ins.side ? `${ins.side} base` : "turn base";
    case "short_approach":
      return "make short approach";
    case "traffic_side":
      return `make ${ins.side} traffic`;
    case "closed_traffic":
      return `${ins.side} closed traffic approved`;
    case "orbit":
      return `make ${ins.turn} ${ins.degrees}`;
    case "sequence":
      return `number ${numberSpoken(ins.number)}${ins.follow ? ", traffic in sight" : ""}`;
    case "transition":
      return ins.approved ? "transition through the class delta approved" : "remaining outside the class delta";
    case "report":
      return `report ${ins.position}`;
    case "continue":
      return "continue";
    case "landing": {
      const phrase = ins.type === "touch_and_go" ? "touch and go" : ins.type === "option" ? "the option" : ins.type.replace(/_/g, " ");
      return `runway one four, cleared ${phrase}`;
    }
    case "full_stop":
      return "full stop";
    default:
      return ins.source ?? "";
  }
}
