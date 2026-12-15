"use client";
import { useEffect, useRef, useState } from "react";

/* Your learning map: a spider chart with one axis per subject.

   Drawn as SVG by hand, like components/Chart.tsx, and for the same reason it measures the
   width it is given instead of being scaled to fit: on a phone a scaled-down chart takes its
   labels with it, and a map whose axes cannot be read is only a shape. Here the labels stay
   12px and the web gets smaller.

   Colour comes from the stylesheet's variables (learning.css), so it follows the theme. */

export type MapAxis = { key: string; label: string; short: string; value: number; lessons: number; passed: number };
export type MapData = {
  axes: MapAxis[];
  strongest: string | null;
  weakest: string | null;
  next: { id: string; title: string; subject: string; label: string } | null;
};

const RINGS = [25, 50, 75, 100];

function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const next = Math.round(e.contentRect.width);
      if (next > 0) setW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function LearningMap({ map, mine, onLearn }: {
  map: MapData;
  /* Whether this is the reader's own map. Somebody else's is shown without the door to a lesson. */
  mine: boolean;
  onLearn: (lessonId: string, subject: string) => void;
}) {
  const [box, measured] = useWidth(420);
  const W = Math.max(250, Math.min(440, measured));
  const H = Math.round(W * 0.82);
  const cx = W / 2;
  const cy = H / 2;
  /* Room is left at the sides for the longest label and above and below for two lines of text. */
  const R = Math.max(40, Math.min(W / 2 - 84, H / 2 - 36));
  const n = map.axes.length;
  const at = (i: number, share: number): [number, number] => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * R * share, cy + Math.sin(a) * R * share];
  };
  const ring = (share: number) => map.axes.map((_, i) => at(i, share).map((v) => v.toFixed(1)).join(",")).join(" ");
  const shape = map.axes.map((a, i) => at(i, a.value / 100).map((v) => v.toFixed(1)).join(",")).join(" ");
  const empty = map.axes.every((a) => a.value === 0);
  const byKey = (k: string | null) => map.axes.find((a) => a.key === k) || null;
  const strongest = byKey(map.strongest);
  const weakest = byKey(map.weakest);
  const said = map.axes.map((a) => `${a.label} ${a.value}%`).join(", ");

  return (
    <div className="lm">
      <div className="lm-chart" ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Learning map. ${said}.`}>
          {RINGS.map((r) => <polygon key={r} className={`lm-ring ${r === 100 ? "outer" : ""}`} points={ring(r / 100)} />)}
          {map.axes.map((a, i) => {
            const [x, y] = at(i, 1);
            return <line key={a.key} className="lm-spoke" x1={cx} y1={cy} x2={x} y2={y} />;
          })}
          {RINGS.map((r) => <text key={`t${r}`} className="lm-scale" x={cx + 4} y={cy - (R * r) / 100 + 11}>{r}</text>)}
          {empty ? <circle className="lm-dot" cx={cx} cy={cy} r={3.5} /> : (
            <>
              <polygon className="lm-shape" points={shape} />
              {map.axes.map((a, i) => {
                const [x, y] = at(i, a.value / 100);
                return <circle key={a.key} className="lm-dot" cx={x} cy={y} r={3.5} />;
              })}
            </>
          )}
          {map.axes.map((a, i) => {
            const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
            const cos = Math.cos(ang);
            const sin = Math.sin(ang);
            const x = cx + cos * (R + 12);
            /* Two lines: above the point at the top of the map, below it at the bottom, centred on it at the sides. */
            const y = cy + sin * (R + 12) + (sin < -0.5 ? -16 : sin > 0.5 ? 12 : -2);
            const anchor = cos > 0.25 ? "start" : cos < -0.25 ? "end" : "middle";
            return (
              <text key={a.key} className="lm-label" x={x} y={y} textAnchor={anchor}>
                <tspan x={x}>{a.short}</tspan>
                <tspan x={x} dy={14} className="lm-value">{a.value}%</tspan>
              </text>
            );
          })}
        </svg>
      </div>

      <div className="lm-side">
        <dl className="lm-facts">
          <div>
            <dt>Strongest</dt>
            <dd>{strongest ? <><strong>{strongest.label}</strong> <span>{strongest.value}%</span></> : <span>Nothing handed in yet</span>}</dd>
          </div>
          <div>
            <dt>Weakest</dt>
            <dd>{weakest ? <><strong>{weakest.label}</strong> <span>{weakest.value}%</span></> : <span>{strongest ? "Level everywhere" : "—"}</span>}</dd>
          </div>
          <div>
            <dt>Learn next</dt>
            <dd>
              {map.next ? (
                mine
                  ? <button type="button" className="lm-next" onClick={() => onLearn(map.next!.id, map.next!.subject)}><strong>{map.next.title}</strong> <span>{map.next.label} →</span></button>
                  : <><strong>{map.next.title}</strong> <span>{map.next.label}</span></>
              ) : <span>Every lesson passed</span>}
            </dd>
          </div>
        </dl>
        {empty ? <p className="small muted">{mine ? "Your map fills in as you hand in lesson checks. Start with any subject below." : "Nothing handed in yet."}</p> : null}
        <p className="lm-rule small muted">
          How it is worked out: a subject is the best check score on each of its lessons, averaged over all of them.
          {map.axes.some((a) => !a.lessons) ? " Our platform and Updates are the best practice-test score." : ""}
        </p>
      </div>
    </div>
  );
}
