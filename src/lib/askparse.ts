/* Reading a question typed into the box on Home.

   Nothing clever: which words are worth looking for, and whether the question names a stretch
   of time ("this week", "December"), lateness, or a platform. It imports nothing, so the page
   and the tests can both use it. Dates are plain YYYY-MM-DD strings, compared as text. */

export type AskRange = { from: string; to: string; label: string };
export type AskIntent = {
  /* Words worth searching for, lower case, with the filler taken out. */
  words: string[];
  /* The stretch of time the question names, if any. */
  range: AskRange | null;
  /* "late", "overdue", "behind". */
  late: boolean;
  /* Platforms named, as Traction spells them. */
  platforms: string[];
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PLATFORMS: Record<string, string> = {
  instagram: "Instagram", insta: "Instagram", ig: "Instagram", facebook: "Facebook", fb: "Facebook",
  linkedin: "LinkedIn", twitter: "X", youtube: "YouTube", whatsapp: "WhatsApp", blog: "Blog", email: "Email",
};

/* Words that say what kind of question it is, not what it is about. */
const FILLER = new Set(`a an the and or but of in on at to for from with by about into over as is are was were be been am do does did
have has had will would should could can may might must shall what which who whom whose when where why how this that these those there here
it its we us our ours you your me my mine they them their i any all some each every more most much many few no not yes
show list give tell find get see look search ask need needs want wants please thanks circuit anything something everything nothing
today tomorrow yesterday week weeks month months year day days next last now soon currently current
late overdue behind due planned plan plans planning scheduled schedule coming upcoming status going happening left pending open
draft write create make made compose prepare post posts caption captions idea ideas
task tasks work job jobs calendar slot slots knowledge know known document documents file files library board
up out so if than then also just only still yet already again new old`.split(/\s+/));

const iso = (d: Date) => d.toISOString().slice(0, 10);
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const plus = (day: string, n: number) => iso(new Date(at(day).getTime() + n * 86400_000));

/* Monday of the week a day falls in. */
function monday(day: string): string {
  const dow = at(day).getUTCDay(); // 0 is Sunday
  return plus(day, -((dow + 6) % 7));
}

/* Takes a month past either end of the year: 12 is next January, -1 is last December. */
function monthRange(year: number, month: number): AskRange {
  const first = new Date(Date.UTC(year, month, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth();
  const to = iso(new Date(Date.UTC(y, m + 1, 0)));
  return { from: iso(first), to, label: `${MONTHS[m][0].toUpperCase()}${MONTHS[m].slice(1)} ${y}` };
}

/* The stretch of time a question names. A month with no year means the nearest one: asked in
   December, "January" is next month, not eleven months ago. */
export function askRange(question: string, today: string): AskRange | null {
  const q = ` ${question.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  if (q.includes(" today ")) return { from: today, to: today, label: "today" };
  if (q.includes(" tomorrow ")) return { from: plus(today, 1), to: plus(today, 1), label: "tomorrow" };
  if (q.includes(" yesterday ")) return { from: plus(today, -1), to: plus(today, -1), label: "yesterday" };
  if (q.includes(" next week ")) { const m = plus(monday(today), 7); return { from: m, to: plus(m, 6), label: "next week" }; }
  if (q.includes(" last week ")) { const m = plus(monday(today), -7); return { from: m, to: plus(m, 6), label: "last week" }; }
  if (q.includes(" this week ") || q.includes(" the week ")) { const m = monday(today); return { from: m, to: plus(m, 6), label: "this week" }; }
  if (q.includes(" next month ")) return { ...monthRange(year, month + 1), label: "next month" };
  if (q.includes(" last month ")) return { ...monthRange(year, month - 1), label: "last month" };
  if (q.includes(" this month ")) return { ...monthRange(year, month), label: "this month" };
  for (let i = 0; i < 12; i += 1) {
    /* "may" is a month and an ordinary word, so it counts only where a month would stand
       ("in May", "for May 2027"), and it has no short form to confuse things further. */
    const named = i === 4
      ? / (in|for|during|of|by|until|till|from|since|before|after) may /.test(q) || / may 20\d\d /.test(q)
      : q.includes(` ${MONTHS[i]} `) || q.includes(` ${SHORT[i]} `);
    if (!named) continue;
    const given = q.match(new RegExp(` (?:${MONTHS[i]}|${SHORT[i]}) (20\\d\\d) `));
    if (given) return monthRange(Number(given[1]), i);
    return monthRange(i < month - 6 ? year + 1 : i > month + 6 ? year - 1 : year, i);
  }
  return null;
}

export function readQuestion(question: string, today: string): AskIntent {
  const raw = question.toLowerCase().replace(/[^a-z0-9\s-]+/g, " ").split(/[\s-]+/).filter(Boolean);
  const platforms = [...new Set(raw.map((w) => PLATFORMS[w]).filter(Boolean))];
  const words = [...new Set(raw
    .filter((w) => w.length >= 3 && !FILLER.has(w) && !PLATFORMS[w] && !MONTHS.includes(w) && !SHORT.includes(w) && !/^\d+$/.test(w))
    /* "chargers" should find "charger". Short words are left alone: "bus" is not "bu". */
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)))].slice(0, 12);
  return {
    words,
    range: askRange(question, today),
    late: /\b(late|overdue|behind|slipped|missed)\b/i.test(question),
    platforms,
  };
}

/* How many of the words a piece of text holds. */
export function askScore(text: string, words: string[]): number {
  if (!words.length) return 0;
  const t = text.toLowerCase();
  let n = 0;
  for (const w of words) if (t.includes(w)) n += 1;
  return n;
}

/* A few words either side of the first hit, for a long text. */
export function askExcerpt(text: string, words: string[], size = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= size) return flat;
  const low = flat.toLowerCase();
  const hits = words.map((w) => low.indexOf(w)).filter((i) => i >= 0);
  const start = Math.max(0, (hits.length ? Math.min(...hits) : 0) - 60);
  return `${start ? "…" : ""}${flat.slice(start, start + size).trim()}${start + size < flat.length ? "…" : ""}`;
}
