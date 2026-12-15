"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/components/ui";
import { Kpi, MoneyCell } from "@/components/Sheet";
import { money, moneyShort, monthLabel } from "@/lib/money";
import type { PnlMonth } from "@/lib/books";

/* Inflow: the money that comes in, month by month, beside what went out.

   Two figures are typed per month — the sales marketing brought in, and anything else received
   (a refund, a co-marketing contribution, a grant). The outflow column is not typed: it is the
   total from the Outflow tab, so the two halves of the page can never disagree. */

type Data = { pnl: PnlMonth[] };
const rupees = (v: string) => Math.round(Number(v || 0) * 100);

export default function InflowView() {
  const [d, setD] = useState<Data | null>(null);
  const [months, setMonths] = useState(12);
  const { push, view } = useToast();

  const load = useCallback(() => api<Data>(`/api/finance?months=${months}`).then(setD).catch((e: Error) => push(e.message, "bad")), [push, months]);
  useEffect(() => { load(); }, [load]);

  const save = async (month: string, body: Record<string, unknown>) => {
    try {
      await api("/api/finance", { method: "PATCH", body: JSON.stringify({ what: "pnl", month, ...body }), headers: { "Content-Type": "application/json" } });
      load();
    } catch (e) { push((e as Error).message, "bad"); }
  };

  if (!d) return <p className="muted">Loading…</p>;
  const rows = [...d.pnl].reverse();
  const cur = rows[0];
  const inOf = (p: PnlMonth) => p.revenue + p.other_in;
  const totalIn = d.pnl.reduce((a, p) => a + inOf(p), 0);
  const totalOut = d.pnl.reduce((a, p) => a + p.costs, 0);
  const peak = Math.max(1, ...d.pnl.map((p) => Math.max(inOf(p), p.costs)));

  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h2>Inflow</h2>
          <p className="lede">What came in each month, beside what went out. Type the two inflow figures; the outflow comes from the Outflow tab.</p>
        </div>
        <span className="actions">
          <select className="input" aria-label="How many months" value={months} onChange={(e) => setMonths(Number(e.target.value))} style={{ minHeight: 38, width: "auto" }}>
            <option value={6}>6 months</option><option value={12}>12 months</option><option value={24}>24 months</option>
          </select>
        </span>
      </div>

      <div className="grid-cards">
        <Kpi label={`In · ${cur ? monthLabel(cur.month) : ""}`} value={cur ? moneyShort(inOf(cur)) : "—"} tone="deep" hint={cur ? `${moneyShort(cur.revenue)} sales · ${moneyShort(cur.other_in)} other` : ""} />
        <Kpi label={`Out · ${cur ? monthLabel(cur.month) : ""}`} value={cur ? moneyShort(cur.costs) : "—"} hint="From the Outflow tab" />
        <Kpi label="Net this month" value={cur ? moneyShort(inOf(cur) - cur.costs) : "—"} hint={cur && inOf(cur) - cur.costs < 0 ? "More went out than came in" : "In minus out"} />
        <Kpi label={`Net · ${d.pnl.length} months`} value={moneyShort(totalIn - totalOut)} hint={`${moneyShort(totalIn)} in · ${moneyShort(totalOut)} out`} />
      </div>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>Month by month</h3>
          <span className="small muted">Latest first · click a figure to type it</span>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr>
              <th>Month</th><th className="num">Sales from marketing</th><th className="num">Other money in</th>
              <th className="num">Total in</th><th className="num">Total out</th><th className="num">Net</th>
            </tr></thead>
            <tbody>
              {rows.map((p) => {
                const net = inOf(p) - p.costs;
                return (
                  <tr key={p.month}>
                    <td className="strong">{monthLabel(p.month)}</td>
                    <td className="num"><MoneyCell paise={p.revenue} onSave={(v) => save(p.month, { revenue: rupees(v) })} /></td>
                    <td className="num"><MoneyCell paise={p.other_in} onSave={(v) => save(p.month, { other_in: rupees(v) })} /></td>
                    <td className="num strong">{inOf(p) ? money(inOf(p)) : "—"}</td>
                    <td className="num muted">{p.costs ? money(p.costs) : "—"}</td>
                    <td className={`num strong ${net < 0 ? "bad-text" : ""}`}>{inOf(p) || p.costs ? money(net) : "—"}</td>
                  </tr>
                );
              })}
              <tr className="total">
                <td>{d.pnl.length} months</td>
                <td className="num">{money(d.pnl.reduce((a, p) => a + p.revenue, 0))}</td>
                <td className="num">{money(d.pnl.reduce((a, p) => a + p.other_in, 0))}</td>
                <td className="num">{money(totalIn)}</td>
                <td className="num">{money(totalOut)}</td>
                <td className={`num ${totalIn - totalOut < 0 ? "bad-text" : ""}`}>{money(totalIn - totalOut)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 6 }}>In (dark) beside out (light), oldest to newest</div>
          <div className="mn-stack" role="img" aria-label="Monthly inflow beside outflow">
            {d.pnl.map((p) => (
              <div key={p.month} className="mn-col" title={`${monthLabel(p.month)} · in ${money(inOf(p))} · out ${money(p.costs)}`}>
                <div style={{ display: "flex", gap: 3, alignItems: "flex-end", height: "100%", width: "100%" }}>
                  <div className="mn-bar" style={{ height: `${Math.max(1, (inOf(p) / peak) * 100)}%`, flex: 1 }}><i className="p" style={{ flex: 1 }} /></div>
                  <div className="mn-bar" style={{ height: `${Math.max(1, (p.costs / peak) * 100)}%`, flex: 1 }}><i className="o" style={{ flex: 1 }} /></div>
                </div>
                <span>{monthLabel(p.month).slice(0, 3)}</span>
              </div>
            ))}
          </div>
        </div>
        {totalIn === 0 ? <p className="small muted" style={{ margin: 0 }}>Nothing typed yet. Click a month&rsquo;s &ldquo;Sales from marketing&rdquo; and enter what came in.</p> : null}
      </section>
    </div>
  );
}
