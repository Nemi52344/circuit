"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, postJson } from "@/lib/api";
import { Empty, useToast } from "@/components/ui";
import { Kpi, Cell, MoneyCell } from "@/components/Sheet";
import { money, moneyShort } from "@/lib/money";
import type { Deal } from "@/lib/deals";

/* One list, used twice: Sales and Leasing under Management. Every figure is typed by the team;
   the cards on top are sums of the rows below. Click any cell to change it. */

type Data = { deals: Deal[]; stages: string[]; team: string[] };
const rupees = (v: string) => Math.round(Number(v || 0) * 100);
const today = () => new Date().toISOString().slice(0, 10);

const COPY = {
  sales: {
    title: "Sales", lede: "Every sale and lead in one list — who, what, how many, what it is worth and how far along it is.",
    party: "Customer or dealer", item: "Product", add: "Add a sale or lead", empty: "No sales written down yet", closed: ["Won", "Delivered"], lost: ["Lost"],
  },
  leasing: {
    title: "Leasing", lede: "Every lease and enquiry — who is leasing, which vehicles, the monthly rent and the dates it runs.",
    party: "Lessee", item: "Vehicles or asset", add: "Add a lease or enquiry", empty: "No leases written down yet", closed: ["Active"], lost: ["Lost", "Ended"],
  },
} as const;

