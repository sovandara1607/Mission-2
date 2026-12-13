# CS495 Mission 2 — 6-Server DigitalOcean Deployment Instruction

Complete step-by-step guide to deploying **CS495 Mission 2 (Distributed File Sync — One-Direction Only)** across **6 Ubuntu 24.04 LTS DigitalOcean Droplets** using cross-compiled static Go binaries, PostgreSQL 16, Next.js standalone, and `systemd`.

---

## Architecture & Server Inventory

```text
User ──▶ [Server #1: Web-App GUI (:3000)]
                │
                ▼
         [Server #5: Central Service - Golang (:8080)] ──▶ [Server #6: PostgreSQL DB (:5432)]
                │                                           (URLs, file structure, RBAC, versions, cron, logs)
                ├── Storing ───────────▶ [Server #2: Main Storage (:8002)]
                ├── Background Sync ───▶ [Server #3: Standby Storage - Backup #1 (:8003)]
                └── Archived Replic ───▶ [Server #4: Archived Storage - Backup #2 (:8004)] (.versions/)
```

> **Note:** Unlike Mission 1 (`rsync` over SSH), Mission 2 syncs files and folders **over HTTP** from **Server #5** (`central-service`) to **Servers #2, #3, and #4** (`storage-node`), so no passwordless SSH setup between droplets is required.

| Server # | Role / Service | Port | Binary / Runtime | Recommended Droplet | UFW Open Ports | `systemd` Unit |
|---|---|---|---|---|---|---|
| **Server #1** | Web-App GUI | `3000` | Next.js 15 standalone (Node.js 22) | 1 vCPU / 1–2 GB RAM | `22`, `3000` | `filesync-webapp.service` |
| **Server #2** | Main Storage | `8002` | `storage-node` (`NODE_ROLE=main`) | 1 vCPU / 1 GB RAM | `22`, `8002` | `filesync-storage.service` |
| **Server #3** | Standby Storage (Backup #1) | `8003` | `storage-node` (`NODE_ROLE=standby`) | 1 vCPU / 1 GB RAM | `22`, `8003` | `filesync-storage.service` |
| **Server #4** | Archived Storage (Backup #2) | `8004` | `storage-node` (`NODE_ROLE=archived`) | 1 vCPU / 1 GB RAM | `22`, `8004` | `filesync-storage.service` |
| **Server #5** | Central Distributed Service | `8080` | `central-service` (`robfig/cron/v3`) | 1 vCPU / 1 GB RAM | `22`, `8080` | `filesync-central.service` |
| **Server #6** | Database Server | `5432` | PostgreSQL 16 | 1 vCPU / 1 GB RAM | `22`, `5432` (from Server #5 only) | `postgresql.service` |

> **DigitalOcean VPC Tip:** If all 6 droplets are in the same region and VPC, you can use each droplet's **private VPC IP** for `DATABASE_URL` and `MAIN_INTERNAL_URL` / `STANDBY_INTERNAL_URL` / `ARCHIVED_INTERNAL_URL` on Server #5, while keeping the **public IP** for `*_PUBLIC_URL` and `CENTRAL_API_URL`. The commands below use public IPs so everything works out of the box even across regions.

---

## Docker vs. Native (`systemd`) on DigitalOcean

Choose the deployment mode that fits your droplet plan:

| Setup | Recommendation | Why |
|---|---|---|
| **6 small droplets (1 vCPU / 1 GB RAM each)** | **Native (`systemd` + static binaries)** | Zero Docker daemon RAM/CPU overhead, fast `scp` binary uploads or `git pull`, direct inspection of `/var/lib/filesync/*` and `journalctl` logs. |
| **1 single droplet (2 GB+ RAM)** | **Docker (`docker compose`)** | One `docker compose up -d --build` command runs all 6 services cleanly isolated on one machine (Step 8). |
| **6 larger droplets (2 GB+ RAM each)** | **Docker (`git pull` + `docker build --target`)** | Reproducible container builds on every droplet without installing Go or Node toolchains directly on the host (Step 8). |

---

## Prerequisites & Environment Variables

