# McAllen Control interface design

**Selected layout:** Airspace Atlas. Regional traffic is the primary canvas, the airport is a zoomed inset, and the radio column stays visible while either map has focus. The other two concepts preserve the same controls and traffic for comparison.

## Concepts

| Concept | Arrangement | What the player can do easily |
| --- | --- | --- |
| Airspace Atlas | A large regional view beside the radio log and a corner inset for the airport. Expand the inset to trade visual prominence between maps. | See arrival vectors and inbound calls with the Class D boundary in context. Enlarge the surface when a taxi route or runway queue needs attention. |
| Split Desk | Airport surface and regional airspace share the map area at a similar size. Radio occupies a fixed column. | Track a runway queue and arrival stream without touching a view switch. The two equally sized maps need a wider display to show dense labels. |
| Radio Desk | One switchable map beside a wider radio and aircraft panel. | Read longer calls and work off selected strips. One map scale is visible at a time, which makes secondary traffic easier to miss. |

The concepts use a static example shift, an original schematic airport drawing and sample aircraft positions. Frequency selection, aircraft selection, draft, transmit and the sample voice transcript illustrate the interaction. Implement real chart geometry, live aircraft movement and actual microphone capture in the product.

## Atlas desktop composition

| Region | Behavior |
| --- | --- |
| Top status bar | Airport name and ICAO, clock/time speed, active runway(s), wind direction/speed/age, ATIS letter and pause/end controls. Clicking weather opens raw observation and source. Clicking runway opens manual configuration. Small screens use an overflow for secondary actions while keeping wind, active runway and radio state visible. |
| Radio position bar | Ground 121.800, Tower 118.500 and Valley Approach 126.550. The pressed channel controls outgoing audio and typing only. Pending counts can be surfaced next to channels from actual unanswered pilot calls. The all-frequencies log remains available. |
| Regional map | The dominant canvas. Current and projected aircraft tracks sit above muted geographic context. Show real airspace boundaries, altitude bands when relevant, ILS courses/fixes, center field and labeled viewing buffer. Legend can be compact and attached to layers. Center/recenter, north-up compass and scale remain reachable. |
| Surface inset | Default lower-left with contrasting frame and a button labeled Expand airport. Show airport pavements, apron, terminal gates, training ramp, active runway and labeled aircraft. Expansion changes relative map sizes and keeps a regional thumbnail visible. Restore the two prior camera states on collapse. |
| Radio log | Visible throughout the shift. Standard display is time, aircraft-colored speaker/callsign, channel and text. Rejected or pending messages have plain labels. A selected plane can be followed in the log without hiding other calls, and the player can return to full history. |
| Selected aircraft | Compact row directly above composer showing current callsign, runway or route, current control position, aircraft type, squawk, assigned altitude or taxi state and pending contact state. Select by map, pending request or keyboard-accessible strip. Selection does not switch transmit frequency. |
| Composer | Visible channel and resolved target, single growing text field, Send button and press-to-talk control. Show short state feedback below the field. Ambiguity presents an editable phrase and specific decision near the composer, with Apply and Cancel. Clear transmissions send immediately. |

At a 1440 px viewport, start with a 320–380 px radio column and give the balance to the maps. Between 1024 and 1280 px, preserve space for a roughly 300 px radio column and show fewer low-priority tag labels. On narrow portrait screens, use a persistent radio dock with current calls and composer, a height-limited scroll area for prior messages, and a map panel above. Keep chat visible and usable during map navigation. On small landscape touch screens, split the dominant map from a smaller radio stack. Surface expand, frequency change, text and voice controls must work with a single tap or keyboard activation. Test 360, 768, 1024 and 1440 px viewports in browser tests.

## Color and type

Use a warm ivory or paper-like base, mint/sage surface fills, light blue/teal water and scope boundaries, and asphalt in muted slate. Preserve a bright, readable default. Main top/status and radio UI use Instrument Sans or the system sans stack. Use IBM Plex Mono or the native monospace stack for callsigns, frequencies, times, squawk codes and airport tags. Use defined semantic colors for focus, runway active, closure and incident. Callsigns get stable flight colors such as ultramarine, cranberry, purple and amber. Reserve urgent warning treatment for urgent operational state so it remains legible alongside a red-family aircraft color.

Pair each color with a text label, symbol or line style. A selected aircraft has a focus outline and a leader line. A pending request has a distinct request indicator beside the callsign and remains in the keyboard list. An incident has a text label, event icon and its own map marker. A closure uses a solid cross-hatch; a hold-short position uses its own geometric marking. The directional plane icon must retain a visible nose and wing silhouette at the smallest supported zoom. Set data labels around 12 px or larger where practical. Use scalable row spacing and add explicit Reduced Motion and sound controls.

## Map layers and density

Draw in this order: geographic context, airspace fills and boundaries, pavement, markings/named features, selected taxi path or ILS overlays, historic/projected tracks, aircraft, tags and alerts. Reduce geographic labels first under load. Ground tags need callsign and a status indicator. Air tags default to callsign, altitude, trend and heading or ground speed when space permits. Selection reveals all fields and the actual squawk; use a separate emergency state indicator rather than color alone. Separate published procedure legs, commanded vectors and viewer range with three distinguishable line styles. Preserve true track direction and magnetic heading conventions.

On overlap, compute candidate tag placements in screen coordinates. Priority goes to selected aircraft, actual incident participants, active transmissions and pending requests. Keep attachment leaders when tags are displaced. Use an immutable stable aircraft ID for hit targets. Canvas draws tracks and geometry, with real HTML buttons and live regions for keyboard and assistive technology access.

## Status states to implement

- **Ready:** Show airport, available frequencies and weather source. The first inbound call can scroll into history without sending the player to a separate screen.
- **Listening:** Show microphone capture and locked transmit channel. Show recognition feedback without committing a partial transcript.
- **Needs a decision:** Show the ambiguous piece next to the transcript, for example two matching callsigns or uncertain runway digits. Apply commits after revalidation. Cancel preserves text and valid selections.
- **Weather fallback:** Display last observation time and cached or scenario status. Keep runway administration immediately available.
- **Runway change:** List old and new configuration, affected aircraft and outstanding authorizations. Apply the selected configuration under the transition rules. The map and log remain visible.
- **Actual incident:** Surface a persistent chronological record with time, category and aircraft. Keep the game running. After End Shift, open incident review with links to relevant radio entries and recorded map position.
- **Guided opening:** Anchor a short instruction by the relevant control. Remove the overlay once the guide ends or is skipped. Use normal pending request and incident treatments during subsequent play.
