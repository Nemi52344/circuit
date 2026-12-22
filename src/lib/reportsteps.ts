/* What to do next, worked out from the same figures the report shows.

   Each step says what to do, the number that makes it worth doing, and the clicks that do it,
   in the words that are on those screens. A step appears only while its number calls for it and
   goes away by itself once the work is done. No imports, so a test can read it. */

export type StepWhen = "Now" | "This week" | "When you can";
export type Step = { key: string; when: StepWhen; title: string; why: string; how: string[]; href: string; button: string };

export type StepFacts = {
  today: string;
  /* Complaints nobody has answered. */
  complaints: { n: number; drafted: number; oldest: string; linkedin: boolean };
  /* Every other comment still waiting. */
  comments: number;
  approve: { n: number; topic: string; date: string } | null;
  late: { n: number; title: string; date: string } | null;
  unowned: number;
  /* Channels that have posted, and the days since each last posted. */
  quiet: { platform: string; days: number }[];
  /* Empty days in the next fortnight, out of fourteen. */
  empty: number;
  /* Days until the Meta connection runs out; null when it renews itself or is not known. */
  meta_days: number | null;
  facebook_reach_missing: boolean;
  best: { platform: string; format: string; value: number; worst: string; worst_value: number; posts: number } | null;
  overdue_bills: number;
};

const s = (n: number) => (n === 1 ? "" : "s");
const days = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400_000);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/* An account that has said nothing for this long has gone quiet. */
export const QUIET_DAYS = 14;

