"use client";
import { useMemo } from "react";
import { SectionTabs, useTab } from "@/components/SectionTabs";
import FinanceView from "@/components/views/FinanceView";
import BillsView from "@/components/views/BillsView";
import InflowView from "@/components/views/InflowView";
import { useMe } from "@/components/Gate";
import { can } from "@/lib/roles";

/* Opex: the money, in two halves.

   Outflow is everything that goes out — AI subscriptions, people, other monthly costs, bills,
   card statements and stock. Inflow is what comes in — the sales marketing brought, anything
   else received — set against the outflow month by month. Salaries and the inflow are the
   Admin's alone; bills and stock are run by the Manager too, so a Manager sees only that part
   of Outflow.

   The address is still /money, and the old ?tab=finance and ?tab=bills links land on Outflow. */
export default function OpexPage() {
  const { me } = useMe();
  const finance = can(me, "finance");
  const tabs = useMemo(() => [
    { key: "outflow", label: "Outflow" },
    ...(finance ? [{ key: "inflow", label: "Inflow" }] : []),
  ], [finance]);
  const [tab, setTab] = useTab(tabs, "outflow");
  return (
    <div className="stack">
      <SectionTabs title="Opex" tabs={tabs} active={tab} onPick={setTab} />
      {tab === "inflow" && finance ? <InflowView /> : (
        <>
          {finance ? <FinanceView /> : null}
          <BillsView />
        </>
      )}
    </div>
  );
}
