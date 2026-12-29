// Flights the traffic director may spawn. Ids and spoken forms match the radio registry (src/radio/callsigns.ts),
// so the radio recognises them. Types are the aircraft models in the simulator. UAL1234 and N218VT are left out:
// the map and radio show them as fixed sample traffic, and a simulated flight with the same callsign would confuse.

export interface FlightTemplate {
  callsign: string;
  spoken: string;
  type: string;
}

export const AIRLINE_FLIGHTS: FlightTemplate[] = [
  { callsign: "AAL1522", spoken: "American fifteen twenty-two", type: "E175" },
  { callsign: "UAL678", spoken: "United six seventy-eight", type: "B737" },
  { callsign: "AAL2448", spoken: "American twenty-four forty-eight", type: "E175" },
  { callsign: "AAL2928", spoken: "American twenty-nine twenty-eight", type: "E175" },
  { callsign: "AAL3764", spoken: "American thirty-seven sixty-four", type: "E175" },
  { callsign: "UAL391", spoken: "United three ninety-one", type: "B737" },
  { callsign: "AAL617", spoken: "American six seventeen", type: "E175" },
  { callsign: "UAL1840", spoken: "United eighteen forty", type: "B737" },
];

export const GA_FLIGHTS: FlightTemplate[] = [
  { callsign: "N123AB", spoken: "Skyhawk one two three alpha bravo", type: "C172" },
  { callsign: "N55QQ", spoken: "Skyhawk five five quebec quebec", type: "C172" },
  { callsign: "N44HV", spoken: "Skyhawk four four hotel victor", type: "C172" },
];

// A visiting light aircraft: flies in from outside, lands, and parks at the flight school ramp.
export const VISITOR: FlightTemplate = { callsign: "N73MC", spoken: "Skyhawk seven three mike charlie", type: "C172" };

// Crosses the Class D without landing (transit.ts). There is one, so two never meet head-on on the same track.
export const TRANSIT: FlightTemplate = { callsign: "N81RT", spoken: "Skyhawk eight one romeo tango", type: "C172" };

export const AIRLINE_IDS = new Set(AIRLINE_FLIGHTS.map((f) => f.callsign));
export const GA_IDS = new Set(GA_FLIGHTS.map((f) => f.callsign));
