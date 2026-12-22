"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fileUrl, downloadUrl, fmtDay } from "@/lib/api";
import { Pill, Empty, ImageViewer, useToast } from "@/components/ui";
import { Tabs, Cell } from "@/components/Sheet";
import type { ViewerItem } from "@/components/ui";
import type { FileRow } from "@/lib/types";
import { folderList, inFolder, tidyFolder } from "@/lib/foldermath";

/* The brand's own store of pictures and video.

   Traction has always kept every file it touched, which is not the same as having a library:
   a thousand drafts and scraped references with the brand's real shots lost among them. What
   turns it into a store is being able to say which ones are ours, give them a name somebody
   chose, and put enough words on them to find them again in six months. */

/* "Our posts" is what we have already published - the largest block in the library after the
   references, and until now the only one with no way to reach it: you could filter down to
   three creations or eight product shots, but the fifty posts that actually went out could
   only be found by scrolling past everything else. */
const KINDS = [
  { key: "all", label: "Everything" },
  { key: "brand", label: "Ours" },
  { key: "own_post", label: "Our posts" },
  { key: "raw", label: "Raw collateral" },
  { key: "video", label: "Video" },
  { key: "product", label: "Products" },
  { key: "generated", label: "Creations" },
  { key: "inspiration", label: "References" },
  { key: "upload", label: "Uploads" },
];

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
/* The three answers that actually occur. Typing them out every time is how a rights field
   ends up blank on everything. */
const RIGHTS_PRESETS = [
  "Ours, free to publish",
  "Licensed \u2014 check terms before use",
  "Third-party. Reference only, do not publish.",
];

const isImage = (f: FileRow) => f.mime.startsWith("image/");
const isVideo = (f: FileRow) => f.mime.startsWith("video/");