export default function DealsView({ kind }: { kind: "sales" | "leasing" }) {
  const c = COPY[kind];
  const lease = kind === "leasing";
  const [d, setD] = useState<Data | null>(null);
  const [stage, setStage] = useState("all");
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState({ party: "", item: "", units: "", amount: "" });
  const [busy, setBusy] = useState(false);
  const { push, view } = useToast();

  const load = useCallback(() => api<Data>(`/api/deals?kind=${kind}`).then(setD).catch((e: Error) => push(e.message, "bad")), [kind, push]);
  useEffect(() => { load(); }, [load]);

  const save = async (body: Partial<Deal>, done?: string) => {
    try { await postJson("/api/deals", { kind, ...body }); if (done) push(done, "ok"); load(); }
    catch (e) { push((e as Error).message, "bad"); }
  };
  const add = async () => {
    if (!draft.party.trim()) return push(`Type the ${c.party.toLowerCase()} first`, "bad");
    setBusy(true);
    await save({ party: draft.party, item: draft.item, units: Number(draft.units) || 0, [lease ? "monthly" : "amount"]: rupees(draft.amount), deal_date: today() }, "Added");
    setDraft({ party: "", item: "", units: "", amount: "" });
    setBusy(false);
  };
  const drop = async (x: Deal) => {
    if (!confirm(`Remove "${x.party}"?`)) return;
    await api(`/api/deals?kind=${kind}&id=${x.id}`, { method: "DELETE" }).catch((e: Error) => push(e.message, "bad"));
    load();
  };
  const exportCsv = () => {
    const cols: (keyof Deal)[] = ["deal_date", "party", "item", "units", "amount", "monthly", "stage", "owner", "start_date", "end_date", "notes"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const body = (d?.deals || []).map((x) => cols.map((k) => esc(k === "amount" || k === "monthly" ? (x[k] as number) / 100 : x[k])).join(","));
    const url = URL.createObjectURL(new Blob([[cols.join(","), ...body].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${kind}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.deals || []).filter((x) => (stage === "all" || x.stage === stage) && (!needle || `${x.party} ${x.item} ${x.owner} ${x.notes}`.toLowerCase().includes(needle)));
  }, [d, stage, q]);

  if (!d) return <p className="muted">Loading…</p>;
  const closed = d.deals.filter((x) => (c.closed as readonly string[]).includes(x.stage));
  const open = d.deals.filter((x) => !(c.closed as readonly string[]).includes(x.stage) && !(c.lost as readonly string[]).includes(x.stage));
  const sum = (l: Deal[], k: "amount" | "monthly" | "units") => l.reduce((a, x) => a + x[k], 0);

  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h1>{c.title}</h1>
          <p className="lede">{c.lede}</p>
        </div>
        <span className="actions">
          {d.deals.length ? <button className="btn small" type="button" onClick={exportCsv}>Download as a sheet</button> : null}
        </span>
      </div>

      <div className="grid-cards">
        {lease ? (
          <>
            <Kpi label="Active leases" value={String(closed.length)} tone="deep" hint={`${sum(closed, "units")} vehicles out on lease`} />
            <Kpi label="Rent coming in" value={`${moneyShort(sum(closed, "monthly"))}/mo`} hint={`${moneyShort(sum(closed, "monthly") * 12)} a year at this rate`} />
            <Kpi label="In discussion" value={String(open.length)} hint={`${moneyShort(sum(open, "monthly"))}/mo if all are signed`} />
          </>
        ) : (
          <>
            <Kpi label="Sold" value={moneyShort(sum(closed, "amount"))} tone="deep" hint={`${closed.length} sales · ${sum(closed, "units")} units`} />
            <Kpi label="Still open" value={moneyShort(sum(open, "amount"))} hint={`${open.length} leads and quotes · ${sum(open, "units")} units`} />
            <Kpi label="Win rate" value={closed.length + d.deals.filter((x) => x.stage === "Lost").length ? `${Math.round((closed.length / (closed.length + d.deals.filter((x) => x.stage === "Lost").length)) * 100)}%` : "—"} hint="Won against lost, of those decided" />
          </>
        )}
      </div>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>{c.add}</h3></div>
        <div className="actions" style={{ flexWrap: "wrap", gap: 8 }}>
          <input className="input" style={{ flex: "2 1 200px" }} placeholder={c.party} aria-label={c.party} value={draft.party} onChange={(e) => setDraft({ ...draft, party: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <input className="input" style={{ flex: "2 1 180px" }} placeholder={c.item} aria-label={c.item} value={draft.item} onChange={(e) => setDraft({ ...draft, item: e.target.value })} />
          <input className="input" style={{ flex: "0 1 90px" }} type="number" min={0} placeholder="Units" aria-label="Units" value={draft.units} onChange={(e) => setDraft({ ...draft, units: e.target.value })} />
          <input className="input" style={{ flex: "1 1 130px" }} type="number" min={0} placeholder={lease ? "Rent per month ₹" : "Value ₹"} aria-label={lease ? "Rent per month in rupees" : "Value in rupees"} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <button className="btn primary" type="button" disabled={busy} onClick={add}>{busy ? "Adding…" : "Add"}</button>
        </div>
      </section>

      <section className="panel stack">
        <div className="actions" style={{ flexWrap: "wrap", gap: 8 }}>
          <select className="input" aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} style={{ width: "auto", minHeight: 36 }}>
            <option value="all">Every stage</option>
            {d.stages.map((s) => <option key={s} value={s}>{s} ({d.deals.filter((x) => x.stage === s).length})</option>)}
          </select>
          <input className="input" style={{ flex: "1 1 200px" }} placeholder="Search…" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {shown.length ? (
          <div className="table-wrap">
            <table className="data">
              <thead><tr>
                <th>Date</th><th>{c.party}</th><th>{c.item}</th><th className="num">Units</th>
                {lease ? <th className="num">Rent / month</th> : <th className="num">Value</th>}
                <th>Stage</th><th>Owner</th>
                {lease ? <><th>From</th><th>To</th></> : null}
                <th>Notes</th><th />
              </tr></thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id}>
                    <td><Cell value={x.deal_date} type="date" onSave={(v) => save({ id: x.id, deal_date: v })} /></td>
                    <td style={{ minWidth: 150 }}><Cell value={x.party} onSave={(v) => save({ id: x.id, party: v })} /></td>
                    <td style={{ minWidth: 140 }}><Cell value={x.item} placeholder="—" onSave={(v) => save({ id: x.id, item: v })} /></td>
                    <td className="num"><Cell value={x.units || ""} type="number" align="num" placeholder="0" onSave={(v) => save({ id: x.id, units: Number(v) || 0 })} /></td>
                    <td className="num"><MoneyCell paise={lease ? x.monthly : x.amount} onSave={(v) => save({ id: x.id, [lease ? "monthly" : "amount"]: rupees(v) })} /></td>
                    <td style={{ width: 150 }}><Cell value={x.stage} options={d.stages} onSave={(v) => save({ id: x.id, stage: v })} /></td>
                    <td style={{ minWidth: 110 }}><Cell value={x.owner} placeholder="—" options={d.team.length ? ["", ...d.team] : undefined} onSave={(v) => save({ id: x.id, owner: v })} /></td>
                    {lease ? <>
                      <td><Cell value={x.start_date} type="date" onSave={(v) => save({ id: x.id, start_date: v })} /></td>
                      <td><Cell value={x.end_date} type="date" onSave={(v) => save({ id: x.id, end_date: v })} /></td>
                    </> : null}
                    <td style={{ minWidth: 160 }}><Cell value={x.notes} placeholder="—" onSave={(v) => save({ id: x.id, notes: v })} /></td>
                    <td className="act"><button className="btn small ghost" type="button" aria-label={`Remove ${x.party}`} onClick={() => drop(x)}>×</button></td>
                  </tr>
                ))}
                <tr className="total">
                  <td>{shown.length} shown</td><td /><td />
                  <td className="num">{sum(shown, "units")}</td>
                  <td className="num">{money(sum(shown, lease ? "monthly" : "amount"))}</td>
                  <td colSpan={lease ? 6 : 4} />
                </tr>
              </tbody>
            </table>
          </div>
        ) : <Empty title={d.deals.length ? "Nothing matches" : c.empty} hint={d.deals.length ? "Clear the search or pick another stage." : "Add the first one above. Click any cell afterwards to change it."} />}
      </section>
    </div>
  );
}
