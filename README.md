# CS495 Mission 2 — Distributed File Sync (One-Direction Only)

A 6-server distributed file synchronization, backup, archival versioning, and RBAC permission platform written in **Go**, **PostgreSQL**, and **Next.js (TypeScript)** (with Docker Compose support).

---

## Architecture (6 Servers — One-Direction Only)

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

| Server # | Service | Port | Binary / Image | Responsibility |
|---|---|---|---|---|
| **Server #1** | Web-App GUI | `3000` | `web/` (Next.js) | Google Drive Material 3 operations console |
| **Server #2** | Main Storage | `8002` | `cmd/storage-node` (`-role=main`) | Primary storage (`Storing`) |
| **Server #3** | Standby Storage (Backup #1) | `8003` | `cmd/storage-node` (`-role=standby`) | Secondary mirror (`Background Sync`) |
| **Server #4** | Archived Storage (Backup #2) | `8004` | `cmd/storage-node` (`-role=archived`) | Immutable `.versions/` snapshots (`Archived Replic`) |
| **Server #5** | Central Distributed Service | `8080` | `cmd/central-service` | Orchestrator, RBAC enforcement, one-direction sync & `robfig/cron/v3` scheduler |
| **Server #6** | Database Server | `5432` | `postgres:16-alpine` | Storage URLs, departments, users, folder permissions, file metadata, versions, cron jobs, audit logs |

---

## Quick Start

### Option A: Docker Compose (Recommended)

```bash
make docker-up
```

Open the Web-App GUI at **http://localhost:3000**.

To stop and remove containers/volumes:

```bash
make docker-down
```

### Option B: Run Natively with Go, Node.js & PostgreSQL

1. Build binaries and Next.js Web-App:
   ```bash
   make build
   ```
2. Ensure PostgreSQL is running on `localhost:5432` with database `filesync_db` (or set `DATABASE_URL`).
3. Start Servers #2, #3, #4, #5, and #1 in separate terminals:
   ```bash
   ./bin/storage-node -id=main -role=main -port=8002 -data-dir=./data/main
   ./bin/storage-node -id=standby -role=standby -port=8003 -data-dir=./data/standby
   ./bin/storage-node -id=archived -role=archived -port=8004 -data-dir=./data/archived
   ./bin/central-service -port=8080 -database-url="postgres://postgres:postgres@localhost:5432/filesync_db?sslmode=disable"
   cd web && CENTRAL_API_URL="http://localhost:8080" npm run dev
   ```

---

## Demo Accounts (Seeded in Server #6)

| Username | Password | Role | Department | Permissions |
|---|---|---|---|---|
| `admin` | `admin123` | `admin` | `Engineering` | Full admin: create folders, manage permissions/users/cron, upload, delete, sync |
| `alice` | `alice123` | `user` | `Engineering` | Access to folders assigned to `Engineering` or `alice` |
| `bob` | `bob123` | `user` | `Finance` | Access to folders assigned to `Finance` or `bob` |

---

## Test Cases #1–#4 Walkthrough

1. **Test Case #1 — Create `"Private folder"`:**
   Sign in as `admin`, click **+ New Folder**, enter `Private folder`, assign department `Engineering`, and create.
   Physical directories are created immediately on Server #2 (`Main`), Server #3 (`Standby`), and Server #4 (`Archived`). `alice` (Engineering) can see `"Private folder"`, while `bob` (Finance) cannot.
2. **Test Case #2 — Upload / Create Files:**
   Open `"Private folder"` and upload or create a text file. It is stored on Server #2 and replicated to Server #3 and Server #4 (with an immutable `v1` snapshot created in `.versions/` on Server #4). Re-uploading the same filename creates `v2`, `v3`, etc.
3. **Test Case #3 — Remove File from Main & Standby (Preserved on Archived):**
   Delete a file from the Web-App. It is removed from Server #2 (`Main`) and Server #3 (`Standby`), while Server #4 (`Archived`) **retains** the file and its version snapshots. You can also restore any archived version back to Main & Standby at any time.
4. **Test Case #4 — Click `"Sync"` Button:**
   Click the **Sync** button in the top bar (or on the **Cluster** tab). Server #5 performs a one-direction `full_sync` from Server #2 (`Main`) to Server #3 (`Standby`) and Server #4 (`Archived`), making all 3 servers' active folders and files **100% identical** (while preserving immutable version history in Server #4 `.versions/`).

---

## Automated Tests (Go)

Run unit tests across all packages:

```bash
make test
```

Run the full 6-server end-to-end integration test against a live PostgreSQL database:

```bash
TEST_DATABASE_URL="postgres://postgres:postgres@localhost:5432/filesync_test?sslmode=disable" go test -v -count=1 ./internal/api/...
```
