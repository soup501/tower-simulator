// Secondary panels. Anything not simulated says so.
import type { World } from "../sim/world";
import { NOTES } from "../airport/kmfe";
import { activeAircraft, clockText, goneCount, statusText } from "./traffic";

export type PanelName = "weather" | "runway" | "help" | "end" | null;

export function Panel({ name, world, onClose, onRestart }: { name: PanelName; world: World; onClose: () => void; onRestart: () => void }) {
  if (!name) return null;
  const titles = { weather: "Weather", runway: "Runway configuration", help: "What you can say", end: "End of shift review" };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={titles[name]} onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>{titles[name]}</h3>
          <button type="button" onClick={onClose} autoFocus>Close</button>
        </header>
        {name === "weather" && (
          <>
            <p><span className="tag">STUB</span> Scenario fixture, not a live observation.</p>
            <dl>
              <dt>Wind</dt><dd>140°M at 9 kt</dd>
              <dt>ATIS</dt><dd>Information Bravo · 128.500</dd>
              <dt>Source</dt><dd>Fixture. Live KMFE METAR is not connected.</dd>
            </dl>
          </>
        )}
        {name === "runway" && (
          <>
            <p>Active runway: <b>14</b></p>
            <div className="row">
              <button type="button" aria-pressed="true">Runway 14</button>
              <button type="button" disabled>Runway 32</button>
              <button type="button" disabled>Runway 18</button>
            </div>
            <p><span className="tag">STUB</span> Runway changes and the 32 and 18 operations are not implemented yet.</p>
            <p>{NOTES[1]}</p>
          </>
        )}
        {name === "help" && (
          <>
            <ul>
              <li>Push and start approved</li>
              <li>Taxi to runway 14 via Alpha, hold short runway 14</li>
              <li>Taxi to runway 14 via Charlie two, Charlie, Alpha (flight school)</li>
              <li>Cross runway 18 at Charlie two</li>
              <li>Hold short of runway 18 (alone, or at the end of a taxi route: the aircraft stops there until it is cleared to cross)</li>
              <li>Runway 14, line up and wait</li>
              <li>Runway 14, cleared for takeoff</li>
              <li>Runway 14, cleared to land</li>
              <li>Go around</li>
              <li>Cancel takeoff clearance</li>
              <li><b>#delete N123AB</b> removes an aircraft. Use it when taxiing aircraft block each other: a ground conflict banner names them. <b>#delete</b> alone removes the selected one.</li>
            </ul>
            <ul>
              <li>Go around, climb and maintain 2000</li>
              <li>Turn base</li>
              <li>Cleared ILS runway 14 approach (an arrival turns to join the localizer by itself)</li>
              <li>Enter left base runway 14</li>
              <li>Transition approved, or remain outside the Class Delta (an aircraft asking to cross)</li>
            </ul>
            <p>These are examples, not fixed sentences. Commas, capitals, word order and small typing errors do not matter, so <b>american 1522 push approved expect runway 14</b> does the same as <b>American 1522, pushback and start approved, expect runway 14</b>. When your words were read as another command, the reply says which. Say the runway and the taxi route in full. Nothing is issued for a question, a "not", a condition such as "after the landing traffic", or a word the game does not know.</p>
            <p>There is one desk. Type any instruction: it goes out as Ground, Tower or Approach, worked out from the words and the aircraft. Say the callsign, or select the aircraft first. An aircraft is never chosen for you when the one selected cannot take the instruction. <span className="tag">STUB</span> The guided opening is not implemented yet.</p>
            <p>Approach distances on the map are approximate, not surveyed positions, and the 2,000 ft vectoring floor is a game value. The pattern altitudes are game values too, not published KMFE procedures.</p>
          </>
        )}
        {name === "end" && (
          <>
            <p>Shift time {clockText(world.tick)} · {world.radio.length} radio entries</p>
            <h4>Aircraft on the field ({Object.keys(activeAircraft(world)).length})</h4>
            <dl>
              {Object.values(activeAircraft(world)).map((a) => (
                <div key={a.id} className="pair"><dt>{a.id}</dt><dd>{statusText(a)}</dd></div>
              ))}
            </dl>
            <p>Left the area: {goneCount(world)}</p>
            <h4>Incidents ({world.incidents.length})</h4>
            {world.incidents.length === 0 && <p>No runway incidents recorded.</p>}
            {world.incidents.map((i) => (
              <article key={i.id} className="incident">
                <b>{clockText(i.tick)} · {i.title}</b>
                <p>{i.detail}</p>
                <ul>{i.radio.map((r) => <li key={r.id}>{clockText(r.tick)} {r.from}: {r.text}</li>)}</ul>
              </article>
            ))}
            <p>Runway 14/32, taxiway deadlocks, airline separation and mid-air contact are checked. Wake is not.</p>
            <div className="row"><button type="button" className="send" onClick={onRestart}>Start a new shift</button></div>
          </>
        )}
      </div>
    </div>
  );
}
