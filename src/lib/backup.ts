import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, getDb, getSetting, setSetting, now, isHomeBrand, currentBrand } from "@/lib/db";

/* A copy of everything, made by the app itself once a day: sqlite's own backup, safe while the
   app is writing. Since the files moved into the database, that one copy holds every picture,
   video and PDF as well — about half a gigabyte a day — so three days are kept here. The copy
   in Turso, a minute behind, is the one that survives this computer. */

export const BACKUP_DIR = path.join(DATA_DIR, "backups");
const KEEP = 3;

export type BackupRun = { at: string; file: string; db_bytes: number; pictures: number; seconds: number };

export function lastBackup(): BackupRun | null {
  try { return JSON.parse(getSetting("last_backup") || "null"); } catch { return null; }
}

export function backupDue(hours = 20) {
  const last = lastBackup();
  return !last || Date.now() - new Date(last.at).getTime() > hours * 3600000;
}

/* Each brand's copies carry its name, so two brands backing up in the same minute cannot
   overwrite each other and one brand's copies never push another's out of the last three. */
const backupPrefix = () => (isHomeBrand() ? "circuit" : `brand-${currentBrand().slug}`);

function prune() {
  /* BNC's copies keep the name they have always had; another brand's carry its own. Neither
     pattern can match a before-… safety copy. */
  const mine = isHomeBrand() ? /^circuit-\d{4}-\d{2}-\d{2}-\d{4}\.db$/ : new RegExp(`^${backupPrefix()}-\\d{4}-\\d{2}-\\d{2}-\\d{4}\\.db$`);
  const files = fs.readdirSync(BACKUP_DIR)
    .filter((f) => mine.test(f))
    .sort()
    .reverse();
  for (const old of files.slice(KEEP)) {
    for (const suffix of ["", "-shm", "-wal"]) {
      try { fs.rmSync(path.join(BACKUP_DIR, old + suffix), { force: true }); } catch { /* already gone */ }
    }
  }
}

export async function runBackup(): Promise<BackupRun> {
  const started = Date.now();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  const file = path.join(BACKUP_DIR, `${backupPrefix()}-${stamp}.db`);
  await getDb().backup(file);
  const pictures = (getDb().prepare("SELECT COUNT(*) n FROM files").get() as { n: number }).n;
  prune();
  const run: BackupRun = {
    at: now(),
    file,
    db_bytes: fs.statSync(file).size,
    pictures,
    seconds: Math.round((Date.now() - started) / 100) / 10,
  };
  setSetting("last_backup", JSON.stringify(run));
  return run;
}

/* A copy taken immediately before something that cannot be undone - emptying a month, clearing
   the work off every post. The daily backup may be twenty hours old, and twenty hours is a long
   way to fall back when the mistake was one click.

   Deliberately not named circuit-<date>.db, so prune() leaves it alone: these are kept until
   somebody removes them by hand, because the whole point is that they outlive the rotation.
   last_backup is not touched either - this is not the daily backup and must not make the health
   panel think one has happened. */
export async function safetyCopy(label: string): Promise<{ file: string; bytes: number }> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const safe = label.replace(/[^a-z0-9-]/gi, "-").slice(0, 40);
  const file = path.join(BACKUP_DIR, `before-${isHomeBrand() ? "" : `${currentBrand().slug}-`}${safe}-${stamp}.db`);
  await getDb().backup(file);
  return { file, bytes: fs.statSync(file).size };
}

export function backupList() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith(".db"))
    .map((f) => ({ name: f, bytes: fs.statSync(path.join(BACKUP_DIR, f)).size, at: fs.statSync(path.join(BACKUP_DIR, f)).mtime.toISOString() }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
