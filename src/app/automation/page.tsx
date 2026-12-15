"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { SectionTabs, useTab } from "@/components/SectionTabs";
import HealthView from "@/components/views/HealthView";
import WorkflowsView from "@/components/views/WorkflowsView";
import HumanView from "@/components/views/HumanView";
import AlertsView from "@/components/views/AlertsView";
import type { HumanQueue } from "@/lib/humanqueue";

/* Automation: is everything plugged in and running, and the routines themselves. Health first —
   it is the question somebody opens this with — then the drawn workflows, then the two that are
   about people: what has stopped and is waiting for somebody, and what Traction tells them. */
const KEYS = [{ key: "health", label: "Health" }, { key: "workflows", label: "Workflows" }, { key: "human", label: "Needs a person" }, { key: "alerts", label: "Alerts" }];

export default function AutomationPage() {
  const [tab, setTab] = useTab(KEYS, "health");
  /* Read here rather than inside the tab, so the count can sit on the tab's label whichever
     tab is open. */
  const [queue, setQueue] = useState<HumanQueue | null>(null);
  const [queueError, setQueueError] = useState("");
  const loadQueue = useCallback(() => {
    setQueueError("");
    api<HumanQueue>("/api/automation/human").then(setQueue).catch((e: Error) => setQueueError(e.message));
  }, []);
  const onHuman = tab === "human";
  useEffect(() => { loadQueue(); }, [onHuman, loadQueue]);

  const tabs = useMemo(() => KEYS.map((t) => (t.key === "human" && queue?.count ? { ...t, count: queue.count } : t)), [queue]);
  return (
    <div className="stack">
      <SectionTabs title="Automation" tabs={tabs} active={tab} onPick={setTab} />
      {tab === "workflows" ? <WorkflowsView />
        : tab === "human" ? <HumanView data={queue} error={queueError} onReload={loadQueue} />
        : tab === "alerts" ? <AlertsView />
        : <HealthView />}
    </div>
  );
}
