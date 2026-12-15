#!/usr/bin/env bash
# Prepares a fresh Ubuntu server to run Circuit.
#
# Installs the programs Circuit shells out to, builds it, and leaves it ready to start. It
# does NOT sign anything in and does NOT copy your data: both are yours to do, and both are
# described in deploy/README.md.
#
# Tested against Ubuntu 24.04 LTS. Run as a normal user with sudo, from the circuit folder:
#
#     bash deploy/setup.sh
#
set -euo pipefail

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

cd "$(dirname "$0")/.."
ROOT="$PWD"
say "Circuit will run from $ROOT"

# ---------------------------------------------------------------- system packages
say "Installing what Circuit shells out to"
sudo apt-get update -qq
# build-essential and python3 are not optional: better-sqlite3 is a native module and is
# compiled on this machine. A node_modules copied from another computer will not load.
sudo apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git \
  build-essential python3 \
  chromium-browser ffmpeg \
  || sudo apt-get install -y --no-install-recommends chromium ffmpeg

# ---------------------------------------------------------------- node
if ! have node || [ "$(node -pe 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  say "Installing Node 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
say "Node $(node -v), npm $(npm -v)"

# ---------------------------------------------------------------- codex (ChatGPT)
if ! have codex; then
  say "Installing the Codex CLI"
  sudo npm install -g @openai/codex
fi
say "Codex at $(command -v codex)"

# ---------------------------------------------------------------- the browser
CHROME="$(command -v chromium || command -v chromium-browser || command -v google-chrome-stable || true)"
if [ -z "$CHROME" ]; then
  echo "No browser found. Posters, the briefing PDF and exports will not run." >&2
else
  say "Browser at $CHROME"
fi

# ---------------------------------------------------------------- build
say "Installing packages (better-sqlite3 compiles here, this takes a few minutes)"
npm ci

say "Building"
npm run build

# ---------------------------------------------------------------- the environment file
ENV_FILE="$ROOT/.env.local"
if [ ! -f "$ENV_FILE" ]; then
  say "Writing $ENV_FILE"
  cat > "$ENV_FILE" <<EOF
PORT=3210
# Where the browser is. Set explicitly so Circuit never has to guess on this machine.
CHROME_PATH=$CHROME
EOF
else
  say "$ENV_FILE already exists, left alone"
fi

# ---------------------------------------------------------------- what is still missing
say "What this script did NOT do"
cat <<'EOF'
  1. Sign in to ChatGPT.   codex login --device-auth
                           then: codex login status
  2. Bring your data.      data/ from the old machine - see deploy/README.md
  3. Start it.             sudo cp deploy/circuit.service /etc/systemd/system/
                           (edit the paths and user in it first)
                           sudo systemctl daemon-reload && sudo systemctl enable --now circuit
  4. Put HTTPS in front.   deploy/Caddyfile

Nothing is serving yet. That is deliberate: Circuit can publish to a live Instagram
account, so it should not be reachable before you have signed in and checked it.
EOF