export function nextSteps(f: StepFacts): Step[] {
  const out: Step[] = [];

  if (f.complaints.n) {
    const waited = f.complaints.oldest ? days(f.complaints.oldest, f.today) : 0;
    out.push({
      key: "complaints", when: "Now", title: `Answer ${f.complaints.n} complaint${s(f.complaints.n)}`,
      why: `${waited > 0 ? `The oldest has waited ${waited} day${s(waited)}. ` : ""}${f.complaints.drafted ? `${f.complaints.drafted === f.complaints.n ? (f.complaints.n === 1 ? "A reply is" : "Replies are") : `${f.complaints.drafted} repl${f.complaints.drafted === 1 ? "y is" : "ies are"}`} already written.` : "No reply is written yet."}`,
      how: [
        "Open Listening and read the comment.",
        f.complaints.drafted ? "Read the reply under it and change anything you do not like." : "Press Draft the replies, then read what it wrote.",
        f.complaints.linkedin ? "Press Send on LinkedIn, then Yes, send it." : "Press Copy the reply, post it, then press I have posted it.",
      ],
      href: "/listening", button: "Open Listening",
    });
  }

  if (f.approve && f.approve.n) {
    const passed = f.approve.date && f.approve.date < f.today;
    out.push({
      key: "approve", when: "Now", title: f.approve.n === 1 ? "Approve 1 finished post" : `Approve ${f.approve.n} finished posts`,
      why: `"${f.approve.topic}" is ready${f.approve.date ? (passed ? `. Its day, ${day(f.approve.date)}, has passed` : `, planned for ${day(f.approve.date)}`) : ""}.`,
      how: ["Open Approvals. Read the words and look at the picture.", "Press Approve, or Send back with a note on what to change.", "Press Publish when you want it to go out."],
      href: "/approve", button: "Open Approvals",
    });
  }

  const gone = f.quiet.filter((q) => q.days >= QUIET_DAYS).sort((a, b) => b.days - a.days);
  if (gone.length) {
    out.push({
      key: "quiet", when: "Now", title: "Start posting again",
      why: `Days since the last post: ${list(gone.map((q) => `${q.platform} ${q.days}`))}.${f.empty ? ` ${f.empty} of the next 14 days have nothing planned.` : ""}`,
      how: [
        "Open the Calendar and press Fill empty days. If there is no such button, go to the next month.",
        "Keep Write and draw them too ticked, then press Fill.",
        "Each post comes to Approvals when it is done. Approve it, then press Publish.",
      ],
      href: "/", button: "Open the Calendar",
    });
  } else if (f.empty >= 7) {
    out.push({
      key: "empty", when: "This week", title: "Fill the empty days", why: `${f.empty} of the next 14 days have nothing planned.`,
      how: ["Open the Calendar and press Fill empty days.", "Change any topic you do not want, then press Fill."],
      href: "/", button: "Open the Calendar",
    });
  }

  if (f.late && f.late.n) {
    const over = days(f.late.date, f.today);
    out.push({
      key: "late", when: "Now", title: `Clear ${f.late.n} late task${s(f.late.n)}`,
      why: `The oldest is "${f.late.title}", ${over} day${s(over)} past its date.`,
      how: ["Open Work and start with the oldest.", "Finished already? Tick it as done.", "Still needed? Open it and give it a new date. Not needed? Press Remove."],
      href: "/work", button: "Open Work",
    });
  }

  if (f.unowned) {
    out.push({
      key: "unowned", when: "This week", title: `Give ${f.unowned} task${s(f.unowned)} to someone`,
      why: `${f.unowned === 1 ? "It has" : "They have"} nobody's name on ${f.unowned === 1 ? "it" : "them"}, so nobody is working on ${f.unowned === 1 ? "it" : "them"}.`,
      how: ["Open Work and click a task marked Nobody yet.", "Pick a name under Who has it."],
      href: "/work", button: "Open Work",
    });
  }

  if (f.comments) {
    out.push({
      key: "comments", when: "This week", title: `Go through ${f.comments} other comment${s(f.comments)}`,
      why: "They came in on our own posts and have not been answered or set aside.",
      how: ["Open Listening and press Draft the replies.", "Send the ones worth answering. Press Leave it on the rest."],
      href: "/listening", button: "Open Listening",
    });
  }

  if (f.meta_days !== null && f.meta_days <= 30) {
    out.push({
      key: "meta", when: f.meta_days <= 10 ? "Now" : "This week", title: "Renew the Meta connection",
      why: f.meta_days < 0 ? "It has run out, so Instagram and Facebook numbers have stopped." : `It runs out in ${f.meta_days} day${s(f.meta_days)}. After that, Instagram and Facebook numbers stop and nothing can be published there.`,
      how: ["Open Settings, then Apps and accounts.", "Paste your Meta app's id and secret once. Traction then renews it by itself."],
      href: "/settings?tab=connections", button: "Open Settings",
    });
  }

  if (f.overdue_bills) {
    out.push({
      key: "bills", when: "This week", title: `Pay or update ${f.overdue_bills} overdue bill${s(f.overdue_bills)}`, why: "Past the due date and still marked unpaid.",
      how: ["Open Bills.", "Mark each one paid, or correct its due date."], href: "/money?tab=bills", button: "Open Bills",
    });
  }

  if (f.best && f.best.worst_value > 0 && f.best.value >= f.best.worst_value * 1.3) {
    const times = Math.round((f.best.value / f.best.worst_value) * 10) / 10;
    out.push({
      key: "format", when: "When you can", title: `Make more ${f.best.format.toLowerCase()}s for ${f.best.platform}`,
      why: `A ${f.best.format.toLowerCase()} reaches ${f.best.value.toLocaleString("en-IN")} people on average against ${f.best.worst_value.toLocaleString("en-IN")} for a ${f.best.worst.toLowerCase()}, ${times} times as many (${f.best.posts} posts compared).`,
      how: ["Open the Calendar and click a planned day.", `Set its format to ${f.best.format.toLowerCase()}.`], href: "/", button: "Open the Calendar",
    });
  }

  if (f.facebook_reach_missing) {
    out.push({
      key: "fbreach", when: "When you can", title: "Turn on reach for Facebook",
      why: "Facebook gives likes, comments and shares but not reach, so its reach and engagement rate are blank here.",
      how: ["In Meta's Graph API Explorer, make a new token with the permissions you have now plus read_insights.", "Paste it in Settings, under Apps and accounts."],
      href: "/settings?tab=connections", button: "Open Settings",
    });
  }

  const rank: Record<StepWhen, number> = { Now: 0, "This week": 1, "When you can": 2 };
  return out.map((x, i) => ({ x, i })).sort((a, b) => rank[a.x.when] - rank[b.x.when] || a.i - b.i).map((r) => r.x);
}
