/* Folders in the Library.

   A file sits in one folder, written as a path: "Competitors/TVS", "Our posts/2026". Up to three
   levels, because deeper than that is where things get lost again. Nothing here touches the
   database or the disk: a folder is a label on the file's row, so moving a thousand files is a
   thousand small updates and never a copy.

   Pure, so the page and the server agree on what a name means, and so it can be tested. */

export const FOLDER_DEPTH = 3;
export const FOLDER_PART_MAX = 40;

/* What somebody typed, made into a path that is safe to keep. */
export function tidyFolder(raw: unknown): string {
  return String(raw ?? "").replace(/\\/g, "/").split("/")
    .map((p) => p.replace(/[:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, FOLDER_PART_MAX).trim())
    .filter(Boolean).slice(0, FOLDER_DEPTH).join("/");
}

/* Is this file in that folder, or in a folder inside it? */
export const inFolder = (folder: string | undefined, path: string): boolean => {
  const f = folder || "";
  return f === path || f.startsWith(`${path}/`);
};

export type FolderRow = { path: string; name: string; depth: number; count: number };

/* Every folder in use, with how many files sit in it or below it. `extra` is the folders
   somebody made and has not put anything in yet. */
export function folderList(files: { folder?: string }[], extra: string[] = []): FolderRow[] {
  const counts = new Map<string, number>();
  const add = (path: string, n: number) => {
    const parts = path.split("/");
    parts.forEach((_, i) => { const p = parts.slice(0, i + 1).join("/"); counts.set(p, (counts.get(p) || 0) + n); });
  };
  for (const e of extra) { const t = tidyFolder(e); if (t) add(t, 0); }
  for (const f of files) { if (f.folder) add(f.folder, 1); }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "en", { sensitivity: "base" }))
    .map(([path, count]) => ({ path, name: path.split("/").pop() || path, depth: path.split("/").length - 1, count }));
}

/* Where a file that is in no folder most likely belongs, from what Traction already knows
   about it. Empty means "leave it where it is": a plain upload says nothing about itself. */
export function suggestFolder(
  f: { kind: string; brand?: number; created_at?: string },
  hint: { competitor?: string | null; posted_at?: string | null } = {},
): string {
  const year = (hint.posted_at || f.created_at || "").slice(0, 4);
  if (f.kind === "inspiration") return tidyFolder(hint.competitor ? `Competitors/${hint.competitor}` : "References");
  if (f.kind === "own_post") return /^\d{4}$/.test(year) ? `Our posts/${year}` : "Our posts";
  if (f.kind === "product") return "Products";
  if (f.kind === "generated") return "Made in Studio";
  if (f.kind === "intel") return "Reports";
  if (f.kind === "raw") return "Our shoots";
  return f.brand ? "Ours" : "";
}

/* A file's folder after the folder `from` has been renamed to `to`. Folders inside it follow. */
export function renamedFolder(folder: string, from: string, to: string): string {
  if (folder === from) return to;
  if (folder.startsWith(`${from}/`)) return tidyFolder(`${to}/${folder.slice(from.length + 1)}`);
  return folder;
}
