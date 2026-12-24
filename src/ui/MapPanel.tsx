import { useEffect, useRef, useState } from "react";
import type { World } from "../sim/world";
import { drawMap, type Hit, type MapKind } from "./draw";

interface Props {
  kind: MapKind;
  world: World;
  selected: string;
  onSelect: (id: string) => void;
  className?: string;
}

export function MapPanel({ kind, world, selected, onSelect, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hits = useRef<Hit[]>([]);
  const [size, setSize] = useState(0);

  useEffect(() => {
    if (!ref.current) return;
    const obs = new ResizeObserver(() => setSize((n) => n + 1));
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (ref.current) hits.current = drawMap(kind, ref.current, world, selected);
  }, [kind, world, selected, size]);

  const surface = kind === "ground";
  return (
    <article className={`panelMap ${className}`} data-pane={kind}>
      <header>
        <h3>{surface ? "Airport surface" : "Regional airspace"}</h3>
        <span className="meta">{surface ? "KMFE · RWY 14" : "KMFE · CLASS D"}</span>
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
