import { useEffect, useRef, useState } from "react";
import type { World } from "../sim/world";
import { drawMap, type Hit, type MapKind, type TrailPoint } from "./draw";
import { isAirborne } from "./traffic";

interface Props {
  kind: MapKind;
  world: World;
  selected: string;
  onSelect: (id: string) => void;
  className?: string;
}

const TRAIL_TICKS = 100;  // one trail position every 10 seconds (0.1 s a tick)
const TRAIL_KEEP = 5;     // the last five positions
const ZOOM_STEP = 1.5;    // each zoom button multiplies or divides by this
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;

export function MapPanel({ kind, world, selected, onSelect, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hits = useRef<Hit[]>([]);
  const [size, setSize] = useState(0);
  const [trails, setTrails] = useState<Record<string, TrailPoint[]>>({});
  const lastSample = useRef(-Infinity);
  // null follows the scenario: 25 NM when inbound aircraft exist, otherwise 15 NM
  const [rangeChoice, setRangeChoice] = useState<number | null>(null);
  const inbound = Object.values(world.aircraft).some((a) => a.phase === "inbound");
  const range = rangeChoice ?? (inbound ? 25 : 15);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!ref.current) return;
    const obs = new ResizeObserver(() => setSize((n) => n + 1));
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);

  // Scroll wheel, two-finger scroll and trackpad pinch all arrive as wheel events over the map.
  // Listen natively so the page does not scroll or zoom underneath. Pinch (ctrlKey) zooms a little faster.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const gain = e.ctrlKey ? 0.02 : 0.005;
      const factor = Math.exp(-e.deltaY * lines * gain);
      setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * factor)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  // Trail positions live here, not in the world: a sample every 10 seconds, the last five kept.
  useEffect(() => {
    if (world.tick < lastSample.current) {
      lastSample.current = -Infinity; // a restart: start the trails again
      setTrails({});
    }
    if (world.tick - lastSample.current < TRAIL_TICKS) return;
    lastSample.current = world.tick;
    setTrails((prev) =>
      Object.fromEntries(
        Object.values(world.aircraft)
          .filter((a) => isAirborne(a))
          .map((a) => [a.id, [...(prev[a.id] ?? []), { x: a.pos.x, y: a.pos.y, altFt: a.altFt }].slice(-TRAIL_KEEP)]),
      ),
    );
  }, [world]);

  useEffect(() => {
    if (ref.current) hits.current = drawMap(kind, ref.current, world, selected, { rangeNM: range, trails, zoom });
  }, [kind, world, selected, size, range, trails, zoom]);

  const surface = kind === "ground";
  return (
    <article className={`panelMap ${className}`} data-pane={kind}>
      <header>
        <h3>{surface ? "Airport surface" : "Regional airspace"}</h3>
        <span className="meta">{surface ? "KMFE · RWY 14" : "KMFE · CLASS D"}</span>
        <span className="zoomControls" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / ZOOM_STEP))}>−</button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * ZOOM_STEP))}>+</button>
          <button type="button" aria-label="Reset zoom" disabled={zoom === 1} onClick={() => setZoom(1)}>Reset</button>
        </span>
        {!surface && (
          <select value={range} onChange={(e) => setRangeChoice(Number(e.target.value))} aria-label="Range">
            <option value={5}>5 NM</option>
            <option value={15}>15 NM</option>
            <option value={25}>25 NM</option>
          </select>
        )}
      </header>
      <canvas
        ref={ref}
        role="img"
        aria-label={surface ? "Top-down airport with runways, taxiways, gates and aircraft" : "Regional map with Class D ring, ILS courses and airborne aircraft"}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const hit = hits.current.find((h) => Math.hypot(h.x - (e.clientX - box.left), h.y - (e.clientY - box.top)) < 18);
          if (hit) onSelect(hit.id);
        }}
      />
    </article>
  );
}
