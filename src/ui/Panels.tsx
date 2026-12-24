// Secondary panels. Anything not simulated says so.
import type { World } from "../sim/world";
import { NOTES } from "../airport/kmfe";
import { clockText, statusText } from "./traffic";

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
              <li>Runway 14, line up and wait</li>
              <li>Runway 14, cleared for takeoff</li>
              <li>Runway 14, cleared to land</li>
              <li>Go around</li>
              <li>Cancel takeoff clearance</li>
            </ul>
            <p>Say the callsign, or select the aircraft first. <span className="tag">STUB</span> Valley Approach commands and the guided opening are not implemented yet.</p>
          </>
        )}
        {name === "end" && (
          <>
            <p>Shift time {clockText(world.tick)} · {world.radio.length} radio entries</p>
            <dl>
              {Object.values(world.aircraft).map((a) => (
                <div key={a.id} className="pair"><dt>{a.id}</dt><dd>{statusText(a)}</dd></div>
              ))}
            </dl>
            <h4>Incidents ({world.incidents.length})</h4>
            {world.incidents.length === 0 && <p>No runway incidents recorded.</p>}
            {world.incidents.map((i) => (
              <article key={i.id} className="incident">
                <b>{clockText(i.tick)} · {i.title}</b>
                <p>{i.detail}</p>
                <ul>{i.radio.map((r) => <li key={r.id}>{clockText(r.tick)} {r.from}: {r.text}</li>)}</ul>
              </article>
            ))}
            <p>Only runway 14/32 is checked. Taxiway conflicts, airborne separation and wake are not.</p>
            <div className="row"><button type="button" className="send" onClick={onRestart}>Start a new shift</button></div>
          </>
        )}
      </div>
    </div>
  );
}
