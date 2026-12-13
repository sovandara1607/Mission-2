# CS495 Mission 2 — SyncDrive Complete DigitalOcean Deployment & Test Guide

Complete all-in-one guide to hosting **SyncDrive (Distributed File Sync — One-Direction Only)** on **DigitalOcean** and demonstrating **RBAC + Test Cases #1–#4**.

---

## Architecture & Choosing Your Setup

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

> **Note:** Mission 2 syncs files and folders **over HTTP** from **Server #5** (`central-service`) to **Servers #2, #3, and #4** (`storage-node`), so no passwordless SSH setup between servers is required.

| Server # | Role / Service | Port | Binary / Runtime | 6-Droplet `systemd` Unit | UFW Open Ports |
|---|---|---|---|---|---|
| **Server #1** | Web-App GUI | `3000` | Next.js 15 standalone (Node.js 22) | `filesync-webapp.service` | `22`, `3000` |
| **Server #2** | Main Storage | `8002` | `storage-node` (`NODE_ROLE=main`) | `filesync-storage.service` | `22`, `8002` |
| **Server #3** | Standby Storage (Backup #1) | `8003` | `storage-node` (`NODE_ROLE=standby`) | `filesync-storage.service` | `22`, `8003` |
| **Server #4** | Archived Storage (Backup #2) | `8004` | `storage-node` (`NODE_ROLE=archived`) | `filesync-storage.service` | `22`, `8004` |
| **Server #5** | Central Distributed Service | `8080` | `central-service` (`robfig/cron/v3`) | `filesync-central.service` | `22`, `8080` |
| **Server #6** | Database Server | `5432` | PostgreSQL 16 | `postgresql.service` | `22`, `5432` (Server #5 only) |

### Docker vs. Native (`systemd`): Which Option Should You Use?

| Option | Droplets Needed | Recommendation | Why |
|---|---|---|---|
| **Option 1: All-in-One Docker** | **1 Droplet** (`2 GB RAM / 1 vCPU`, `$12/mo`) | **Best for beginners / fast demo (~5 min)** | One `docker compose up -d --build` command runs all 6 separate server containers (`#1`–`#6`). Requires **2 GB+ RAM** for container builds. |
| **Option 2: True 6-Droplet Native** | **6 Droplets** (`1 GB RAM / 1 vCPU` each, `$6/mo` × 6) | **Best for 6 separate 1 GB droplets (~15 min)** | Uses **static Go binaries + `systemd`** with zero Docker RAM overhead, instant `scp` binary updates, and direct `/var/lib/filesync/*` folder checks. |
| **Option 3: 6-Droplet Docker** | **6 Droplets** (`2 GB RAM` each) | Only if you want Docker on 6 larger VMs | Uses `git pull` + `docker build --target ...` per droplet (see Operations section at bottom). |

> **DigitalOcean VPC Tip:** If multiple droplets share the same region and VPC, you can put each droplet's **private VPC IP** in `DATABASE_URL` and `MAIN_INTERNAL_URL` / `STANDBY_INTERNAL_URL` / `ARCHIVED_INTERNAL_URL` on Server #5, while keeping the **public IP** for `*_PUBLIC_URL` and `CENTRAL_API_URL`.

---

## Option 1 — Beginner Fast Start: 1 Droplet with Docker Compose (2 GB RAM)

