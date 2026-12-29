import type { Can } from "@/lib/roles";

/* Two different things decide what a person sees in the menu.

   `needs` is permission: without that grant the page is hidden and the API refuses anyway, so
   a Marketing Executive is not shown a Finance tab that only ever says no.

   `main` and `more` are attention. The menu is short on purpose — the things this person
   does every day, and nothing else. A page whose `main` grant they lack, or that is marked
   `more`, still exists for them: it sits folded under More at the bottom, one click away,
   instead of crowding out the work. */
export type NavGroup = "Work" | "Marketing" | "Business" | "Automation" | "Management" | "Investor relations";
export type NavItem = { href: string; label: string; group: NavGroup; icon: string; needs?: Can; main?: Can; more?: boolean };
/* Six groups, in the order the day runs: the work itself, the marketing that is made, what the
   business knows, what runs by itself, the management records, and investor relations. */
export const NAV: NavItem[] = [
  { href: "/home", label: "Home", group: "Work", icon: "grid" },
  { href: "/work", label: "Work", group: "Work", icon: "bars" },
  /* Who is in the company, who answers to whom, and who does each step of the work. */
  { href: "/company", label: "Company", group: "Work", icon: "org", needs: "manage" },

  { href: "/", label: "Calendar", group: "Marketing", icon: "calendar" },
  /* One thing to do: look, approve, publish. Made for a phone. */
  { href: "/approve", label: "Approvals", group: "Marketing", icon: "stamp" },
  { href: "/content", label: "Content status", group: "Marketing", icon: "kanban" },
  { href: "/studio", label: "Studio", group: "Marketing", icon: "frame" },
  { href: "/library", label: "Library", group: "Marketing", icon: "box" },
  /* Articles for the website, written here from a topic. */
  { href: "/blogs", label: "Blogs", group: "Marketing", icon: "pen" },
  /* Type a website address, get what to fix for search engines and AI assistants. */
  { href: "/seo", label: "Website SEO", group: "Marketing", icon: "chart" },
  /* Comments on other people's posts, as a daily habit. */
  { href: "/engage", label: "Engager", group: "Marketing", icon: "speech" },

  { href: "/intel", label: "Daily intel", group: "Business", icon: "doc" },
  { href: "/reports", label: "Reports", group: "Business", icon: "chart", main: "manage" },
  { href: "/learning", label: "Learning", group: "Business", icon: "cap" },

  /* What runs by itself (health, routines, what is waiting on a person, alerts), the playbooks
     the AI works by, and the settings. */
  { href: "/automation", label: "Automation", group: "Automation", icon: "flow", needs: "manage" },
  { href: "/skills", label: "Skills", group: "Automation", icon: "spark", needs: "manage" },
  { href: "/settings", label: "Settings", group: "Automation", icon: "gear", needs: "manage" },

  /* The management records: money out and in, and sales. The address of Opex is still
     /money, so old links keep working. */
  { href: "/money", label: "Opex", group: "Management", icon: "rupee", needs: "manage" },
  { href: "/sales", label: "Sales", group: "Management", icon: "tag", needs: "manage" },

  /* Press releases, investors, filings. */
  { href: "/ir", label: "PR & IR", group: "Investor relations", icon: "handshake", needs: "manage" },

  /* Kept, working, and rarely the reason anybody opens Nexus. */
  /* Adding a brand: who it is, its samples, its competitors, then the agents fill its calendar. */
  { href: "/onboarding", label: "New brand", group: "Automation", icon: "bulb", needs: "manage", more: true },
  { href: "/slots", label: "All posts", group: "Marketing", icon: "wall", more: true },
  { href: "/listening", label: "Listening", group: "Marketing", icon: "ear", more: true },
  { href: "/knowledge", label: "What we know", group: "Business", icon: "bulb", more: true },
  /* The separate agent app, for when it is used as well. */
  { href: "/agent-team", label: "Agent team", group: "Automation", icon: "people", needs: "manage", more: true },
  { href: "/build", label: "What to build", group: "Automation", icon: "hammer", needs: "manage", more: true },
];

/* What one person's menu holds: the short list, and what folds under More. */
export function menuFor(allowed: (c: Can) => boolean): { main: NavItem[]; more: NavItem[] } {
  const mine = NAV.filter((it) => !it.needs || allowed(it.needs));
  const isMain = (it: NavItem) => !it.more && (!it.main || allowed(it.main));
  return { main: mine.filter(isMain), more: mine.filter((it) => !isMain(it)) };
}

export function activeNav(path: string): NavItem | undefined {
  // a single slot lives under Content slots
  if (path.startsWith("/slot/")) return NAV.find((it) => it.href === "/slots");
  return NAV.find((it) => (it.href === "/" ? path === "/" : path === it.href || path.startsWith(`${it.href}/`)));
}
