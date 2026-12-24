# KMFE airport and traffic research

Research snapshot for a simulator session on **23 December 2026**. FAA d-TPP cycle **2612** PDFs print effective dates 26 November through 24 December 2026. The matching FAA Chart Supplement issue was effective 0901Z 29 October–0901Z 24 December 2026. FAA product cadence and numbering differ. Pin the actual effective dates per source. Keep chart/NOTAM data date-stamped because the target-day NOTAM environment is dynamic.

## KMFE airspace and service hours

KMFE is a towered **Class D** airport. Active FAA Order JO 7400.11M defines it from the surface through and including **2,600 ft MSL**, within a **4.1 NM radius** of Miller International Airport, excluding airspace in Mexico.

When Class D is inactive, JO 7400.11M separately designates Class E2 from the surface in the same 4.1 NM circle, also excluding Mexico. The effective Chart Supplement reports Tower and Class D service 1200–0600Z with the daylight-time adjustment marker, corresponding to 06:00–00:00 local. Use America/Chicago and verify any date-specific notices. Use the effective sectional or NASR boundary and verified national border for positional mapping. [FAA Chart Supplement, KMFE entry](https://aeronav.faa.gov/afd/29oct2026/sc_389_29OCT2026.pdf)

There is **no Valley TRSA** on the effective Brownsville sectional. Harlingen (HRL) is Class C, per FAA JO 7400.11M Appendix C. Its Class C is tailored: 5 NM surface area (with a specified excluded sector) plus sectorized shelves extending to 10 NM, top 4,000 ft MSL. KMFE is D/E2 only. Do not add a 10 NM TRSA ring. FAA AIM explains TRSAs as separate service areas: https://www.faa.gov/air_traffic/publications/aim_html/chap3_section_5.html

## Airport geometry and surface model

Official FAA cycle-2612 airport diagram: [KMFE Airport Diagram (00985AD)](https://www.faa.gov/aero_docs/dtpp/2612/00985AD.PDF). It is effective 26 Nov–24 Dec 2026 and is more suitable than third-party redraws for geometry. Do not reproduce its artwork; extract entities and approximate coordinates for the simulator's own map.

- Field elevation: 107 ft MSL. Airport reference N26°10.55′ W98°14.32′ in the Chart Supplement. The legal Class D center is the separately sourced coordinate from JO 7400.11M.
- Primary runway 14/32: the cycle Chart Supplement lists 7,120 × 150 ft and 7,120 ft TORA/TODA/ASDA both ways, with headings 137°/317° on the approach plates. Store declared distances separately from diagram pavement annotation even if another product gives a different length. RWY 14 has a 137 ft displaced threshold, 6,983 ft LDA and 107 ft TDZE. RWY 32 has 7,120 ft LDA and 102 ft TDZE. Chart Supplement lists EMAS for RWY 32.
- Runway 18/36: 2,639 × 60 ft in the Chart Supplement, with 2,638 ft declared each way; headings 185°/005°. The pavement does not intersect runway 14/32. Do not draw an intersecting-runway collision point; retain taxiway routes crossing runway 18/36 as runway-clearance conflict cues.
- Terminal/apron is northeast of the main runway; the diagram also shows FBO, hangars, cargo apron, Customs and fire station. Keep those as broad landmarks, not exact building footprints.
- Airport diagram cautions: read back all runway hold instructions; be alert to runway crossing clearances. Hot Spot 1 is marked on the diagram. Chart Supplement notes that Taxiway C between C2 and the approach end of RWY 18 is not visible from the tower. Surface simulator should preserve taxiway/runway crossing conflicts and this tower visibility note.
- Airport/ATC core frequencies: ATIS 128.5; ground 121.8; tower 118.5 (CTAF) and 256.9; Valley Approach 126.55 / 377.2. Charted UNICOM 122.95.
- The Chart Supplement applies its Part 121/Part 380 restriction to RWY 18/36. The launch scenario should route scheduled American and United aircraft to 14/32. Check the underlying airport record before modeling additional exemptions or other certificated operators. [Chart Supplement declared distances and restrictions](https://aeronav.faa.gov/afd/29oct2026/sc_389_29OCT2026.pdf)

## ILS procedures

The cycle-2612 plates supply the published procedure baseline, effective through 0900Z on 24 Dec. Primary links: [ILS or LOC RWY 14 (00985IL14)](https://www.faa.gov/aero_docs/dtpp/2612/00985IL14.PDF) and [ILS or LOC RWY 32 (00985IL32)](https://www.faa.gov/aero_docs/dtpp/2612/00985IL32.PDF). Treat each procedure as a structured path with published fixes/altitudes and an explicit missed approach, not as a generic straight-in.

Temporary navaid outages belong in an independent scenario overlay. A public notice archive reports MISSI LOM out of service under MFE 07/069 during the research period. Separate availability of the locator from the status of the localizer and the whole procedure. Verify the relevant notices and equipment before modeling a specific real-day recreation. Default scenarios use published, serviceable equipment so both ILS directions can be played. [FAA NOTAM Search](https://notams.aim.faa.gov/notamSearch/), [archived KMFE notices](https://skyready.app/airport/kmfe/notams)

### ILS/LOC RWY 14

- Localizer I-MFE 111.7 MHz, channel 54; inbound course 137°; approach lighting MALSR. ADF required.
- IAF FATOR at I-MFE 12.4 DME; route includes 2,000 ft NoPT segment, then MISSI LOM (330 MF, I-MFE 6.8 DME). LOBIC is I-MFE 2.7 DME. Plate also depicts SANCA as an alternate approach fix (MFE 10.5; HRL 113.65, R-276). Preserve the alternate routing as optional/ATC-cleared, not the default arrival.
- Missed: climb to 1,500, then climbing left turn to 2,000 direct MISSI LOM and hold (published holding course 317°). Keep the published 10 NM limit.
- Charted vertical glide angle 3.00°, TCH 56 ft. Minimums vary by category and fix; do not encode numeric minima from extracted PDF text. Transcribe and visually verify the plate table first.
- Notable caveats: circling NA northeast of runway 14/32; when local altimeter unavailable use Weslaco setting and apply published DA/MDA increases; approach data indicates ADF required.

### ILS/LOC RWY 32

- Localizer I-LLM 111.7 MHz, channel 54; inbound course 317°; approach lighting HIRL/REIL as charted. DME or radar required; ADF required (also stated on plate).
- GASHS is the IAF (I-LLM 5 DME / radar); maintain 2,100 ft to GASHS. Profile then shows 1,800 ft toward OYICU (I-LLM 1.2), followed by glidepath. SANCA (MFE 10.5) is charted in the alternate missed-approach fix inset, not as the normal IAF. OYICU has separate fix minimums.
- Missed: climb to 2,100 direct MF LOM (MISSI, 330 MF) and hold. The plate separately shows SANCA as an alternate missed-approach fix. Transcribe that inset from the plate before implementing the alternate procedure.
- Glide angle 3.00°, TCH 50 ft. Minimums vary by category and OYICU fix; do not encode numeric minima from extracted PDF text. Transcribe and visually verify the plate table first.
- Circling NA northeast of RWY 14/32; Weslaco altimeter fallback adds 39 ft to DA and 40 ft to MDA per plate.

Use the chart links above as primary provenance. The DME numbers are procedure-relative and should not be converted to geographic positions by guessing. For a game, use charted route order/altitude constraints and an abstracted geometry unless you have verified nav database coordinates.

## General aviation and local training

McCreery Aviation's official [Flight Academy page](https://www.mccreeryaviation.com/flight_academy.htm) describes private, instrument, commercial training, rentals, discovery flights, and a Cessna training fleet. FAA-derived AOPA directory reports flight training on field. [McAllen Flight Academy](https://mcallenflightacademy.com/) also advertises training and lists a McAllen address; its exact ramp/base location relative to KMFE should be checked before placing simulator traffic there. Good GA traffic archetypes: C172/Cessna trainers doing local pattern work, instrument practice only when permitted, and FBO arrivals/departures. Do not assume unlimited jet training: Chart Supplement remarks prohibit jet or large-propeller training (including practice approaches, touch-and-goes and practice instrument approaches) 2300–0600 local due to noise procedures.

## Scheduled traffic: operating vs marketing carrier

The airport displays nonstop scheduled departures and arrivals for all three requested route families. Treat its live boards as dated evidence, since the rows change during the day. Keep the schedule for each game session fictional unless a dated data import is a later feature. [Official departures board](https://www.mcallenairport.com/DeparturesPage.aspx), [official arrivals board](https://mcallenairport.com/ArrivalsPage.aspx)

| Route family | Evidence and launch treatment |
| --- | --- |
| United and United Express, MFE ↔ Houston Intercontinental (IAH/KIAH) | Official MFE departures include UA678 and multiple other United-numbered services. Use a mix of plausible mainline and regional archetypes where the dated evidence supports it, keeping operator unspecified when the marketed flight number is the only data. [MFE departures](https://www.mcallenairport.com/DeparturesPage.aspx) |
| American and American Eagle, MFE ↔ Dallas/Fort Worth (DFW/KDFW) | Official MFE departures include AA1522, AA2448 and AA2928 to DFW, alongside regional-numbered services. Distinguish the marketed brand from the known operating carrier. [MFE departures](https://www.mcallenairport.com/DeparturesPage.aspx), [American's MFE–DFW route page](https://www.aa.com/en-us/flights-from-mcallen-to-dallas) |
| American Eagle, MFE ↔ Phoenix Sky Harbor (PHX/KPHX) | American announced daily, year-round E175 service starting June 4, 2026. The airport board shows AA3764 outbound and American-numbered inbound service. Confident launch route; verify the actual operator for any particular scheduled flight before assigning its telephony. [American route announcement](https://news.aa.com/news/news-details/2025/American-Airlines-sets-the-stage-for-summer-with-15-new-routes-NET-RTS-12/), [MFE departures](https://www.mcallenairport.com/DeparturesPage.aspx) |

A dated third-party association of AA3764 with Envoy MQ3764 is a candidate operator mapping. Resolve operator evidence independently of the marketing code. Store marketing brand, operating carrier where verified, carrier telephony, aircraft archetype and physical flight ID separately. Other carriers on the boards remain outside the launch commercial traffic pool.

## Suggested data contract and acceptance checks

1. Store airport/runway/frequency facts with source URL, effective date and retrieval date. Simulator date must select the matching chart cycle.
2. Reject a “KMFE Class C” config. Airspace is Class D surface–2,600 MSL inside 4.1 NM when active and Class E2 in that same circle when D inactive, excluding Mexico. The current Chart Supplement supplies the tower schedule; use sectional/NASR for mapping precision.
3. Render two non-intersecting runway pavements in correct orientation and relative length, with taxiway/runway crossing conflicts; represent Hot Spot 1 and the C/C2 tower visibility note.
4. Validate each ILS as its own route graph: RWY 14 uses I-MFE, inbound 137°, FATOR/MISSI/LOBIC path; RWY 32 uses I-LLM, inbound 317°, GASHS/OYICU path, with SANCA only in the alternate missed-approach depiction. Preserve each missed approach separately.
5. Do not assert an arbitrary 10-NM ring or Valley TRSA at MFE. HRL is Class C. Use no TRSA geometry.
6. Keep scheduled passenger traffic plausible (DFW/IAH trunk service and daily PHX) while marking seasonal routes and operated-by uncertainty. Do not treat a flight number or marketing carrier as proof of operating carrier.

## Sources and provenance

- FAA d-TPP cycle 2612 KMFE airport diagram and procedures, each explicitly dated 26 Nov–24 Dec 2026 (primary sources): links above.
- Active FAA Order JO 7400.11M (effective 15 Sep 2026), Appendix D/E for KMFE Class D/E2 and Appendix C for HRL Class C: [FAA order PDF](https://www.faa.gov/documentLibrary/media/Order/2026-07-30_Order_JO_7400.11M_Airspace_Designations_and_Reporting_Points_FINAL.pdf). FAA cautions against using this as sole positional data source.
- FAA Chart Supplement effective 29 October–24 December 2026, page 389, airport runway information, remarks, ATIS, frequencies, tower hours and ILS data: [KMFE Chart Supplement entry](https://aeronav.faa.gov/afd/29oct2026/sc_389_29OCT2026.pdf).
- FAA AIM, Chapter 3 Section 2, airspace types and Class D operation. [FAA AIM](https://www.faa.gov/air_traffic/publications/aim_html/chap3_section_2.html)
- Airport-owned commercial aviation summary, which can lag the live service boards: [Commercial aviation](https://mcallenairport.com/commercial.html)
- McCreery Aviation flight training. [Flight Academy](https://www.mccreeryaviation.com/flight_academy.htm)
- Schedule caveat: public airport route pages disagree and are mutable. Exact dated examples rely on third-party board data; airport board is first-party but needs an archived capture for reproducibility. Do not derive operating carrier/fleet from a marketing code alone.
