# SyncDrive — Simple DigitalOcean Installation Guide (No Docker)

Deploy all 6 SyncDrive servers natively on **Ubuntu 24.04 DigitalOcean Droplets** (`1 GB RAM / 1 vCPU`, `$6/mo` each) using **static Go binaries, PostgreSQL, Node.js 22, and `systemd`** — **no Docker required**.

| Server # | Role | Port | Runtime / Service |
|---|---|---|---|
| **Server #1** | Web-App GUI | `3000` | Node.js 22 + `filesync-webapp` |
| **Server #2** | Main Storage | `8002` | `storage-node` + `filesync-storage-main` |
| **Server #3** | Standby Storage (Backup #1) | `8003` | `storage-node` + `filesync-storage-standby` |
| **Server #4** | Archived Storage (Backup #2 + `.versions/`) | `8004` | `storage-node` + `filesync-storage-archived` |
| **Server #5** | Central Distributed Service (Go) | `8080` | `central-service` + `filesync-central` |
| **Server #6** | PostgreSQL Database | `5432` | `postgresql` |

> **Flexible:** Works across **6 separate droplets** — or **1 droplet** if you set all 6 `SERVER*_IP` variables to the same IP. (Need Docker instead? See [instruction.md](instruction.md).)

---

## Step 1: Create Droplets & Prepare Your Mac

