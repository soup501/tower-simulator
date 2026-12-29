import { useEffect, useState } from "react";
import { createWorld, step, TICK_SECONDS, type World, type Scenario } from "./sim/world";
import { interpret } from "./radio/interpret";
import { MapPanel } from "./ui/MapPanel";
import { RadioPanel, FREQUENCIES, type Channel } from "./ui/RadioPanel";
import { Panel, type PanelName } from "./ui/Panels";
import { waitingCalls, clockText, activeAircraft, nextActiveAircraft, isGone, SAMPLE_TRANSIT } from "./ui/traffic";
import { runwayOccupants } from "./sim/safety";
import { dangers } from "./sim/radar";
import { SHIFT_NAMES, SHIFTS, isShiftName } from "./sim/shifts";
import type { MapKind } from "./ui/draw";

// Split Desk is the default: the README records it as the later selection over Airspace Atlas.
const LAYOUTS = { split: "Surface + airspace", atlas: "Airspace + airport inset", radio: "Single map + radio" } as const;
type Layout = keyof typeof LAYOUTS;
const LAYOUT_NAMES: Record<Layout, string> = { split: "Split Desk", atlas: "Airspace Atlas", radio: "Radio Desk" };

export function App() {
  const [scenario, setScenario] = useState<Scenario>("quiet");
  const [seed, setSeed] = useState(1); // a shift repeats exactly for the same seed
  const [world, setWorld] = useState<World>(() => createWorld("quiet", 1));
  const [layout, setLayout] = useState<Layout>("split");
  const [expanded, setExpanded] = useState(false); // atlas: airport takes the large map
  const [single, setSingle] = useState<MapKind>("ground");
  const [selected, setSelected] = useState(() => Object.keys(world.aircraft)[0]);
  const [status, setStatus] = useState("");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [panel, setPanel] = useState<PanelName>(null);
  const [seenIncidents, setSeenIncidents] = useState(0);

  const running = !paused && panel !== "end";
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setWorld((w) => {
        let x = w;
        for (let i = 0; i < speed; i++) x = step(x);
        return x;
      });
    }, TICK_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, [running, speed]);

  function restart(s: Scenario, nextSeed = seed) {
    const w = createWorld(s, isShiftName(s) ? nextSeed : undefined);
    setSeed(nextSeed);
    setScenario(s);
    setWorld(w);
    setSelected(Object.keys(w.aircraft)[0]);
    setStatus("");
    setPanel(null);
    setSeenIncidents(0);
  }

  // Gone and removed aircraft leave the selection: move it to the next one still in the area, or to none.
  useEffect(() => {
    const ac = world.aircraft[selected];
    if (ac ? isGone(ac) : selected !== SAMPLE_TRANSIT.id) setSelected(nextActiveAircraft(world, selected));
  }, [world, selected]);

  const calls = waitingCalls(world);
  const radar = dangers(world.aircraft);
  const radioWorld = { ...world, aircraft: activeAircraft(world) };
  const map = (kind: MapKind, className = "") => (
    <MapPanel key={kind} kind={kind} world={world} selected={selected} onSelect={setSelected} className={className} />
  );

  return (
    <main className={`desk ${layout}`}>
      <header className="top">
        <div className="identity">
          <span className="brand" aria-hidden="true">↗</span>
          <div>
            <h1 className="title">McAllen Control</h1>
            <div className="sub">KMFE · {LAYOUTS[layout]}</div>
          </div>
        </div>
        <div className="wx">
          <button type="button" className="pill" onClick={() => setPanel("runway")}>RWY 14 ACTIVE{runwayOccupants(world.aircraft).length > 0 && " · OCCUPIED"}</button>
          <button type="button" className="plain" onClick={() => setPanel("weather")}>Wind 140°M / 9 kt · fixture</button>
          <span>ATIS B · 128.500</span>
          <span>{clockText(world.tick)} LOCAL</span>
        </div>
        <div className="shift-controls">
          <select value={scenario} onChange={(e) => restart(e.target.value as Scenario)} aria-label="Scenario">
            <optgroup label="Shifts">
              {SHIFT_NAMES.map((s) => <option key={s} value={s}>{SHIFTS[s].label}</option>)}
            </optgroup>
            <optgroup label="Testing">
              <option value="shift">All traffic</option>
              <option value="departure">Airline departure</option>
              <option value="ga">Flight school Cessna</option>
              <option value="arrival">Arrival on final</option>
              <option value="busy">Busy</option>
              <option value="radar">Danger radar test</option>
            </optgroup>
          </select>
          {isShiftName(scenario) && (
            <span className="seed">Seed {seed} <button type="button" onClick={() => restart(scenario, 1 + Math.floor(Math.random() * 999999))}>New seed</button></span>
          )}
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Time speed">
            {[1, 2, 4, 8, 16, 32].map((x) => <option key={x} value={x}>{x}×</option>)}
          </select>
          <button type="button" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? "Resume" : "Pause"}</button>
          <button type="button" onClick={() => setPanel("help")}>Help</button>
          <button type="button" onClick={() => setPanel("end")}>End shift</button>
        </div>
      </header>

      {world.incidents.length > seenIncidents && (
        <div className="banner" role="alert">
          <span>
            <strong>{world.incidents[world.incidents.length - 1].title}.</strong> {world.incidents[world.incidents.length - 1].detail}
          </span>
          <button type="button" onClick={() => setSeenIncidents(world.incidents.length)}>Dismiss</button>
        </div>
      )}

      {radar.length > 0 && (
        <div className="radar" role="alert">
          <strong>Danger radar</strong>
          {radar.slice(0, 3).map((d) => (
            <span key={`${d.a}|${d.b}`}>
              {d.a} and {d.b}:{" "}
              {d.kind === "too_close"
                ? `too close, ${d.nm.toFixed(1)} NM, ${Math.round(d.ft / 100) * 100} ft apart`
                : `collision course in ${d.inSeconds} s, ${d.nm.toFixed(1)} NM at closest approach`}
            </span>
          ))}
        </div>
      )}

      <div className="console">
        <div className="freqs" role="group" aria-label="Waiting calls">
          {calls.length === 0 && <span className="none">No calls waiting</span>}
          {calls.map((c) => (
            <button key={c.id} type="button" aria-pressed={selected === c.id} onClick={() => setSelected(c.id)}>
              {c.id} · {FREQUENCIES[c.on].name}
            </button>
          ))}
        </div>
        <div className="mapswitch">
          {layout === "atlas" && (
            <button type="button" aria-pressed={expanded} onClick={() => setExpanded((x) => !x)}>{expanded ? "Restore airspace" : "Expand airport"}</button>
          )}
          {layout === "radio" && (["ground", "air"] as MapKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={single === k} onClick={() => setSingle(k)}>{k === "ground" ? "Surface" : "Airspace"}</button>
          ))}
          <select value={layout} onChange={(e) => setLayout(e.target.value as Layout)} aria-label="Layout">
            {(Object.keys(LAYOUTS) as Layout[]).map((l) => <option key={l} value={l}>{LAYOUT_NAMES[l]}</option>)}
          </select>
        </div>
      </div>

      <div className="work">
        <div className="maps">
          {layout === "split" && <>{map("ground")}{map("air")}</>}
          {layout === "radio" && map(single)}
          {layout === "atlas" && (expanded ? <>{map("ground", "main")}{map("air", "inset")}</> : <>{map("air", "main")}{map("ground", "inset")}</>)}
        </div>
        <RadioPanel
          world={radioWorld}
          selected={selected}
          onSelect={setSelected}
          status={status}
          onSend={(text) => {
            const result = interpret(world, text, selected);
            setWorld(result.world);
            setStatus(result.message);
          }}
        />
      </div>

      <footer className="floor">
        <span>Simulated shift · not for navigation</span>
        <span>Surface traced from airport diagram 10-9, 14 AUG 26</span>
      </footer>

      <Panel name={panel} world={world} onClose={() => setPanel(null)} onRestart={() => restart(scenario)} />
    </main>
  );
}
