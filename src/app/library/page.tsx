"use client";
import { SectionTabs, useTab } from "@/components/SectionTabs";
import CollateralView from "@/components/views/CollateralView";
import InspirationView from "@/components/views/InspirationView";
import EverythingView from "@/components/views/EverythingView";
import BrochuresView from "@/components/views/BrochuresView";

/* The Library: everything Traction holds, in one place.

   Everything leads, and is where the Library opens. It used to open on Our collateral, which
   asks for the kinds `raw` and `product` — and with no raw files at all that meant the first
   thing anybody saw was eight pictures out of a hundred and fifty-five. A library that opens
   on five per cent of itself reads as a library that lost the rest. The narrower tabs are
   still here, in the order you would reach for them: our own shoots, then other brands' work
   kept for ideas, then the brochures. */
const TABS = [
  { key: "everything", label: "Everything" },
  { key: "collateral", label: "Our collateral" },
  { key: "inspiration", label: "Inspiration" },
  { key: "brochures", label: "Brochures" },
];

export default function LibraryPage() {
  const [tab, setTab] = useTab(TABS, "everything");
  return (
    <div className="stack">
      <SectionTabs title="Library" tabs={TABS} active={tab} onPick={setTab} />
      {tab === "inspiration" ? <InspirationView /> : tab === "everything" ? <EverythingView /> : tab === "brochures" ? <BrochuresView /> : <CollateralView />}
    </div>
  );
}
