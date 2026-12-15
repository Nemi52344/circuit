"use client";
import { useEffect } from "react";

/* The side sheet every report detail opens in. Escape and a click outside both close it. */
export function Sheet({ title, sub, onClose, children }: { title: string; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <>
      <div className="wk-scrim" onClick={onClose} />
      <aside className="rp-sheet" role="dialog" aria-label={title}>
        <div className="rp-sheet-head">
          <div><h3>{title}</h3>{sub ? <p className="small muted">{sub}</p> : null}</div>
          <button type="button" className="tb-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </aside>
    </>
  );
}