export default function LibraryPage() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /* Folders. "" is every folder, "-" is the files in none, anything else is a folder's path. */
  const [folder, setFolder] = useState("");
  const [made, setMade] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [moveTo, setMoveTo] = useState("");
  const { push, view } = useToast();

  const load = useCallback(() => {
    api<FileRow[]>("/api/files").then(setFiles).catch((e: Error) => push(e.message, "bad"));
    api<{ folders: string[] }>("/api/files?folders=1").then((r) => setMade(r.folders || [])).catch(() => {});
  }, [push]);
  useEffect(() => { load(); }, [load]);

  /* Uploading from here means "this is ours" — anywhere else in Traction a file arrives as a
     by-product, but a file added to the library was added on purpose. */
  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    if (!list.length) return;
    const fd = new FormData();
    list.forEach((f) => fd.append("files", f));
    fd.append("kind", "upload");
    fd.append("brand", "1");
    /* Added while a folder is open, a file goes into that folder. */
    if (folder && folder !== "-") fd.append("folder", folder);
    setBusy(true);
    try {
      await api("/api/files", { method: "POST", body: fd });
      push(`Added ${list.length} file${list.length > 1 ? "s" : ""} to the brand store`, "ok");
      load();
    } catch (err) {
      push((err as Error).message, "bad");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const patch = async (id: string, body: Record<string, unknown>) => {
    try {
      await api("/api/files", { method: "PATCH", body: JSON.stringify({ id, ...body }), headers: { "Content-Type": "application/json" } });
      load();
    } catch (e) { push((e as Error).message, "bad"); }
  };

  /* Everything to do with folders goes through one call, which says what happened. */
  const folderDo = async (body: Record<string, unknown>, said: (r: Record<string, number | string>) => string) => {
    setBusy(true);
    try {
      const r = await api<Record<string, number | string>>("/api/files", { method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
      push(said(r), "ok");
      load();
      return r;
    } catch (e) { push((e as Error).message, "bad"); return null; } finally { setBusy(false); }
  };
  const newFolder = async () => {
    const to = tidyFolder(folder && folder !== "-" && !name.includes("/") ? `${folder}/${name}` : name);
    if (!to) { push("Type a name for the folder first", "bad"); return; }
    if (await folderDo({ action: "new-folder", folder: to }, () => `Folder "${to}" made. Pick files and move them in.`)) { setName(""); setFolder(to); }
  };
  const renameFolder = async () => {
    const to = tidyFolder(name);
    if (!to) { push("Type the new name first", "bad"); return; }
    if (await folderDo({ action: "rename-folder", from: folder, to }, (r) => `Renamed to "${to}", ${r.moved} file${r.moved === 1 ? "" : "s"} with it`)) { setName(""); setFolder(to); }
  };
  const removeFolder = async () => {
    if (!confirm(`Remove the folder "${folder}"? Its files are not deleted. They go back to "Not in a folder".`)) return;
    if (await folderDo({ action: "remove-folder", from: folder }, (r) => `Folder removed. ${r.moved} file${r.moved === 1 ? "" : "s"} now in no folder.`)) setFolder("");
  };
  const movePicked = async () => {
    const to = tidyFolder(moveTo === "+" ? name : moveTo);
    if (moveTo === "+" && !to) { push("Type the new folder's name first", "bad"); return; }
    if (await folderDo({ action: "move", ids: picked, folder: to }, (r) => to ? `${r.moved} file${r.moved === 1 ? "" : "s"} moved to "${to}"` : `${r.moved} file${r.moved === 1 ? "" : "s"} taken out of their folder`)) {
      setPicked([]); setPicking(false); setMoveTo(""); if (moveTo === "+") setName("");
    }
  };
  const sortAll = () => folderDo({ action: "sort" }, (r) => r.moved
    ? `${r.moved} file${r.moved === 1 ? "" : "s"} sorted into ${r.folders} folder${r.folders === 1 ? "" : "s"}${r.left ? `. ${r.left} left for you to place.` : "."}`
    : "Nothing to sort. The files left are plain uploads Traction knows nothing about.");
  const togglePick = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));

  const remove = async (f: FileRow) => {
    if (!confirm(`Delete ${f.title || f.name}?`)) return;
    const r = await fetch(`/api/files/${f.id}`, { method: "DELETE" });
    if (!r.ok) { push("Something else is still using that file", "bad"); return; }
    load();
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return files.filter((f) => {
      const byKind = kind === "all" ? true
        : kind === "brand" ? f.brand === 1
        : kind === "video" ? isVideo(f)
        : f.kind === kind;
      const byFolder = folder === "" ? true : folder === "-" ? !f.folder : inFolder(f.folder, folder);
      if (!byFolder) return false;
      if (!byKind) return false;
      if (!needle) return true;
      return `${f.title || ""} ${f.name} ${f.tags || ""} ${f.kind} ${f.rights || ""}`.toLowerCase().includes(needle);
    });
  }, [files, kind, q, folder]);

  const pics = useMemo(() => shown.filter(isImage), [shown]);
  const viewItems = useMemo<ViewerItem[]>(() => pics.map((f) => ({
    id: f.id,
    src: fileUrl(f.id),
    title: f.title || f.name,
    subtitle: fmtDay(f.created_at),
    tags: [{ label: f.kind, tone: "info" }, ...(f.brand ? [{ label: "ours", tone: "ok" }] : [])],
    fields: [{ label: "Size", value: fmtSize(f.size) }, { label: "Type", value: f.mime }, ...(f.tags ? [{ label: "Tags", value: f.tags }] : [])],
  })), [pics]);

  const count = (k: string) => k === "all" ? files.length
    : k === "brand" ? files.filter((f) => f.brand === 1).length
    : k === "video" ? files.filter(isVideo).length
    : files.filter((f) => f.kind === k).length;

  const folders = useMemo(() => folderList(files, made), [files, made]);
  const unfiled = files.filter((f) => !f.folder).length;
  const inAFolder = folder !== "" && folder !== "-";
  const total = files.reduce((a, f) => a + f.size, 0);
  const videos = files.filter(isVideo).length;

  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h2>Library</h2>
          <p className="lede">
            Every picture and video Traction holds — {files.length} files, {fmtSize(total)}{videos ? `, ${videos} of them video` : ""}.
            Name them and tag them and they stay findable; mark the brand&apos;s own and they sit under <strong>Ours</strong>.
          </p>
        </div>
        <span className="actions">
          <input className="input" placeholder="Search name, tag or rights…" aria-label="Search the library" value={q} onChange={(e) => setQ(e.target.value)} style={{ minHeight: 38, width: 210 }} />
          <label className="btn primary">{busy ? "Uploading…" : "Add to the store"}<input type="file" accept="image/*,video/*" multiple hidden onChange={upload} disabled={busy} /></label>
        </span>
      </div>

      <Tabs tabs={KINDS.map((k) => ({ key: k.key, label: k.label, count: count(k.key) }))} active={kind} onPick={setKind} />

      {/* Folders. A file sits in one; nothing is copied, so moving is instant and safe. */}
      <div className="card lib-folders">
        <div className="body stack" style={{ gap: 10 }}>
          <div className="row tight wrap" style={{ justifyContent: "space-between" }}>
            <strong>Folders</strong>
            <span className="muted small">{folders.length ? `${folders.length} folder${folders.length === 1 ? "" : "s"} · ${unfiled} file${unfiled === 1 ? "" : "s"} not in a folder` : "No folders yet"}</span>
          </div>
          <div className="chips">
            <button type="button" className={`chip ${folder === "" ? "on" : ""}`} aria-pressed={folder === ""} onClick={() => setFolder("")}>All files ({files.length})</button>
            <button type="button" className={`chip ${folder === "-" ? "on" : ""}`} aria-pressed={folder === "-"} onClick={() => setFolder("-")}>Not in a folder ({unfiled})</button>
            {folders.map((f) => (
              <button key={f.path} type="button" className={`chip ${folder === f.path ? "on" : ""}`} aria-pressed={folder === f.path} title={f.path} onClick={() => setFolder(f.path)}>
                {f.depth ? f.path.split("/").join(" › ") : f.name} ({f.count})
              </button>
            ))}
          </div>
          <div className="row tight wrap">
            <input className="input" style={{ minHeight: 36, width: 240 }} value={name} onChange={(e) => setName(e.target.value)}
              placeholder={inAFolder ? "Name, for a new folder or a rename" : "New folder name"} aria-label="Folder name" />
            <button className="btn small" type="button" disabled={busy || !name.trim()} onClick={newFolder}>{inAFolder ? "New folder inside" : "New folder"}</button>
            {inAFolder ? <button className="btn small ghost" type="button" disabled={busy || !name.trim()} onClick={renameFolder}>Rename this folder</button> : null}
            {inAFolder ? <button className="btn small ghost" type="button" disabled={busy} onClick={removeFolder}>Remove this folder</button> : null}
            {unfiled ? <button className="btn small ghost" type="button" disabled={busy} onClick={sortAll} title="Puts every file that is in no folder where it most likely belongs: by competitor, by year, by kind. Files already in a folder are left alone.">Sort automatically</button> : null}
            <button className="btn small ghost" type="button" onClick={() => { setPicking(!picking); setPicked([]); }}>{picking ? "Stop picking" : "Pick files to move"}</button>
          </div>
          {picking ? (
            <div className="row tight wrap">
              <span className="small"><strong>{picked.length}</strong> picked</span>
              <button className="btn small ghost" type="button" onClick={() => setPicked(shown.map((f) => f.id))}>Pick all {shown.length} shown</button>
              <select className="select" style={{ minHeight: 36, width: 240 }} value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move to">
                <option value="">Out of any folder</option>
                {folders.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
                <option value="+">A new folder, named in the box above</option>
              </select>
              <button className="btn small primary" type="button" disabled={busy || !picked.length} onClick={movePicked}>Move {picked.length || ""}</button>
            </div>
          ) : null}
        </div>
      </div>

      {shown.length ? (
        <div className="grid-cards">
          {shown.map((f) => (
            <div key={f.id} className="card">
              <div className="thumb square" style={isImage(f) ? { cursor: "zoom-in" } : undefined}
                onClick={() => isImage(f) && setAt(pics.findIndex((x) => x.id === f.id))}>
                {isImage(f) ? <img src={fileUrl(f.id)} alt={f.title || f.name} />
                  : isVideo(f) ? <video className="asset-video" src={fileUrl(f.id)} preload="metadata" muted playsInline controls />
                  : <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--muted)" }}>{f.mime}</div>}
                <span className="tag">
                  {f.brand ? <Pill tone="ok">ours</Pill> : <Pill tone="info">{f.kind}</Pill>}
                </span>
              </div>
              <div className="body">
                <strong style={{ wordBreak: "break-word" }}>{f.title || f.name}</strong>
                <p>{fmtSize(f.size)} · {fmtDay(f.created_at)}{isVideo(f) ? " · video" : ""}</p>
                {f.folder ? <p className="muted small">In {f.folder.split("/").join(" › ")}</p> : null}
                {picking ? (
                  <label className="check" style={{ fontSize: 13 }}>
                    <input type="checkbox" checked={picked.includes(f.id)} onChange={() => togglePick(f.id)} />
                    <span>Pick this one</span>
                  </label>
                ) : null}
                {f.tags ? <div className="asset-tagline">{f.tags.split(",").map((t) => <span className="tag-chip" key={t}>{t.trim()}</span>)}</div> : null}
                {/* Six months on, a competitor's screenshot and our own photograph look the
                    same in a grid. This line is the only thing that tells them apart, so it
                    shows on the card rather than hiding behind an edit panel. */}
                {f.rights ? <p className="rights-line">{f.rights}</p> : null}
                <div className="row">
                  {isImage(f) ? <button className="btn small" type="button" onClick={() => setAt(pics.findIndex((x) => x.id === f.id))}>View</button> : null}
                  <button className="btn small ghost" type="button" onClick={() => setOpen(open === f.id ? null : f.id)}>{open === f.id ? "Done" : "Name it"}</button>
                  <button className="btn small ghost" type="button" onClick={() => downloadUrl(fileUrl(f.id), f.name)}>Download</button>
                </div>
                {open === f.id ? (
                  <div className="stack" style={{ gap: 7, marginTop: 8 }}>
                    <label className="field"><span>Title</span><Cell value={f.title || ""} onSave={(v) => patch(f.id, { title: v })} placeholder={f.name} /></label>
                    <label className="field"><span>Tags</span><Cell value={f.tags || ""} onSave={(v) => patch(f.id, { tags: v })} placeholder="bike, studio, festive" /></label>
                    <label className="field"><span>Folder</span><Cell value={f.folder || ""} onSave={(v) => patch(f.id, { folder: v })} placeholder="Shoots/Diwali 2026" /></label>
                    <label className="field">
                      <span>Rights</span>
                      <Cell value={f.rights || ""} onSave={(v) => patch(f.id, { rights: v })} placeholder="Ours, free to publish" />
                    </label>
                    <div className="row tight wrap">
                      {RIGHTS_PRESETS.map((r) => (
                        <button key={r} className="chip" type="button" onClick={() => patch(f.id, { rights: r })}>{r}</button>
                      ))}
                    </div>
                    <label className="check" style={{ fontSize: 13 }}>
                      <input type="checkbox" checked={f.brand === 1} onChange={(e) => patch(f.id, { brand: e.target.checked })} />
                      <span>One of ours</span>
                    </label>
                    <div className="actions">
                      <button className="btn small danger" type="button" onClick={() => remove(f)}>Delete</button>
                      {f.kind !== "upload" && f.kind !== "raw" ? <span className="muted small">also used by {f.kind === "product" ? "Studio" : f.kind === "inspiration" ? "Inspiration" : "the Wall"}</span> : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty title={q ? `Nothing matching "${q}"` : "Nothing here yet"} hint={q ? "Try a shorter word, or clear the search." : folder ? "No files here. Pick files and move them in, or choose another folder." : "Files added anywhere in Traction show up here. Add the brand's own with the button above."} />
      )}
      {at !== null ? <ImageViewer items={viewItems} index={at} onIndex={setAt} onClose={() => setAt(null)} eyebrow="Library" /> : null}
    </div>
  );
}