### 1. Local Machine Prerequisites
- Go toolchain installed (matching `go.mod` `1.26.5` or compatible)
- `make`, `ssh`, `scp`, `rsync`, and `curl`
- Your SSH public key (attached when creating all 6 DigitalOcean droplets):
  ```bash
  cat ~/.ssh/id_ed25519.pub
  ```

### 2. Create 6 Droplets on DigitalOcean
Create 6 **Ubuntu 24.04 (LTS) x64** droplets in DigitalOcean with your SSH key attached, e.g.:
1. `mission2-webapp` (Server #1)
2. `mission2-storage-main` (Server #2)
3. `mission2-storage-standby` (Server #3)
4. `mission2-storage-archived` (Server #4)
5. `mission2-central-service` (Server #5)
6. `mission2-postgres-db` (Server #6)

### 3. Export Cluster Variables in Your Local Terminal
Keep one local terminal open in `/Users/dara/development/CS495/Mission 2` and export the 6 droplet IPs and secrets (replace the placeholder IPs and credentials with your real values):

```bash
cd "/Users/dara/development/CS495/Mission 2"

export SERVER1_IP="<SERVER1_WEBAPP_IP>"
export SERVER2_IP="<SERVER2_MAIN_IP>"
export SERVER3_IP="<SERVER3_STANDBY_IP>"
export SERVER4_IP="<SERVER4_ARCHIVED_IP>"
export SERVER5_IP="<SERVER5_CENTRAL_IP>"
export SERVER6_IP="<SERVER6_POSTGRES_IP>"

export DB_PASSWORD="<STRONG_POSTGRES_PASSWORD>"
export AUTH_SECRET="<RANDOM_HMAC_SECRET>"
export INTERNAL_TOKEN="<RANDOM_INTERNAL_NODE_TOKEN>"
```

Verify SSH access to all 6 droplets before deploying:

```bash
for ip in "$SERVER1_IP" "$SERVER2_IP" "$SERVER3_IP" "$SERVER4_IP" "$SERVER5_IP" "$SERVER6_IP"; do
  echo "Checking SSH -> $ip"
  ssh -o StrictHostKeyChecking=accept-new root@"$ip" "hostname && lsb_release -ds"
done
```

---

## Step 1 — Build Linux AMD64 Go Binaries Locally

Cross-compile static Linux AMD64 binaries (`CGO_ENABLED=0 GOOS=linux GOARCH=amd64`) using the `Makefile`:

```bash
make build-linux
ls -lh bin/linux/
```

Expected artifacts:
- `bin/linux/storage-node`
- `bin/linux/central-service`

---

## Step 2 — Provision Server #6 (PostgreSQL 16 Database — `:5432`)

Server #6 hosts PostgreSQL (`filesync_db`), storing storage server URLs, departments, users, folder permissions, file metadata, version records, cron schedules, and audit logs.

### 2.1 Install PostgreSQL and Create `filesync_db`

```bash
ssh root@"$SERVER6_IP" bash -s -- "$DB_PASSWORD" "$SERVER5_IP" <<'EOF'
set -euo pipefail
DB_PASSWORD="$1"
SERVER5_IP="$2"

apt-get update -y
apt-get install -y postgresql postgresql-contrib ufw

systemctl enable --now postgresql

# Set postgres password and create filesync_db
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
ALTER USER postgres WITH PASSWORD '${DB_PASSWORD}';
SELECT 'CREATE DATABASE filesync_db'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'filesync_db')\gexec
SQL

# Allow remote TCP connections
PG_VER="$(ls /etc/postgresql | head -n 1)"
PG_CONF="/etc/postgresql/${PG_VER}/main/postgresql.conf"
PG_HBA="/etc/postgresql/${PG_VER}/main/pg_hba.conf"

sed -i "s/^#\?listen_addresses\s*=.*/listen_addresses = '*'/" "$PG_CONF"

if ! grep -q "filesync_db" "$PG_HBA"; then
  echo "host    filesync_db     postgres        ${SERVER5_IP}/32          scram-sha-256" >> "$PG_HBA"
fi

systemctl restart postgresql

# Firewall: SSH + PostgreSQL restricted to Server #5 only
ufw allow OpenSSH
ufw allow from "${SERVER5_IP}" to any port 5432 proto tcp
ufw --force enable

pg_isready -h localhost -p 5432 -d filesync_db
EOF
```

---

## Step 3 — Deploy Servers #2, #3, #4 (Storage Nodes — `:8002`, `:8003`, `:8004`)

Each storage server runs the `storage-node` binary as a `systemd` service (`filesync-storage.service`):
- **Server #2 (`main`)** on port `8002`, data directory `/var/lib/filesync/main`
- **Server #3 (`standby`)** on port `8003`, data directory `/var/lib/filesync/standby`
- **Server #4 (`archived`)** on port `8004`, data directory `/var/lib/filesync/archived` (stores immutable snapshots under `/var/lib/filesync/archived/.versions/`)

### 3.1 Deploy Server #2 — Main Storage (`:8002`)

```bash
scp bin/linux/storage-node root@"$SERVER2_IP":/usr/local/bin/storage-node

ssh root@"$SERVER2_IP" bash -s -- "$SERVER2_IP" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
SERVER2_IP="$1"
INTERNAL_TOKEN="$2"

chmod +x /usr/local/bin/storage-node
mkdir -p /var/lib/filesync/main

cat >/etc/systemd/system/filesync-storage.service <<UNIT
[Unit]
Description=CS495 Mission 2 - Main Storage Server (#2)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Environment="NODE_ID=main"
Environment="NODE_NAME=Main Storage Server (#2)"
Environment="NODE_ROLE=main"
Environment="PORT=8002"
Environment="DATA_DIR=/var/lib/filesync/main"
Environment="PUBLIC_URL=http://${SERVER2_IP}:8002"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
ExecStart=/usr/local/bin/storage-node
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH
ufw allow 8002/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now filesync-storage.service
sleep 2
curl -fsS http://127.0.0.1:8002/health
EOF
```

### 3.2 Deploy Server #3 — Standby Storage (`:8003`)

```bash
scp bin/linux/storage-node root@"$SERVER3_IP":/usr/local/bin/storage-node

ssh root@"$SERVER3_IP" bash -s -- "$SERVER3_IP" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
SERVER3_IP="$1"
INTERNAL_TOKEN="$2"

chmod +x /usr/local/bin/storage-node
mkdir -p /var/lib/filesync/standby

cat >/etc/systemd/system/filesync-storage.service <<UNIT
[Unit]
Description=CS495 Mission 2 - Standby Storage Server (#3)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Environment="NODE_ID=standby"
Environment="NODE_NAME=Standby Storage Server (#3)"
Environment="NODE_ROLE=standby"
Environment="PORT=8003"
Environment="DATA_DIR=/var/lib/filesync/standby"
Environment="PUBLIC_URL=http://${SERVER3_IP}:8003"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
ExecStart=/usr/local/bin/storage-node
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH
ufw allow 8003/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now filesync-storage.service
sleep 2
curl -fsS http://127.0.0.1:8003/health
EOF
```

### 3.3 Deploy Server #4 — Archived Storage (`:8004`)

```bash
scp bin/linux/storage-node root@"$SERVER4_IP":/usr/local/bin/storage-node

ssh root@"$SERVER4_IP" bash -s -- "$SERVER4_IP" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
SERVER4_IP="$1"
INTERNAL_TOKEN="$2"

chmod +x /usr/local/bin/storage-node
mkdir -p /var/lib/filesync/archived

cat >/etc/systemd/system/filesync-storage.service <<UNIT
[Unit]
Description=CS495 Mission 2 - Archived Storage Server (#4)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Environment="NODE_ID=archived"
Environment="NODE_NAME=Archived Storage Server (#4)"
Environment="NODE_ROLE=archived"
Environment="PORT=8004"
Environment="DATA_DIR=/var/lib/filesync/archived"
Environment="PUBLIC_URL=http://${SERVER4_IP}:8004"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
ExecStart=/usr/local/bin/storage-node
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH
ufw allow 8004/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now filesync-storage.service
sleep 2
curl -fsS http://127.0.0.1:8004/health
EOF
```

> **Security Tip:** Since browser downloads proxy through Server #5 (`/api/files/{id}/download`), you can tighten storage node firewalls on Servers #2, #3, and #4 using `ufw allow from "${SERVER5_IP}" to any port 8002 proto tcp` (and `8003`/`8004`) so only Server #5 can reach the storage nodes directly.

---

## Step 4 — Deploy Server #5 (Central Distributed Service — `:8080`)

On startup, `central-service` automatically:
1. Connects to PostgreSQL on Server #6 and runs `Migrate()` to create all tables idempotently.
2. Runs `Seed()` to register Storage Servers #2, #3, and #4, seed departments (`Engineering`, `Finance`, `HR`, `Operations`), seed demo users (`admin`, `alice`, `bob`), and seed two `robfig/cron/v3` schedules (`*/5 * * * *` Standby Mirror and `*/10 * * * *` Archived Replication).
3. Starts the HTTP API on `:8080` (with CORS enabled for `*`).

```bash
scp bin/linux/central-service root@"$SERVER5_IP":/usr/local/bin/central-service

ssh root@"$SERVER5_IP" bash -s -- \
  "$SERVER2_IP" "$SERVER3_IP" "$SERVER4_IP" "$SERVER6_IP" "$DB_PASSWORD" "$AUTH_SECRET" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
SERVER2_IP="$1"
SERVER3_IP="$2"
SERVER4_IP="$3"
SERVER6_IP="$4"
DB_PASSWORD="$5"
AUTH_SECRET="$6"
INTERNAL_TOKEN="$7"

chmod +x /usr/local/bin/central-service

cat >/etc/systemd/system/filesync-central.service <<UNIT
[Unit]
Description=CS495 Mission 2 - Central Distributed Service (#5)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
Environment="PORT=8080"
Environment="DATABASE_URL=postgres://postgres:${DB_PASSWORD}@${SERVER6_IP}:5432/filesync_db?sslmode=disable"
Environment="AUTH_SECRET=${AUTH_SECRET}"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
Environment="MAIN_INTERNAL_URL=http://${SERVER2_IP}:8002"
Environment="MAIN_PUBLIC_URL=http://${SERVER2_IP}:8002"
Environment="STANDBY_INTERNAL_URL=http://${SERVER3_IP}:8003"
Environment="STANDBY_PUBLIC_URL=http://${SERVER3_IP}:8003"
Environment="ARCHIVED_INTERNAL_URL=http://${SERVER4_IP}:8004"
Environment="ARCHIVED_PUBLIC_URL=http://${SERVER4_IP}:8004"
ExecStart=/usr/local/bin/central-service
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH
ufw allow 8080/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now filesync-central.service
sleep 3
journalctl -u filesync-central.service -n 20 --no-pager
curl -fsS http://127.0.0.1:8080/health
EOF
```

---

## Step 5 — Deploy Server #1 (Web-App GUI — Next.js Standalone — `:3000`)

The Next.js frontend uses `output: "standalone"` and dynamically resolves the Central API URL at runtime via `/api/config` (`CENTRAL_API_URL` / `NEXT_PUBLIC_CENTRAL_API_URL`).

### 5.1 Pull or Sync `web/` Source to Server #1

Choose **one** method:

**Option A — `git clone` / `git pull` from GitHub (recommended):**
```bash
ssh root@"$SERVER1_IP" "mkdir -p /opt && cd /opt && if [ -d syncdrive/.git ]; then cd syncdrive && git pull; else git clone <YOUR_GITHUB_REPO_URL> syncdrive; fi"
```
*(If cloning a full repo into `/opt/syncdrive`, set `cd /opt/syncdrive/web` and `WorkingDirectory=/opt/syncdrive/web/.next/standalone` in Step 5.2, or symlink `/opt/filesync-web -> /opt/syncdrive/web` via `ln -sfn /opt/syncdrive/web /opt/filesync-web`.)*

**Option B — `rsync` directly from your Mac (no GitHub needed on the droplet):**
```bash
rsync -avz --delete \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.DS_Store' \
  web/ root@"$SERVER1_IP":/opt/filesync-web/
```

### 5.2 Install Node.js 22, Build Standalone Bundle, and Start `systemd` Service

> **1 GB Droplet Tip:** If Server #1 has only 1 GB RAM, the script below creates a 2 GB `/swapfile` (if none exists) so `next build` does not run out of memory.

```bash
ssh root@"$SERVER1_IP" bash -s -- "$SERVER5_IP" <<'EOF'
set -euo pipefail
SERVER5_IP="$1"

# Ensure 2 GB swap exists on low-RAM droplets for npm ci / next build
if [ ! -f /swapfile ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw

# Install Node.js 22 LTS if missing or older
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed -E 's/v([0-9]+).*/\1/')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

cd /opt/filesync-web
npm ci
NEXT_PUBLIC_CENTRAL_API_URL="http://${SERVER5_IP}:8080" npm run build
cp -R public .next/standalone/public
mkdir -p .next/standalone/.next
cp -R .next/static .next/standalone/.next/static

cat >/etc/systemd/system/filesync-webapp.service <<UNIT
[Unit]
Description=CS495 Mission 2 - Web-App GUI (#1)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/filesync-web/.next/standalone
Environment="NODE_ENV=production"
Environment="PORT=3000"
Environment="HOSTNAME=0.0.0.0"
Environment="CENTRAL_API_URL=http://${SERVER5_IP}:8080"
Environment="NEXT_PUBLIC_CENTRAL_API_URL=http://${SERVER5_IP}:8080"
ExecStart=/usr/bin/node /opt/filesync-web/.next/standalone/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

ufw allow OpenSSH
ufw allow 3000/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now filesync-webapp.service
sleep 3
curl -fsS http://127.0.0.1:3000/api/health
echo ""
curl -fsS http://127.0.0.1:3000/api/config
EOF
```

---

## Step 6 — End-to-End Verification & Test Cases #1–#4

### 6.1 Verify All 6 Servers From Your Local Machine

```bash
echo "=== #1 Web-App GUI ==="      && curl -fsS "http://${SERVER1_IP}:3000/api/health" && echo ""
echo "=== #1 Config ==="           && curl -fsS "http://${SERVER1_IP}:3000/api/config" && echo ""
echo "=== #5 Central Service ==="  && curl -fsS "http://${SERVER5_IP}:8080/health"     && echo ""
echo "=== #2 Main Storage ==="     && curl -fsS "http://${SERVER2_IP}:8002/health"     && echo ""
echo "=== #3 Standby Storage ==="  && curl -fsS "http://${SERVER3_IP}:8003/health"     && echo ""
echo "=== #4 Archived Storage ===" && curl -fsS "http://${SERVER4_IP}:8004/health"     && echo ""
echo "=== #6 PostgreSQL DB ==="    && ssh root@"$SERVER6_IP" "pg_isready -h localhost -p 5432 -d filesync_db"
```

### 6.2 Open the Web-App & Verify RBAC Roles

Open **`http://<SERVER1_IP>:3000`** in your browser.

| Username | Password | Role | Department | UI & API Scope |
|---|---|---|---|---|
| `admin` | `admin123` | `admin` | `Engineering` | Full system access: `Recents`, `Shared` (Permissions & Users), `Sync Center`, `My Drive`, `Archives & Trash`, `Storage`, `Servers`, global `Sync`, folder creation, cron schedules |
| `alice` | `alice123` | `user` | `Engineering` | Restricted workspace: `Recents`, `Shared`, `My Drive`, and scoped `Archives & Trash` for folders assigned to `Engineering` or `alice`; `Sync Center`, `Storage`, `Servers`, and global `Sync` are hidden and return `403` on API calls |
| `bob` | `bob123` | `user` | `Finance` | Restricted workspace: only folders/files assigned to `Finance` or `bob` (cannot see `Engineering` files or any admin infrastructure endpoints) |

Verify strict RBAC enforcement against Server #5 from your local machine:
```bash
BOB_TOK=$(curl -fsS -X POST "http://${SERVER5_IP}:8080/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"bob","password":"bob123"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

for ep in "/api/nodes/trees" "/api/logs" "/api/schedules" "/api/departments"; do
  echo -n "GET $ep as bob -> HTTP "
  curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer ${BOB_TOK}" "http://${SERVER5_IP}:8080${ep}"
done
# All four should return 403
```

### 6.3 Verify Test Cases #1–#4 Across the 6 Droplets

1. **Test Case #1 — Create `"Private folder"` (RBAC + Multi-Node Folder Creation):**
   - Sign in as `admin`, click **New folder** (top toolbar), enter `Private folder`, assign department `Engineering`, and create.
   - Verify `alice` can see `Private folder` while `bob` cannot.
   - Verify the physical folder exists on Servers #2, #3, and #4:
     ```bash
     ssh root@"$SERVER2_IP" "ls -la /var/lib/filesync/main"
     ssh root@"$SERVER3_IP" "ls -la /var/lib/filesync/standby"
     ssh root@"$SERVER4_IP" "ls -la /var/lib/filesync/archived"
     ```
2. **Test Case #2 — Upload / Create Files + Manual Sync Versioning:**
   - Open `Private folder` and upload or create a file. Uploads initially write to **Server #2 (`Main`)** only (`Pending sync` until synced).
   - As `admin`, click **Sync** in the top bar (or inside **Sync Center**) to replicate across **Server #3 (`Standby`)** and **Server #4 (`Archived`)** and create version `v1` in `.versions/`. Re-uploading the same filename and syncing increments to `v2`, `v3`, etc.
   - Verify active files and `.versions/` snapshots across droplets:
     ```bash
     ssh root@"$SERVER2_IP" "find /var/lib/filesync/main -maxdepth 3"
     ssh root@"$SERVER3_IP" "find /var/lib/filesync/standby -maxdepth 3"
     ssh root@"$SERVER4_IP" "find /var/lib/filesync/archived -maxdepth 4"
     ```
3. **Test Case #3 — Delete File (Removed from Main & Standby, Preserved on Archived):**
   - Delete a file in the Web-App (or move to Trash).
   - Confirm it is removed from `/var/lib/filesync/main` and `/var/lib/filesync/standby`, while `/var/lib/filesync/archived` retains the archived copy and `.versions/` history (restorable from **Archives & Trash** -> **Trash**).
4. **Test Case #4 — Click `"Sync"` (One-Direction Full Sync):**
   - As `admin`, click **Sync** in the top bar (or **Sync Center** tab) to trigger `full_sync` from Server #2 (`Main`) → Server #3 (`Standby`) and Server #4 (`Archived`).
   - Verify active trees match across all 3 storage nodes (`GET /storage/tree`):
     ```bash
     curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER2_IP}:8002/storage/tree"
     curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER3_IP}:8003/storage/tree"
     curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER4_IP}:8004/storage/tree"
     ```

---

## Step 7 — Operations, Redeployment & Troubleshooting

### Service Logs & Control

```bash
# View live logs on any droplet
ssh root@"$SERVER5_IP" "journalctl -u filesync-central.service -f"
ssh root@"$SERVER1_IP" "journalctl -u filesync-webapp.service -f"
ssh root@"$SERVER2_IP" "journalctl -u filesync-storage.service -f"

# Restart a service
ssh root@"$SERVER5_IP" "systemctl restart filesync-central.service"
```

### Redeploying Code Changes

- **Option A — `git pull` on droplets (if deploying from GitHub):**
  - **On Server #5 (`central-service`) / Servers #2–#4 (`storage-node`)** with Go installed, or build locally and `scp` as in Option B.
  - **On Server #1 (`web/`)**: `ssh root@"$SERVER1_IP" "cd /opt/syncdrive && git pull && cd web && npm ci && npm run build && cp -R public .next/standalone/public && mkdir -p .next/standalone/.next && cp -R .next/static .next/standalone/.next/static && systemctl restart filesync-webapp.service"`.
- **Option B — Cross-compile locally + `scp`/`rsync`:**
  - **Go services (`central-service` or `storage-node`):**
    1. Run `make build-linux` locally.
    2. Stop the target `systemd` service, `scp` the new binary over `/usr/local/bin/...`, and `systemctl start ...`:
       ```bash
       ssh root@"$SERVER5_IP" "systemctl stop filesync-central.service"
       scp bin/linux/central-service root@"$SERVER5_IP":/usr/local/bin/central-service
       ssh root@"$SERVER5_IP" "systemctl start filesync-central.service"
       ```
  - **Web-App (`web/`):**
    1. Run the `rsync` command from Step 5.1.
    2. Re-run `npm ci`, `npm run build`, copy `public` and `.next/static` into `.next/standalone/`, and `systemctl restart filesync-webapp.service`.

---

## Step 8 — Alternative: Docker Deployment (Single Droplet or 2 GB+ Droplets)

If you use Docker (`curl -fsSL https://get.docker.com | sh`) instead of native `systemd`:

1. **All-in-One on 1 Droplet (2 GB+ RAM):**
   ```bash
   git clone <YOUR_GITHUB_REPO_URL> /opt/syncdrive && cd /opt/syncdrive
   cp .env.example .env
   # Edit .env: set PUBLIC_HOST=<DROPLET_PUBLIC_IP> and strong POSTGRES_PASSWORD / AUTH_SECRET / INTERNAL_TOKEN
   docker compose up -d --build
   ```
2. **Distributed Across 6 Droplets (2 GB+ RAM each, `git pull` updates):**
   Clone `/opt/syncdrive` on Droplets #1–#5 (Droplet #6 uses `postgres:16-alpine` directly), then build and run the matching `Dockerfile` target:
   - `#2`, `#3`, `#4`: `git pull && docker build --target storage-node -t syncdrive-storage .` (run with `NODE_ID`, `NODE_ROLE`, `PORT`, `DATA_DIR`, `PUBLIC_URL`, `INTERNAL_TOKEN`, `-v storage-*-data:/data/*`)
   - `#5`: `git pull && docker build --target central-service -t syncdrive-central .` (run with `PORT=8080`, `DATABASE_URL`, `MAIN/STANDBY/ARCHIVED_*_URL`, `AUTH_SECRET`, `INTERNAL_TOKEN`)
   - `#1`: `git pull && docker build --target webapp -t syncdrive-webapp .` (run with `PORT=3000`, `CENTRAL_API_URL`, `NEXT_PUBLIC_CENTRAL_API_URL`)
   - `#6`: `docker run -d --name filesync-postgres -p 5432:5432 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=<DB_PASSWORD> -e POSTGRES_DB=filesync_db -v pg-data:/var/lib/postgresql/data postgres:16-alpine`

### Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| `filesync-central.service` exits with `connect postgres after retries` | `postgresql.conf`, `pg_hba.conf`, or `ufw` blocking Server #5 | Check `ufw status` on Server #6, ensure `${SERVER5_IP}/32` is in `pg_hba.conf`, and verify `DB_PASSWORD` matches `DATABASE_URL`. |
| Web-App loads at `:3000` but login/API fails (`Failed to fetch` / `localhost:8080`) | `CENTRAL_API_URL` missing or pointing to `localhost` | Check `curl http://${SERVER1_IP}:3000/api/config` — it must return `http://<SERVER5_IP>:8080`. Update `/etc/systemd/system/filesync-webapp.service` and restart. |
| `npm run build` gets `Killed` on Server #1 | Out of memory on 1 GB droplet | Verify swap is active (`swapon --show`) or add a 2 GB swapfile as shown in Step 5.2. |
| Storage node shows offline in Cluster tab | Port `8002`/`8003`/`8004` blocked or wrong IP in env | Test `curl http://<NODE_IP>:<PORT>/health` from Server #5 (`ssh root@"$SERVER5_IP" "curl -fsS http://${SERVER2_IP}:8002/health"`). |
| File download link fails in browser | `*_PUBLIC_URL` on Server #5 set to internal/private unreachable IP | Ensure `MAIN_PUBLIC_URL`, `STANDBY_PUBLIC_URL`, and `ARCHIVED_PUBLIC_URL` use browser-reachable IPs (`SERVER2_IP`, `SERVER3_IP`, `SERVER4_IP`), though downloads proxy through Server #5 `/api/files/{id}/download`. |
