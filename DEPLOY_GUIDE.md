# SyncDrive — Beginner DigitalOcean Hosting & Test Case Guide

A beginner-friendly, step-by-step guide to hosting **SyncDrive** on DigitalOcean and running **Test Cases #1–#4** cleanly.

---

## Which Option Should You Choose?

| Option | Droplets Needed | Best For | Setup Time |
|---|---|---|---|
| **Option 1: All-in-One Docker** | **1 Droplet** (`2 GB RAM / 1 vCPU`, `$12/mo`) | Fastest setup, cheapest cost, still runs all **6 separate servers** (`#1`–`#6`) as isolated containers | ~5 minutes |
| **Option 2: True 6-Droplet Cloud** | **6 Droplets** (`1 GB RAM / 1 vCPU` each, `$6/mo` × 6) | Separate real VM per server (`#1`–`#6`) using lightweight native `systemd` services (no Docker overhead) | ~15 minutes |

---

## Option 1 — Easiest & Fastest: 1 Droplet with Docker (2 GB RAM)

### Step 1.1: Create 1 Droplet on DigitalOcean
1. Sign in to [DigitalOcean](https://cloud.digitalocean.com/) → **Create** → **Droplets**.
2. **Region:** Singapore (or the datacenter closest to you).
3. **Image:** **Ubuntu 24.04 (LTS) x64**.
4. **Size:** Basic → Regular → **2 GB RAM / 1 vCPU** (`$12/mo`). *(Do not pick 1 GB for Docker builds, or Next.js build may run out of memory.)*
5. **Authentication:** Choose **SSH Key** (paste the output of `cat ~/.ssh/id_ed25519.pub` from your Mac) or **Password**.
6. Click **Create Droplet** and copy its **IPv4 address** (referred to below as `<DROPLET_IP>`).

### Step 1.2: Push Your Project to a Private GitHub Repo (from your Mac)
Create a new **Private** empty repository on GitHub (do **not** add a README or `.gitignore`), then run in your Mac terminal:

```bash
cd "/Users/dara/development/CS495/Mission 2"
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### Step 1.3: Connect via SSH and Start All 6 Servers
```bash
ssh root@<DROPLET_IP>
```

Once inside the droplet, run these commands in order:

```bash
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Download your repo (if Private, GitHub will ask for your username + Personal Access Token)
git clone https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git /opt/syncdrive
cd /opt/syncdrive

# 3. Create .env (replace <DROPLET_IP> and passwords with your own values)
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

# 5. Build and start all 6 containers (#1 Web, #2 Main, #3 Standby, #4 Archived, #5 Central, #6 DB)
docker compose up -d --build
```

Verify all 6 containers are running:

```bash
docker compose ps
```

Open **`http://<DROPLET_IP>:3000`** in your browser.

### Updating Option 1 Later
Whenever you push new changes from your Mac (`git push`), update the droplet with:

```bash
ssh root@<DROPLET_IP> "cd /opt/syncdrive && git pull && docker compose up -d --build"
```

---

## Option 2 — True 6-Droplet Setup (Native `systemd`, No Docker)

Use this option if your course requires **6 separate DigitalOcean droplets**. Full detailed scripts are also in [`instruction.md`](./instruction.md).

### Step 2.1: Create 6 Ubuntu 24.04 Droplets (`1 GB RAM` each)
Create all 6 droplets in the same region with your SSH key attached:
1. `mission2-webapp` (**Server #1** — Web GUI `:3000`)
2. `mission2-main` (**Server #2** — Main Storage `:8002`)
3. `mission2-standby` (**Server #3** — Standby Storage `:8003`)
4. `mission2-archived` (**Server #4** — Archived Storage `:8004`)
5. `mission2-central` (**Server #5** — Central Go Service `:8080`)
6. `mission2-db` (**Server #6** — PostgreSQL 16 `:5432`)

### Step 2.2: Save the 6 IPs & Build Linux Go Binaries (on your Mac)
Keep **one** terminal open on your Mac:

```bash
cd "/Users/dara/development/CS495/Mission 2"

export SERVER1_IP="<WEBAPP_IP>"
export SERVER2_IP="<MAIN_IP>"
export SERVER3_IP="<STANDBY_IP>"
export SERVER4_IP="<ARCHIVED_IP>"
export SERVER5_IP="<CENTRAL_IP>"
export SERVER6_IP="<POSTGRES_IP>"

export DB_PASSWORD="MyStrongDbPassword123"
export AUTH_SECRET="MyRandomJwtSecret123456"
export INTERNAL_TOKEN="MyRandomNodeToken123456"

# Cross-compile static Linux Go binaries
make build-linux
```

### Step 2.3: Deploy in Order (`#6` → `#2,#3,#4` → `#5` → `#1`)
Run the steps from [`instruction.md`](./instruction.md) inside that same Mac terminal:
1. **Server #6 (`postgres`):** Run **Step 2.1** of `instruction.md` (installs PostgreSQL 16, creates `filesync_db`, allows port `5432` from Server #5 only).
2. **Servers #2, #3, #4 (`storage-node`):** Run **Steps 3.1, 3.2, 3.3** of `instruction.md` (uploads `bin/linux/storage-node` via `scp` and starts `filesync-storage.service`).
3. **Server #5 (`central-service`):** Run **Step 4** of `instruction.md` (uploads `bin/linux/central-service` via `scp`, runs `Migrate()` + `Seed()`, starts `:8080`).
4. **Server #1 (`webapp`):** Run **Steps 5.1 & 5.2** of `instruction.md` (`git pull` or `rsync` of `web/`, installs Node 22 + swap, builds standalone Next.js, starts `:3000`).

### Step 2.4: Health Check (from your Mac)
```bash
curl -fsS "http://${SERVER1_IP}:3000/api/health" && echo ""
curl -fsS "http://${SERVER5_IP}:8080/health" && echo ""
```

Open **`http://<SERVER1_IP>:3000`** in your browser.

### Updating Option 2 Later
- **Go servers (`#2`, `#3`, `#4`, `#5`):** Run `make build-linux` on Mac, then `scp` the new binary and `systemctl restart ...` (Step 7 of `instruction.md`).
- **Web UI (`#1`):** Run `cd /opt/syncdrive && git pull && cd web && npm ci && npm run build` + copy `public` & `.next/static` + `systemctl restart filesync-webapp.service`.

---

## Demo Accounts & Role Permissions (RBAC)

| Username | Password | Role | Department | What the User Can See |
|---|---|---|---|---|
| `admin` | `admin123` | `admin` | `Engineering` | Everything: `Recents`, `Shared` (+ Permissions & Users), `Sync Center`, `My Drive`, `Archives & Trash`, `Storage`, `Servers`, global `Sync` button |
| `alice` | `alice123` | `user` | `Engineering` | Restricted workspace: `Recents`, `Shared`, `My Drive`, `Archives & Trash` for `Engineering` folders only (admin tabs, server counts, and `Sync` are hidden) |
| `bob` | `bob123` | `user` | `Finance` | Restricted workspace: sees `Finance` folders only — cannot see `Engineering`'s `Private folder` or files |

---

## Step-by-Step Test Cases #1–#4 Walkthrough

Open **`http://<DROPLET_IP>:3000`** (Option 1) or **`http://<SERVER1_IP>:3000`** (Option 2).

### Test Case #1 — Create `"Private folder"` Across Servers `#2`, `#3`, `#4`
1. Sign in as **`admin`** (`admin123`).
2. Click **New folder** (top toolbar) → name it `Private folder` → Department: `Engineering` → **Create**.
3. Open **Sync Center** → **3-Server Trees** to show `Private folder/` created on `#2 Main`, `#3 Standby`, and `#4 Archived`.
4. *(RBAC Check)* Open the sidebar `...` menu → **Sign out**:
   - Sign in as **`bob`** (`bob123`) → `Private folder` is **not visible** to Finance.
   - Sign in as **`alice`** (`alice123`) → `Private folder` **is visible** to Engineering.
   - Sign back in as **`admin`** (`admin123`) for Test Cases #2–#4.

### Test Case #2 — Upload Files & Sync to `#2`, `#3`, `#4`
1. Open **`Private folder`** in **My Drive**.
2. Click **Upload** (or drag and drop a PDF/image/text file).
   - Files upload immediately to **Server #2 (`Main`)** first (`Pending sync`).
3. Click the blue **Sync** button (top right) or **Sync Now** in the upload drawer.
   - Replicates the file to **`#3 Standby`** and **`#4 Archived`** and saves `v1` inside `.versions/`.
4. Open **Sync Center → 3-Server Trees** to verify the file and matching SHA-256 hash appear on `#2`, `#3`, and `#4`.

### Test Case #3 — Delete File (Removed from `#2` & `#3`, Kept on `#4`)
1. In **My Drive**, hover over the file → click `...` → **Delete** → confirm.
2. Open **Sync Center → 3-Server Trees**:
   - **`#2 Main`:** File is removed.
   - **`#3 Standby`:** File is removed.
   - **`#4 Archived`:** File and `.versions/` snapshot remain preserved.
3. Open **Archives & Trash → Trash** to show the deleted file can still be previewed, downloaded, or restored back to Main & Standby.

### Test Case #4 — Click `"Sync"` (Synchronize All 3 Servers)
1. Upload/modify another file (or make `#2 Main` differ from `#3`/`#4`).
2. Click the blue **Sync** button in the top bar (or **Sync All 3 Servers** inside **Sync Center**).
3. Verify inside **Sync Center**:
   - Status chip changes to green: **`All 3 storage servers identical`**.
   - **3-Server Trees** shows identical active folders and files on `#2 Main`, `#3 Standby`, and `#4 Archived`, while `.versions/` keeps immutable history.
   - **Overview & Activity → Recent Sync Activity** shows the timestamped `sync_full_sync` log entry.

---

## Optional: Inspect Storage Directly in Terminal

**For Option 1 (1 Droplet with Docker):**
```bash
ssh root@<DROPLET_IP>
cd /opt/syncdrive
docker compose exec storage-main ls -la /data/main
docker compose exec storage-standby ls -la /data/standby
docker compose exec storage-archived find /data/archived -maxdepth 4
```

**For Option 2 (6 Droplets with `systemd`):**
```bash
ssh root@"$SERVER2_IP" "find /var/lib/filesync/main -maxdepth 3"
ssh root@"$SERVER3_IP" "find /var/lib/filesync/standby -maxdepth 3"
ssh root@"$SERVER4_IP" "find /var/lib/filesync/archived -maxdepth 4"
```

---

## Quick Troubleshooting

| Problem | Fix |
|---|---|
| Web UI opens on `:3000`, but login fails (`Failed to fetch`) | Check `curl http://<WEB_IP>:3000/api/config` — it must return `http://<CENTRAL_IP>:8080`, not `localhost`. Fix `.env` (`PUBLIC_HOST=<DROPLET_IP>`) and run `docker compose up -d webapp` (Option 1) or check `filesync-webapp.service` (Option 2). |
| Cannot connect to `:3000` or `:8080` in browser | Check DigitalOcean Cloud Firewall and `ufw status` inside the droplet (`3000`, `8080`, `8002:8004` open). |
| `docker compose up --build` freezes on a 1 GB droplet | Add a 2 GB swapfile or resize droplet to **2 GB RAM**, or use **Option 2** (native `systemd` without Docker). |
| GitHub asks for password on `git clone` for a Private repo | Use a GitHub **Personal Access Token** (Settings → Developer settings → Personal access tokens) instead of your GitHub account password. |
