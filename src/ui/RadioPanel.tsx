import { useEffect, useRef, useState } from "react";
import type { World } from "../sim/world";
import { FLIGHT_COLOR, C, tint } from "./theme";
import { FLIGHT_INFO, SAMPLE_TRANSIT, statusText, pendingOn, clockText, sampleInstruction } from "./traffic";
import { goesOutAs } from "../radio/interpret";
import type { Position } from "../radio/position";

export type Channel = Position;
export const FREQUENCIES: Record<Channel, { name: string; freq: string; short: string }> = {
  ground: { name: "Ground", freq: "121.800", short: "Ground" },
  tower: { name: "Tower", freq: "118.500", short: "Tower" },
  approach: { name: "Approach", freq: "126.550", short: "Approach" },
};

interface Props {
  world: World;
  selected: string;
  onSelect: (id: string) => void;
  status: string;
  onSend: (text: string) => void;
}

export function RadioPanel({ world, selected, onSelect, status, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const [follow, setFollow] = useState(false);
  const [note, setNote] = useState("");
  const [unread, setUnread] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const entries = follow ? world.radio.filter((e) => e.aircraftId === selected || !e.aircraftId) : world.radio;

  function toLatest() {
    log.current?.scrollTo({ top: log.current.scrollHeight });
    setUnread(false);
  }
  useEffect(() => {
    if (atBottom.current) toLatest();
    else setUnread(true);
  }, [world.radio.length, follow]);

  const ac = world.aircraft[selected];
  const info = FLIGHT_INFO[selected];
  const ids = [...Object.keys(world.aircraft), SAMPLE_TRANSIT.id];
  // Display only: where the text in the box would go out.
  const outAs = draft.trim() && !draft.trim().startsWith("#") ? FREQUENCIES[goesOutAs(world, draft, selected)].name : null;

  return (
    <section className="radio" aria-label="Radio console">
      <header>
        <h3>Radio log</h3>
        <button type="button" className="meta-button" aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
          {follow ? `Following ${selected}` : "All frequencies"}
        </button>
      </header>

      <div
        className="messages"
        role="log"
        aria-live="polite"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          if (atBottom.current) setUnread(false);
        }}
      >
        {entries.map((e) => {
          // aircraft rows take their colour; controller and system rows take the desk's teal or grey
          const pilot = /\d/.test(e.from) ? FLIGHT_COLOR[e.from] : undefined; // callsigns have digits, desks do not
          const edge = pilot ?? (e.from === "System" ? C.sub : C.teal);
          const bg = pilot ? tint(pilot, 0.13) : e.from === "System" ? tint(C.sub, 0.08) : tint(C.teal, 0.1);
          return (
          <div key={e.id} className={`message ${pilot ? "pilot" : "desk-line"}`} style={{ background: bg, borderLeftColor: edge }}>
            <time>{clockText(e.tick)}</time>
            <span>
              <b style={{ color: pilot ?? C.ink }}>{e.from}:</b>
              <span className="channel" title={`${FREQUENCIES[e.channel].name} ${FREQUENCIES[e.channel].freq}`}>{FREQUENCIES[e.channel].short}</span>
              <br />
              {e.text}
            </span>
          </div>
          );
        })}
      </div>
      {unread && <button type="button" className="new-messages" onClick={toLatest}>New messages ↓</button>}

      <div className="focus">
        <div className="stripset" aria-label="Select aircraft">
          {ids.map((id) => {
            const a = world.aircraft[id];
            const pending = a ? pendingOn(a) : null;
            return (
              <button key={id} type="button" aria-pressed={id === selected} style={{ borderLeftColor: FLIGHT_COLOR[id] }} onClick={() => onSelect(id)}>
                {id}
                {pending && <span className="dot" title={`Call waiting on ${pending}`}>●</span>}
                {!a && <span className="tag">SAMPLE</span>}
              </button>
            );
          })}
        </div>
        <div>
          <b style={{ color: FLIGHT_COLOR[selected] }}>{selected} </b>
          <span className="detail">
            {ac
              ? `· ${ac.type} · ${info.route} · SQ ${info.squawk} · ${statusText(ac)} · ${Math.round(ac.speedMs / 0.514444)} kt · ${Math.round(ac.altFt).toLocaleString()} ft`
              : `· ${SAMPLE_TRANSIT.type} · ${info.route} · SQ ${info.squawk} · Sample traffic, not simulated`}
          </span>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onSend(draft);
          setDraft("");
          setNote("");
          atBottom.current = true;
        }}
      >
        <label htmlFor="tx">Transmit to {selected}</label>
        <div className="composer">
          <input id="tx" aria-label="Transmission text" autoComplete="off" maxLength={240} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Instruction, or #delete" />
          <button
            type="button"
            onClick={() => {
              const sample = sampleInstruction(world, selected);
              setDraft(sample);
              setNote(sample ? "Sample transcript ready to edit or send." : "No sample for this aircraft right now.");
            }}
          >
            Voice demo
          </button>
          <button type="button" disabled title="Push-to-talk is not implemented yet">Hold to talk</button>
          <button type="submit" className="send">Send</button>
        </div>
        {outAs && <div className="goes-out">Goes out as {outAs}</div>}
        <div className="status" role="status">{note || status || "Voice input is a sample transcript for now."}</div>
      </form>
    </section>
  );
}