1. In [DigitalOcean](https://cloud.digitalocean.com/), create Ubuntu **24.04 (LTS) x64** droplets (**1 GB RAM / 1 vCPU**, attach your SSH key `cat ~/.ssh/id_ed25519.pub`).
2. On your Mac, set your server IPs, secrets, push the latest code, and cross-compile the Linux Go binaries:

```bash
cd "/Users/dara/development/CS495/Mission 2"

export SERVER1_IP="<WEBAPP_DROPLET_IP>"
export SERVER2_IP="<MAIN_DROPLET_IP>"
export SERVER3_IP="<STANDBY_DROPLET_IP>"
export SERVER4_IP="<ARCHIVED_DROPLET_IP>"
export SERVER5_IP="<CENTRAL_DROPLET_IP>"
export SERVER6_IP="<POSTGRES_DROPLET_IP>"

export DB_PASSWORD="ChangeStrongDbPass123"
export AUTH_SECRET="ChangeRandomJwtSecret123"
export INTERNAL_TOKEN="ChangeRandomNodeToken123"

# Push latest code so Server #1 can pull web/
git add -A && git commit -m "Deploy SyncDrive" && git push origin main

# Build static Linux AMD64 Go binaries
make build-linux
```

---

## Step 2: Server #6 — PostgreSQL Database (`:5432`)

```bash
ssh root@"$SERVER6_IP" bash -s -- "$DB_PASSWORD" "$SERVER5_IP" <<'EOF'
set -euo pipefail
DB_PASSWORD="$1"; SERVER5_IP="$2"

apt-get update -y && apt-get install -y postgresql ufw
systemctl enable --now postgresql

sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
ALTER USER postgres WITH PASSWORD '${DB_PASSWORD}';
SELECT 'CREATE DATABASE filesync_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'filesync_db')\gexec
SQL

PG_VER="$(ls /etc/postgresql | head -n 1)"
sed -i "s/^#\?listen_addresses\s*=.*/listen_addresses = '*'/" "/etc/postgresql/${PG_VER}/main/postgresql.conf"
grep -q "${SERVER5_IP}/32" "/etc/postgresql/${PG_VER}/main/pg_hba.conf" || \
  echo "host filesync_db postgres ${SERVER5_IP}/32 scram-sha-256" >> "/etc/postgresql/${PG_VER}/main/pg_hba.conf"

systemctl restart postgresql
ufw allow OpenSSH
ufw allow from "${SERVER5_IP}" to any port 5432 proto tcp
ufw --force enable
pg_isready -h localhost -p 5432 -d filesync_db
EOF
```

---

## Step 3: Servers #2, #3, #4 — Storage Nodes (`:8002`, `:8003`, `:8004`)

This single loop deploys all 3 storage servers (`main`, `standby`, `archived`):

```bash
for SPEC in \
  "main:8002:${SERVER2_IP}:Main Storage Server (#2)" \
  "standby:8003:${SERVER3_IP}:Standby Storage Server (#3)" \
  "archived:8004:${SERVER4_IP}:Archived Storage Server (#4)"
do
  IFS=":" read -r ROLE PORT IP LABEL <<<"$SPEC"
  scp bin/linux/storage-node root@"$IP":/tmp/storage-node

  ssh root@"$IP" bash -s -- "$ROLE" "$PORT" "$IP" "$LABEL" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
ROLE="$1"; PORT="$2"; IP="$3"; LABEL="$4"; INTERNAL_TOKEN="$5"

mv -f /tmp/storage-node /usr/local/bin/storage-node
chmod +x /usr/local/bin/storage-node
mkdir -p "/var/lib/filesync/${ROLE}"

cat >"/etc/systemd/system/filesync-storage-${ROLE}.service" <<UNIT
[Unit]
Description=SyncDrive ${LABEL}
After=network-online.target

[Service]
Type=simple
Environment="NODE_ID=${ROLE}"
Environment="NODE_NAME=${LABEL}"
Environment="NODE_ROLE=${ROLE}"
Environment="PORT=${PORT}"
Environment="DATA_DIR=/var/lib/filesync/${ROLE}"
Environment="PUBLIC_URL=http://${IP}:${PORT}"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
ExecStart=/usr/local/bin/storage-node
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH && ufw allow "${PORT}/tcp" && ufw --force enable
systemctl daemon-reload
systemctl enable --now "filesync-storage-${ROLE}"
sleep 2 && curl -fsS "http://127.0.0.1:${PORT}/health" && echo ""
EOF
done
```

---

## Step 4: Server #5 — Central Service (`:8080`)

```bash
scp bin/linux/central-service root@"$SERVER5_IP":/tmp/central-service

ssh root@"$SERVER5_IP" bash -s -- \
  "$SERVER2_IP" "$SERVER3_IP" "$SERVER4_IP" "$SERVER6_IP" "$DB_PASSWORD" "$AUTH_SECRET" "$INTERNAL_TOKEN" <<'EOF'
set -euo pipefail
S2="$1"; S3="$2"; S4="$3"; S6="$4"; DB_PASSWORD="$5"; AUTH_SECRET="$6"; INTERNAL_TOKEN="$7"

mv -f /tmp/central-service /usr/local/bin/central-service
chmod +x /usr/local/bin/central-service

cat >/etc/systemd/system/filesync-central.service <<UNIT
[Unit]
Description=SyncDrive Central Service (#5)
After=network-online.target

[Service]
Type=simple
Environment="PORT=8080"
Environment="DATABASE_URL=postgres://postgres:${DB_PASSWORD}@${S6}:5432/filesync_db?sslmode=disable"
Environment="AUTH_SECRET=${AUTH_SECRET}"
Environment="INTERNAL_TOKEN=${INTERNAL_TOKEN}"
Environment="MAIN_INTERNAL_URL=http://${S2}:8002"
Environment="MAIN_PUBLIC_URL=http://${S2}:8002"
Environment="STANDBY_INTERNAL_URL=http://${S3}:8003"
Environment="STANDBY_PUBLIC_URL=http://${S3}:8003"
Environment="ARCHIVED_INTERNAL_URL=http://${S4}:8004"
Environment="ARCHIVED_PUBLIC_URL=http://${S4}:8004"
ExecStart=/usr/local/bin/central-service
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

apt-get update -y && apt-get install -y ufw curl
ufw allow OpenSSH && ufw allow 8080/tcp && ufw --force enable
systemctl daemon-reload
systemctl enable --now filesync-central
sleep 3 && curl -fsS http://127.0.0.1:8080/health && echo ""
EOF
```

---

## Step 5: Server #1 — Web-App GUI (`:3000`)

*(Includes a 2 GB swapfile automatically so `next build` succeeds even on a 1 GB droplet.)*

```bash
ssh root@"$SERVER1_IP" bash -s -- "$SERVER5_IP" <<'EOF'
set -euo pipefail
SERVER5_IP="$1"

if [ ! -f /swapfile ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -y && apt-get install -y git curl ca-certificates gnupg ufw
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed -E 's/v([0-9]+).*/\1/')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if [ -d /opt/syncdrive/.git ]; then
  cd /opt/syncdrive && git pull
else
  git clone https://github.com/sovandara1607/Mission-2.git /opt/syncdrive
fi

cd /opt/syncdrive/web
npm ci
NEXT_PUBLIC_CENTRAL_API_URL="http://${SERVER5_IP}:8080" npm run build
cp -R public .next/standalone/public
mkdir -p .next/standalone/.next && cp -R .next/static .next/standalone/.next/static

cat >/etc/systemd/system/filesync-webapp.service <<UNIT
[Unit]
Description=SyncDrive Web-App GUI (#1)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/syncdrive/web/.next/standalone
Environment="NODE_ENV=production"
Environment="PORT=3000"
Environment="HOSTNAME=0.0.0.0"
Environment="CENTRAL_API_URL=http://${SERVER5_IP}:8080"
Environment="NEXT_PUBLIC_CENTRAL_API_URL=http://${SERVER5_IP}:8080"
ExecStart=/usr/bin/node /opt/syncdrive/web/.next/standalone/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

ufw allow OpenSSH && ufw allow 3000/tcp && ufw --force enable
systemctl daemon-reload
systemctl enable --now filesync-webapp
sleep 3 && curl -fsS http://127.0.0.1:3000/api/health && echo ""
EOF
```

---

## Step 6: Verify & Run Test Cases #1-#4

Check all services from your Mac:

```bash
curl -fsS "http://${SERVER1_IP}:3000/api/health" && echo ""
curl -fsS "http://${SERVER5_IP}:8080/health" && echo ""
curl -fsS "http://${SERVER2_IP}:8002/health" && echo ""
curl -fsS "http://${SERVER3_IP}:8003/health" && echo ""
curl -fsS "http://${SERVER4_IP}:8004/health" && echo ""
```

Open **`http://<SERVER1_IP>:3000`** in your browser:

| Username | Password | Role | Access Scope |
|---|---|---|---|
| `admin` | `admin123` | `admin` | Full system access (`Cluster`, `Storage`, `Servers`, global `Sync`, all folders) |
| `alice` | `alice123` | `user` | Engineering folders only (`Recents`, `Shared`, `My Drive`, `Archives & Trash`) |
| `bob` | `bob123` | `user` | Finance folders only (cannot see Engineering's `Private folder`) |

1. **Test Case #1:** Sign in as `admin`, click **New folder** -> `Private folder` (`Engineering`), and check **Cluster -> Live Cluster** to confirm it exists on `#2`, `#3`, and `#4`.
2. **Test Case #2:** Open `Private folder` in **My Drive**, upload a file (`#2 Main`), then click **Sync** to replicate to `#3 Standby` and `#4 Archived` (`v1` in `.versions/`).
3. **Test Case #3:** Delete a file in **My Drive** (`... -> Delete`) -> removed from `#2` & `#3`, still kept on `#4` and **Archives & Trash**.
4. **Test Case #4:** Click **Sync** -> status chip turns green (**`All 3 storage servers identical`**) across all 3 servers.

---

## Useful Day-2 Commands

- **Update Go binaries after code edits:**
  ```bash
  make build-linux
  scp bin/linux/central-service root@"$SERVER5_IP":/tmp/central-service && ssh root@"$SERVER5_IP" "mv -f /tmp/central-service /usr/local/bin/central-service && chmod +x /usr/local/bin/central-service && systemctl restart filesync-central"
  ```
- **Update Web-App after `git push`:**
  ```bash
  ssh root@"$SERVER1_IP" "cd /opt/syncdrive && git pull && cd web && npm run build && cp -R public .next/standalone/public && mkdir -p .next/standalone/.next && cp -R .next/static .next/standalone/.next/static && systemctl restart filesync-webapp"
  ```
- **View live service logs:**
  ```bash
  ssh root@"$SERVER5_IP" "journalctl -u filesync-central -f"
  ssh root@"$SERVER1_IP" "journalctl -u filesync-webapp -f"
  ```
- **Inspect stored files directly on disk (`#2`, `#3`, `#4`):**
  ```bash
  ssh root@"$SERVER2_IP" "find /var/lib/filesync/main -maxdepth 3"
  ssh root@"$SERVER3_IP" "find /var/lib/filesync/standby -maxdepth 3"
  ssh root@"$SERVER4_IP" "find /var/lib/filesync/archived -maxdepth 4"
  ```
