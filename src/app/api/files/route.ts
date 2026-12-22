import { getDb, getSetting, setSetting, saveFileBuffer, findByHash, hashBuffer } from "@/lib/db";
import { tidyFolder, suggestFolder, renamedFolder, inFolder } from "@/lib/foldermath";
import { handle, ok, bad, str, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 600;

/* The brand's own store of pictures and video.

   Traction already kept every file it touched; what it could not do was tell you which of them
   were the brand's — the shot of the bike you actually use, the reel that did well — as opposed
   to the hundreds of drafts and scraped references it also holds. A title, a few words of tag
   and a "this is ours" mark are enough to make the difference findable. */

/* Folders somebody has made and not yet put anything in. A folder with files in it needs no
   record of its own: the files carry its name. */
const emptyFolders = (): string[] => {
  try { const v = JSON.parse(getSetting("library_folders") || "[]"); return Array.isArray(v) ? v.map(tidyFolder).filter(Boolean) : []; } catch { return []; }
};
const keepFolders = (list: string[]) => setSetting("library_folders", JSON.stringify([...new Set(list.map(tidyFolder).filter(Boolean))].slice(0, 200)));

export const GET = handle(async (req) => {
  const u = new URL(req.url);
  if (u.searchParams.get("folders") === "1") return ok({ folders: emptyFolders() });
  const kind = u.searchParams.get("kind");
  const brand = u.searchParams.get("brand");
  const where: string[] = [];
  const args: unknown[] = [];
  /* One kind, or several separated by commas: the Collateral shows the raw shoot and the
     product photographs together. */
  const kinds = (kind || "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 8);
  if (kinds.length) { where.push(`kind IN (${kinds.map(() => "?").join(", ")})`); args.push(...kinds); }
  if (brand === "1") where.push("brand = 1");
  const sql = `SELECT * FROM files${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC`;
  return ok(getDb().prepare(sql).all(...args));
});

export const POST = handle(async (req) => {
  const form = await req.formData();
  const kind = str(form.get("kind"), "upload");
  const tags = str(form.get("tags"), "");
  const brand = str(form.get("brand"), "") === "1" ? 1 : 0;
  const rights = str(form.get("rights"), "").slice(0, 300);
  const folder = tidyFolder(str(form.get("folder"), ""));
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return bad("No files received");
  const db = getDb();
  const saved = [];
  const already: string[] = [];
  for (const f of files) {
    const buf = Buffer.from(await f.arrayBuffer());
    /* If these exact bytes are already here, hand back the file we have and say so. Two copies
       of one photograph is how a library stops being searchable. */
    const seen = findByHash(hashBuffer(buf));
    if (seen) { already.push(f.name); saved.push({ ...seen, tags: seen.tags || "", brand: seen.brand ?? 0, title: seen.title || "" }); continue; }
    const row = saveFileBuffer(buf, f.name, f.type || "application/octet-stream", kind);
    if (tags || brand || rights) {
      /* The name a camera gives a file is not a title, so the only sensible default is the name
         with its extension taken off — better than nothing, and easy to correct. */
      db.prepare("UPDATE files SET tags = ?, brand = ?, title = ?, rights = ? WHERE id = ?")
        .run(tags, brand, f.name.replace(/\.[^.]+$/, ""), rights, row.id);
    }
    if (folder) db.prepare("UPDATE files SET folder = ? WHERE id = ?").run(folder, row.id);
    saved.push({ ...row, tags, brand, title: "", folder });
  }
  /* The caller is told what was already here, so it can say "3 saved, 1 already in the
     library" rather than pretending four new files arrived. */
  return ok({ files: saved, saved: saved.length - already.length, already }, 201);
});

/* Naming and tagging afterwards, which is when it usually happens. */
export const PATCH = handle(async (req) => {
  const b = await readJson<{ id?: string; title?: string; tags?: string; brand?: boolean; kind?: string; rights?: string; folder?: string;
    action?: string; ids?: string[]; from?: string; to?: string }>(req);
  const db = getDb();

  /* A new, empty folder. It exists only as a name until something is moved into it. */
  if (b.action === "new-folder") {
    const name = tidyFolder(b.folder);
    if (!name) return bad("Give the folder a name");
    keepFolders([...emptyFolders(), name]);
    return ok({ folder: name, folders: emptyFolders() });
  }

  /* Several files at once, into one folder. An empty folder name takes them out of any folder. */
  if (b.action === "move") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x) => typeof x === "string").slice(0, 2000);
    if (!ids.length) return bad("Pick the files to move first");
    const to = tidyFolder(b.folder);
    const set = db.prepare("UPDATE files SET folder = ? WHERE id = ?");
    let moved = 0;
    db.transaction(() => { for (const id of ids) moved += set.run(to, id).changes; })();
    return ok({ moved, folder: to });
  }

  /* Renaming a folder renames it on every file in it, and on the folders inside it. */
  if (b.action === "rename-folder") {
    const from = tidyFolder(b.from);
    const to = tidyFolder(b.to);
    if (!from || !to) return bad("Give the folder its new name");
    if (from === to) return ok({ moved: 0, folder: to });
    if (inFolder(to, from)) return bad("A folder cannot be moved inside itself");
    const rows = db.prepare("SELECT id, folder FROM files WHERE folder = ? OR folder LIKE ? ESCAPE '\\'").all(from, `${from.replace(/[\\%_]/g, "\\$&")}/%`) as { id: string; folder: string }[];
    const set = db.prepare("UPDATE files SET folder = ? WHERE id = ?");
    db.transaction(() => { for (const r of rows) set.run(renamedFolder(r.folder, from, to), r.id); })();
    keepFolders(emptyFolders().map((f) => renamedFolder(f, from, to)));
    return ok({ moved: rows.length, folder: to });
  }

  /* Removing a folder deletes nothing: its files go back to being in no folder. */
  if (b.action === "remove-folder") {
    const from = tidyFolder(b.from);
    if (!from) return bad("Say which folder");
    const r = db.prepare("UPDATE files SET folder = '' WHERE folder = ? OR folder LIKE ? ESCAPE '\\'").run(from, `${from.replace(/[\\%_]/g, "\\$&")}/%`);
    keepFolders(emptyFolders().filter((f) => !inFolder(f, from)));
    return ok({ moved: r.changes });
  }

  /* Every file that is in no folder is put where it most likely belongs, from what Traction
     already knows: whose post it was, which year, what kind of file. Files already in a folder
     are never touched, so this is safe to press again. */
  if (b.action === "sort") {
    const rows = db.prepare(`SELECT f.id, f.kind, f.brand, f.created_at,
        (SELECT i.competitor FROM inspirations i WHERE i.file_id = f.id OR i.video_file_id = f.id LIMIT 1) AS competitor,
        (SELECT o.posted_at FROM own_posts o WHERE o.file_id = f.id LIMIT 1) AS posted_at
      FROM files f WHERE f.folder = ''`).all() as { id: string; kind: string; brand: number; created_at: string; competitor: string | null; posted_at: string | null }[];
    const set = db.prepare("UPDATE files SET folder = ? WHERE id = ?");
    let moved = 0;
    const into = new Set<string>();
    db.transaction(() => {
      for (const r of rows) {
        const to = suggestFolder(r, { competitor: r.competitor, posted_at: r.posted_at });
        if (!to) continue;
        set.run(to, r.id); moved += 1; into.add(to);
      }
    })();
    return ok({ moved, left: rows.length - moved, folders: into.size });
  }

  if (!b.id) return bad("id required");
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.title !== undefined) { sets.push("title = ?"); vals.push(b.title.slice(0, 200)); }
  if (b.tags !== undefined) { sets.push("tags = ?"); vals.push(b.tags.toLowerCase().split(",").map((t) => t.trim()).filter(Boolean).join(", ").slice(0, 300)); }
  if (b.brand !== undefined) { sets.push("brand = ?"); vals.push(b.brand ? 1 : 0); }
  if (b.kind !== undefined) { sets.push("kind = ?"); vals.push(b.kind); }
  /* What this picture may be used for. A competitor's screenshot and our own photography look
     identical in a grid six months later; only this line tells them apart. */
  if (b.rights !== undefined) { sets.push("rights = ?"); vals.push(b.rights.slice(0, 300)); }
  if (b.folder !== undefined) { sets.push("folder = ?"); vals.push(tidyFolder(b.folder)); }
  if (!sets.length) return bad("Nothing to change");
  db.prepare(`UPDATE files SET ${sets.join(", ")} WHERE id = ?`).run(...vals, b.id);
  return ok(db.prepare("SELECT * FROM files WHERE id = ?").get(b.id));
});
