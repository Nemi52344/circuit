# Moving Circuit to a server

Circuit runs on this laptop today. This is how to move it to a Linux server so it has a real
address, survives the laptop being closed, and stops competing for a disk that is down to
11 GB free.

**The database does not change.** SQLite stays, on the server's own disk. Turso goes on being
what it was built to be — a copy pushed every minute, so losing the server does not lose the
data. Making Turso the *live* database would mean rewriting 717 queries across 101 files,
because `better-sqlite3` is synchronous and a network database is not. Hosting does not
require it, so this does not do it.

Written and checked from Windows. Every Linux command below is untested on a real server —
read them before running them.

---

## Before you start

**Set up approvers.** Circuit can publish to an Instagram account with 4,841 followers, and
the sign-in is the only thing in front of that. On localhost that was defensible. With a public
address it is not. Settings → Sign-off, before this is reachable.

**Decide about the ChatGPT plan.** Codex is signed in here with your ChatGPT subscription. On
the server, `codex login --device-auth` carries that over. Whether your plan permits use from a
server is an account question I cannot answer for you — if it turns out restricted,
`codex login --with-api-key` works identically and bills per token instead.

**A server.** 2 vCPU, 4 GB RAM, 40 GB disk is comfortable — roughly ₹800–2,000/month. Ubuntu
24.04. Chrome is the memory-hungry part; 2 GB will swap when a poster renders.

---

## 1. Put the code on the server

```bash
sudo mkdir -p /opt/circuit && sudo chown "$USER" /opt/circuit
git clone <your repo> /opt/circuit      # or scp the folder across
cd /opt/circuit
```

If you copy rather than clone, leave out `node_modules` — `better-sqlite3` is a **native
module compiled for Windows**. It will not load on Linux and must be rebuilt there, which
`npm ci` does.

## 2. Install everything

```bash
bash deploy/setup.sh
```

Node 24, Chromium, ffmpeg, build tools, the Codex CLI, then `npm ci` and `npm run build`.
It signs nothing in and copies no data.

## 3. Sign in to ChatGPT

```bash
codex login --device-auth
codex login status          # expect: Logged in using ChatGPT
```

It prints a code and a URL. Open them on your laptop or phone and approve. No browser needed
on the server — this is the part I was wrong about earlier.

Without this, task triage, research, captions, ideas and the morning briefing all stop. Circuit
keeps running; it just gets quiet.

## 4. Bring your data across

**Stop Circuit here first.** SQLite in WAL mode is three files that must agree; copying them
from under a running server gives you a database that may be subtly behind or corrupt.

```powershell
schtasks /end /tn Circuit
```

Then copy — but not all of it. `data/` is 1.7 GB and most of that need not travel:

| folder | size | take it? |
|---|---|---|
| `circuit.db` + `accounts.db` (+ `-wal`, `-shm`) | ~265 MB | **yes** — this is everything |
| `product/`, `sources/`, `inbox/` | ~4 MB | yes, small and harmless |
| `uploads/` | 241 MB | **no** — a cache, rebuilt from the database on demand |
| `backups/` | 1 GB | **no** — old copies of what you are already carrying |

All 216 files, every image and video, are rows in `file_chunks` inside `circuit.db`. The
database really is the whole thing.

```bash
scp -r data/circuit.db data/circuit.db-wal data/circuit.db-shm \
       data/accounts.db data/accounts.db-wal data/accounts.db-shm \
       data/product data/sources data/inbox \
       user@server:/opt/circuit/data/
```

Migrations run by themselves on first start.

## 5. Start it

```bash
sudo useradd -r -m -d /home/circuit circuit
sudo chown -R circuit:circuit /opt/circuit /home/circuit
sudo cp deploy/circuit.service /etc/systemd/system/     # edit User/paths first
sudo systemctl daemon-reload
sudo systemctl enable --now circuit
journalctl -u circuit -f
```

Codex is signed in as *your* user, not `circuit`. Either run step 3 again as the service user
(`sudo -u circuit -H codex login --device-auth`) or copy `~/.codex` across and `chown` it.

## 6. HTTPS

Point a DNS A record at the server, then:

```bash
sudo apt-get install -y caddy
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile    # put your domain in it
sudo systemctl reload caddy
```

The long proxy timeouts in that file are deliberate: a ChatGPT answer can take four minutes and
a video edit longer, and a default timeout would cut them off mid-flight.

---

## Check it actually works

Not "the page loads" — the things that depend on this being a real machine:

```bash
curl -s localhost:3210/api/health | head -40
```

- **ChatGPT** — ok, not "not installed"
- **Background worker** — ok, checked just now
- **Bike photos** — 8. If 0, the database did not come across
- **Storage** — the new disk

Then, in the app: open the Library and see 155 images (proves `file_chunks` survived and the
uploads cache is rebuilding), make a poster (proves Chromium), and type a line into the Work
box and wait a minute (proves Codex, triage and the worker together).

## If it goes wrong

Nothing has been destroyed. The laptop still has everything.

```bash
sudo systemctl stop circuit            # on the server
schtasks /run /tn Circuit              # back on the laptop
```

Keep the laptop copy untouched for a week before you trust the server. Set up the Turso mirror
on the server as soon as it is live — it is still not configured, and a server you have no
backup of is worse than the laptop you did not back up either.

## What does not move

- **Sign-in sessions** — everyone signs in again. Expected.
- **Whisper** — the video studio's transcription needs `whisper-cli` and a model in
  `data/models/`. Everything else in the video studio works without it.
- **The Windows scheduled task** — replaced by systemd, which actually records why something
  died. The task did not, which is why the 17 November crash could not be explained.
