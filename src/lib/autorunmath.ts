/* The choices the automatic run makes, kept apart from the database so each can be tested.

   Two of them. Which posts Nexus may publish by itself right now, and which planned posts it
   should start getting ready. Both err toward doing nothing: a post that goes out twice, or a
   week of posts started at once, is worse than one that waits for a person. */

export type DuePost = { id: string; status: string; scheduled_at: string; approved: boolean };

/* A day, not for ever. A post approved for last Tuesday and found on Friday is not published on
   Friday: its moment has gone and a person should decide. */
export const PUBLISH_WINDOW_MS = 24 * 3600 * 1000;

export function duePosts(posts: DuePost[], nowMs: number, tried: string[]): string[] {
  const seen = new Set(tried);
  return posts
    .filter((p) => {
      if (p.status === "posted" || !p.approved || seen.has(p.id)) return false;
      const at = Date.parse(p.scheduled_at);
      return Number.isFinite(at) && at <= nowMs && nowMs - at <= PUBLISH_WINDOW_MS;
    })
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
    .map((p) => p.id);
}

export type PlanSlot = { id: string; date: string; topic: string; status: string; posts: number; auto: "never" | "on" | "off"; working: boolean };

export const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (key: string, n: number): string => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };

/* The posts to switch on: those in the coming fortnight with a topic that nobody has started or
   stopped, soonest first, and never more than `atOnce` being made at the same time. A post a
   person switched off stays off. */
export function toStart(slots: PlanSlot[], today: string, atOnce = 3, days = 14): string[] {
  const until = addDays(today, days);
  const busy = slots.filter((s) => s.auto === "on" && s.working).length;
  const room = Math.max(0, atOnce - busy);
  return slots
    .filter((s) => s.date >= today && s.date <= until && s.topic.trim() && s.auto === "never" && !s.posts && (s.status === "planned" || s.status === "in_progress"))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, room)
    .map((s) => s.id);
}

/* A post that stopped because ChatGPT was slow or a picture did not finish is tried again by
   itself: twice, and not before the thing that failed has had ten minutes to recover. After
   that it stays stopped and a person is told, because a third failure is not bad luck. */
export const RETRY_MAX = 2;
export const RETRY_WAIT_MS = 10 * 60 * 1000;
export function retryNow(retries: number, failedAtMs: number, nowMs: number): boolean {
  if (!(retries >= 0) || retries >= RETRY_MAX) return false;
  return !(failedAtMs > 0) || nowMs - failedAtMs >= RETRY_WAIT_MS;
}