### 1.1 Create 1 Droplet on DigitalOcean
1. Sign in to [DigitalOcean](https://cloud.digitalocean.com/) → **Create** → **Droplets**.
2. **Region:** Singapore (or closest to you).
3. **Image:** **Ubuntu 24.04 (LTS) x64**.
4. **Size:** Basic → Regular → **2 GB RAM / 1 vCPU** (`$12/mo`).
5. **Authentication:** Attach your SSH public key (`cat ~/.ssh/id_ed25519.pub` on your Mac) or set a password.
6. Click **Create Droplet** and copy its **IPv4 address** (`<DROPLET_IP>`).

### 1.2 Push Your Project to a Private GitHub Repo (from your Mac)
Create an empty **Private** repository on GitHub (do **not** initialize with README or `.gitignore`), then run:

```bash
cd "/Users/dara/development/CS495/Mission 2"
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### 1.3 SSH In, Configure `.env`, and Launch All 6 Containers
```bash
ssh root@<DROPLET_IP>
```

Inside the droplet:

```bash
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Clone from GitHub (for a Private repo, enter your GitHub username + Personal Access Token)
git clone https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git /opt/syncdrive
cd /opt/syncdrive

# 3. Create .env (replace <DROPLET_IP> and passwords with strong values)
cat >.env <<'EOF'
PUBLIC_SCHEME=http
PUBLIC_HOST=<DROPLET_IP>
POSTGRES_USER=postgres
POSTGRES_PASSWORD=MyStrongDbPassword123
POSTGRES_DB=filesync_db
AUTH_SECRET=MyRandomJwtSecret123456
INTERNAL_TOKEN=MyRandomNodeToken123456
EOF

# 4. Open firewall ports
ufw allow OpenSSH
ufw allow 3000/tcp
ufw allow 8080/tcp
ufw allow 8002:8004/tcp
ufw --force enable

# 5. Build and start all 6 containers
docker compose up -d --build
```

Verify all 6 containers are healthy/running:

```bash
docker compose ps
```

Open **`http://<DROPLET_IP>:3000`** in your browser, then jump to the **Demo Accounts & Test Cases #1–#4** section below.

*(Update later after pushing code changes from your Mac:)*
```bash
ssh root@<DROPLET_IP> "cd /opt/syncdrive && git pull && docker compose up -d --build"
```

---

## Option 2 — True 6-Droplet Deployment (Native `systemd`, 1 GB RAM Each)

Use this option when each of the 6 servers runs on its own Ubuntu 24.04 DigitalOcean droplet.

### Prerequisites & Local Variables

#### 1. Local Machine Tools
- Go toolchain installed matching `go.mod` (`1.26.5` or compatible)
- `make`, `ssh`, `scp`, `rsync`, and `curl`
- Your SSH public key attached to all 6 droplets (`cat ~/.ssh/id_ed25519.pub`)

#### 2. Create 6 Ubuntu 24.04 Droplets (1 GB RAM each)
1. `mission2-webapp` (**Server #1** — Web-App GUI `:3000`)
2. `mission2-storage-main` (**Server #2** — Main Storage `:8002`)
3. `mission2-storage-standby` (**Server #3** — Standby Storage `:8003`)
4. `mission2-storage-archived` (**Server #4** — Archived Storage `:8004`)
5. `mission2-central-service` (**Server #5** — Central Distributed Service `:8080`)
6. `mission2-postgres-db` (**Server #6** — PostgreSQL 16 `:5432`)

#### 3. Export Cluster Variables in Your Mac Terminal
Keep **one** local terminal open in `/Users/dara/development/CS495/Mission 2`:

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

Verify SSH works on all 6 droplets:

```bash
for ip in "$SERVER1_IP" "$SERVER2_IP" "$SERVER3_IP" "$SERVER4_IP" "$SERVER5_IP" "$SERVER6_IP"; do
  echo "Checking SSH -> $ip"
  ssh -o StrictHostKeyChecking=accept-new root@"$ip" "hostname && lsb_release -ds"
done
```

---

### Step 2.1 — Build Linux AMD64 Go Binaries Locally

Cross-compile static Linux AMD64 binaries (`CGO_ENABLED=0 GOOS=linux GOARCH=amd64`):

```bash
make build-linux
ls -lh bin/linux/
```

Expected output:
- `bin/linux/storage-node`
- `bin/linux/central-service`

---

### Step 2.2 — Provision Server #6 (PostgreSQL 16 Database — `:5432`)

Server #6 hosts `filesync_db`, storing server URLs, departments, users, folder permissions, file metadata, version history, cron schedules, and audit logs.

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

# Allow remote TCP connections from Server #5 only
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

### Step 2.3 — Deploy Servers #2, #3, #4 (Storage Nodes — `:8002`, `:8003`, `:8004`)

Each storage server runs `storage-node` under `systemd` (`filesync-storage.service`):
- **Server #2 (`main`)** on `:8002`, data dir `/var/lib/filesync/main`
- **Server #3 (`standby`)** on `:8003`, data dir `/var/lib/filesync/standby`
- **Server #4 (`archived`)** on `:8004`, data dir `/var/lib/filesync/archived` (keeps `.versions/`)

#### Deploy Server #2 — Main Storage (`:8002`)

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

#### Deploy Server #3 — Standby Storage (`:8003`)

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

#### Deploy Server #4 — Archived Storage (`:8004`)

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

> **Security Tip:** Browser downloads proxy through Server #5 (`/api/files/{id}/download`), so you can optionally lock storage node ports to Server #5 only (`ufw allow from "${SERVER5_IP}" to any port 8002 proto tcp`, etc.).

---

### Step 2.4 — Deploy Server #5 (Central Distributed Service — `:8080`)

On startup, `central-service` connects to PostgreSQL (#6), runs `Migrate()` + `Seed()` (storage nodes, departments, demo accounts, cron schedules), and serves the RBAC-enforced API on `:8080`.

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

### Step 2.5 — Deploy Server #1 (Web-App GUI — Next.js Standalone — `:3000`)

The Next.js frontend uses `output: "standalone"` and reads `CENTRAL_API_URL` dynamically at runtime via `/api/config`.

#### Copy `web/` Source to Server #1 (pick A or B)

- **Method A — `git clone` / `git pull` from GitHub (recommended):**
  ```bash
  ssh root@"$SERVER1_IP" "mkdir -p /opt && cd /opt && if [ -d syncdrive/.git ]; then cd syncdrive && git pull; else git clone https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git syncdrive; fi && ln -sfn /opt/syncdrive/web /opt/filesync-web"
  ```
- **Method B — `rsync` directly from your Mac (no GitHub needed on the droplet):**
  ```bash
  rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude '.next' \
    --exclude '.DS_Store' \
    web/ root@"$SERVER1_IP":/opt/filesync-web/
  ```

#### Install Node.js 22, Build Standalone Bundle, and Start `systemd`

> **1 GB Droplet Tip:** This script automatically creates a 2 GB `/swapfile` (if none exists) so `next build` doesn't run out of RAM.

```bash
ssh root@"$SERVER1_IP" bash -s -- "$SERVER5_IP" <<'EOF'
set -euo pipefail
SERVER5_IP="$1"

if [ ! -f /swapfile ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw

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

### Step 2.6 — Verify All 6 Droplets from Your Mac

```bash
echo "=== #1 Web-App GUI ==="      && curl -fsS "http://${SERVER1_IP}:3000/api/health" && echo ""
echo "=== #1 Config ==="           && curl -fsS "http://${SERVER1_IP}:3000/api/config" && echo ""
echo "=== #5 Central Service ==="  && curl -fsS "http://${SERVER5_IP}:8080/health"     && echo ""
echo "=== #2 Main Storage ==="     && curl -fsS "http://${SERVER2_IP}:8002/health"     && echo ""
echo "=== #3 Standby Storage ==="  && curl -fsS "http://${SERVER3_IP}:8003/health"     && echo ""
echo "=== #4 Archived Storage ===" && curl -fsS "http://${SERVER4_IP}:8004/health"     && echo ""
echo "=== #6 PostgreSQL DB ==="    && ssh root@"$SERVER6_IP" "pg_isready -h localhost -p 5432 -d filesync_db"
```

---

## Demo Accounts, RBAC Verification & Test Cases #1–#4

Open **`http://<DROPLET_IP>:3000`** (Option 1) or **`http://<SERVER1_IP>:3000`** (Option 2).

### Seeded Accounts & Access Scope

| Username | Password | Role | Department | What the User Sees |
|---|---|---|---|---|
| `admin` | `admin123` | `admin` | `Engineering` | Full UI & system access: `Recents`, `Shared` (+ Permissions & Users), `Sync Center`, `My Drive`, `Archives & Trash`, `Storage`, `Servers`, global `Sync` button |
| `alice` | `alice123` | `user` | `Engineering` | Restricted workspace: `Recents`, `Shared`, `My Drive`, `Archives & Trash` scoped to `Engineering` folders only (`Sync Center`, `Storage`, `Servers`, `Sync` hidden) |
| `bob` | `bob123` | `user` | `Finance` | Restricted workspace: sees `Finance` folders only — cannot see `Engineering`'s `Private folder` or files |

### Optional: Verify Strict RBAC via Terminal (`403` for Non-Admins)

Set `CENTRAL_URL="http://<DROPLET_IP>:8080"` (Option 1) or `CENTRAL_URL="http://${SERVER5_IP}:8080"` (Option 2):

```bash
BOB_TOK=$(curl -fsS -X POST "${CENTRAL_URL}/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"bob","password":"bob123"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

for ep in "/api/nodes/trees" "/api/logs" "/api/schedules" "/api/departments"; do
  echo -n "GET $ep as bob -> HTTP "
  curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer ${BOB_TOK}" "${CENTRAL_URL}${ep}"
done
# All four should return 403
```

---

### Step-by-Step Test Cases #1–#4 Walkthrough

1. **Test Case #1 — Create `"Private folder"` Across Servers #2, #3, #4:**
   - Sign in as **`admin`** (`admin123`).
   - Click **New folder** (top toolbar) → enter `Private folder` → Department: `Engineering` → **Create**.
   - Open **Sync Center → 3-Server Trees** to confirm `Private folder/` exists on `#2 Main`, `#3 Standby`, and `#4 Archived`.
   - *(Optional RBAC demo)* Sign out (`...` in sidebar → Sign out): sign in as **`bob`** (`Private folder` is hidden), then sign in as **`alice`** (`Private folder` is visible). Sign back in as **`admin`**.

2. **Test Case #2 — Upload Files Into `"Private folder"` + Sync & Versioning:**
   - Open **`Private folder`** in **My Drive** and upload a file (drag-and-drop or **Upload** button).
   - Files save immediately to **Server #2 (`Main`)** (`Pending sync`).
   - Click the blue **Sync** button (or **Sync Now** in the upload drawer) → replicates to `#3 Standby` and `#4 Archived` (`v1` snapshot created in `.versions/`). Re-uploading the same filename and syncing creates `v2`, `v3`, etc.
   - Check **Sync Center → 3-Server Trees** to confirm identical file and SHA-256 hash on `#2`, `#3`, and `#4`.

3. **Test Case #3 — Delete File (Removed from #2 & #3, Preserved on #4):**
   - Hover a file in **My Drive** → click `...` → **Delete** → confirm.
   - Open **Sync Center → 3-Server Trees**: removed from `#2 Main` and `#3 Standby`, **still preserved on `#4 Archived`**.
   - Open **Archives & Trash → Trash** to preview, download, or one-click restore the deleted file back to Main & Standby.

4. **Test Case #4 — Click `"Sync"` (Make All 3 Servers Identical):**
   - Click the blue **Sync** button in the top bar (or **Sync All 3 Servers** in **Sync Center**).
   - Status chip in **Sync Center** updates to green: **`All 3 storage servers identical`**.
   - **3-Server Trees** shows matching active files/folders on `#2`, `#3`, and `#4` while `.versions/` keeps immutable history, and **Recent Sync Activity** logs `sync_full_sync`.

---

### Inspect Storage Directories Directly in Terminal

**Option 1 (1 Droplet with Docker):**
```bash
ssh root@<DROPLET_IP>
cd /opt/syncdrive
docker compose exec storage-main ls -la /data/main
docker compose exec storage-standby ls -la /data/standby
docker compose exec storage-archived find /data/archived -maxdepth 4
```

**Option 2 (6 Droplets with `systemd`):**
```bash
ssh root@"$SERVER2_IP" "find /var/lib/filesync/main -maxdepth 3"
ssh root@"$SERVER3_IP" "find /var/lib/filesync/standby -maxdepth 3"
ssh root@"$SERVER4_IP" "find /var/lib/filesync/archived -maxdepth 4"
```

Verify raw storage trees over HTTP (requires `INTERNAL_TOKEN`):
```bash
curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER2_IP}:8002/storage/tree"
curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER3_IP}:8003/storage/tree"
curl -fsS -H "X-Internal-Token: ${INTERNAL_TOKEN}" "http://${SERVER4_IP}:8004/storage/tree"
```

---

## Operations, Redeployment & Troubleshooting

### Viewing Logs & Restarting Services

- **Option 1 (Docker):**
  ```bash
  docker compose logs -f central-service webapp
  docker compose restart central-service
  ```
- **Option 2 (`systemd`):**
  ```bash
  ssh root@"$SERVER5_IP" "journalctl -u filesync-central.service -f"
  ssh root@"$SERVER1_IP" "journalctl -u filesync-webapp.service -f"
  ssh root@"$SERVER2_IP" "journalctl -u filesync-storage.service -f"
  ssh root@"$SERVER5_IP" "systemctl restart filesync-central.service"
  ```

### Redeploying Code Changes

- **Option 1 (Docker 1-Droplet):**
  ```bash
  git push   # from Mac
  ssh root@<DROPLET_IP> "cd /opt/syncdrive && git pull && docker compose up -d --build"
  ```
- **Option 2 (6-Droplet Native Go Services `#2`–`#5`):**
  ```bash
  make build-linux
  ssh root@"$SERVER5_IP" "systemctl stop filesync-central.service"
  scp bin/linux/central-service root@"$SERVER5_IP":/usr/local/bin/central-service
  ssh root@"$SERVER5_IP" "systemctl start filesync-central.service"
  ```
- **Option 2 (6-Droplet Web-App `#1`):**
  Pull (`git pull`) or `rsync` `web/`, then on Server #1:
  ```bash
  cd /opt/filesync-web && npm ci && npm run build && cp -R public .next/standalone/public && mkdir -p .next/standalone/.next && cp -R .next/static .next/standalone/.next/static && systemctl restart filesync-webapp.service
  ```

### Option 3 — Alternative: 6 Separate Droplets Using Docker (2 GB+ RAM Each)

If you use Docker across 6 separate droplets (`curl -fsSL https://get.docker.com | sh`), clone your repo to `/opt/syncdrive` on Droplets `#1`–`#5` and run the target build per host:
- **#6 (`postgres:16-alpine`):** `docker run -d --name filesync-postgres --restart unless-stopped -p 5432:5432 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=<DB_PASSWORD> -e POSTGRES_DB=filesync_db -v pg-data:/var/lib/postgresql/data postgres:16-alpine`
- **#2, #3, #4 (`--target storage-node`):** `git pull && docker build --target storage-node -t syncdrive-storage .` → run with `NODE_ID`, `NODE_NAME`, `NODE_ROLE`, `PORT`, `DATA_DIR`, `PUBLIC_URL`, `INTERNAL_TOKEN`, `-v storage-*-data:/data/*`
- **#5 (`--target central-service`):** `git pull && docker build --target central-service -t syncdrive-central .` → run with `PORT=8080`, `DATABASE_URL`, `MAIN/STANDBY/ARCHIVED_*_URL`, `AUTH_SECRET`, `INTERNAL_TOKEN`
- **#1 (`--target webapp`):** `git pull && docker build --target webapp -t syncdrive-webapp .` → run with `PORT=3000`, `CENTRAL_API_URL`, `NEXT_PUBLIC_CENTRAL_API_URL`

### Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| Web-App loads at `:3000`, but login fails (`Failed to fetch`) | `CENTRAL_API_URL` missing or pointing to `localhost` | Check `curl http://<WEB_IP>:3000/api/config` — it must return `http://<CENTRAL_IP>:8080`. Fix `PUBLIC_HOST` in `.env` (Option 1) or `/etc/systemd/system/filesync-webapp.service` (Option 2) and restart `webapp`. |
| Browser cannot connect to `:3000` or `:8080` | DigitalOcean Cloud Firewall or `ufw` blocking port | Check `ufw status` and DigitalOcean Cloud Firewall (`3000`, `8080`, `8002:8004` allowed). |
| `filesync-central` exits with `connect postgres after retries` | `postgresql.conf`, `pg_hba.conf`, `ufw`, or password mismatch | Verify `5432` allows Server #5 in `ufw status` and `pg_hba.conf`, and `DB_PASSWORD` matches `DATABASE_URL`. |
| `npm run build` / `docker build` gets `Killed` | Out of memory on 1 GB droplet | Ensure `/swapfile` (2 GB) is active (`swapon --show`), upgrade to 2 GB RAM, or use Option 2 native binaries for Go nodes. |
| GitHub asks for password on `git clone` for a Private repo | GitHub requires Personal Access Token instead of account password | Generate a GitHub Personal Access Token (`Settings -> Developer settings -> Personal access tokens`) with `repo` read access. |
| Storage node shows offline in **Sync Center** | Port `8002`/`8003`/`8004` blocked or mismatched `INTERNAL_TOKEN` | Verify `INTERNAL_TOKEN` matches across #2, #3, #4, and #5, and test `curl -fsS http://<NODE_IP>:<PORT>/health` from Server #5. |
