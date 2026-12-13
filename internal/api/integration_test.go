package api_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mission2-filesync/internal/api"
	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/storage"
	"mission2-filesync/internal/syncer"
)

func TestFullSixServerEndToEndTestCases(t *testing.T) {
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL end-to-end integration test")
	}

	ctx := context.Background()
	store, err := db.Connect(ctx, dbURL)
	if err != nil {
		t.Fatalf("db.Connect: %v", err)
	}
	defer store.Close()

	if err := store.Migrate(ctx); err != nil {
		t.Fatalf("Migrate: %v", err)
	}

	mainDir := t.TempDir()
	standbyDir := t.TempDir()
	archDir := t.TempDir()

	nMain, err := storage.NewNode(storage.Config{NodeID: "main", Name: "Main", Role: storage.RoleMain, DataDir: mainDir, PublicURL: "http://main"})
	if err != nil {
		t.Fatal(err)
	}
	nStandby, err := storage.NewNode(storage.Config{NodeID: "standby", Name: "Standby", Role: storage.RoleStandby, DataDir: standbyDir, PublicURL: "http://standby"})
	if err != nil {
		t.Fatal(err)
	}
	nArch, err := storage.NewNode(storage.Config{NodeID: "archived", Name: "Archived", Role: storage.RoleArchived, DataDir: archDir, PublicURL: "http://archived"})
	if err != nil {
		t.Fatal(err)
	}

	srvMain := httptest.NewServer(nMain.Handler())
	defer srvMain.Close()
	srvStandby := httptest.NewServer(nStandby.Handler())
	defer srvStandby.Close()
	srvArch := httptest.NewServer(nArch.Handler())
	defer srvArch.Close()

	err = store.Seed(ctx, []db.NodeSeed{
		{ID: "main", Name: "Main (#2)", Role: storage.RoleMain, InternalURL: srvMain.URL, PublicURL: srvMain.URL},
		{ID: "standby", Name: "Standby (#3)", Role: storage.RoleStandby, InternalURL: srvStandby.URL, PublicURL: srvStandby.URL},
		{ID: "archived", Name: "Archived (#4)", Role: storage.RoleArchived, InternalURL: srvArch.URL, PublicURL: srvArch.URL},
	})
	if err != nil {
		t.Fatalf("Seed: %v", err)
	}

	engine := syncer.NewEngine(
		syncer.NodeEndpoint{ID: "main", Name: "Main", Role: storage.RoleMain, InternalURL: srvMain.URL, PublicURL: srvMain.URL},
		syncer.NodeEndpoint{ID: "standby", Name: "Standby", Role: storage.RoleStandby, InternalURL: srvStandby.URL, PublicURL: srvStandby.URL},
		syncer.NodeEndpoint{ID: "archived", Name: "Archived", Role: storage.RoleArchived, InternalURL: srvArch.URL, PublicURL: srvArch.URL},
	)

	central := api.NewServer(store, auth.NewManager("test-secret"), engine)
	if err := central.StartScheduler(ctx); err != nil {
		t.Fatalf("StartScheduler: %v", err)
	}
	defer central.StopScheduler()

	srvCentral := httptest.NewServer(central.Handler())
	defer srvCentral.Close()

	// Helper to login
	login := func(username, password string) string {
		payload, _ := json.Marshal(map[string]string{"username": username, "password": password})
		res, err := http.Post(srvCentral.URL+"/api/auth/login", "application/json", bytes.NewReader(payload))
		if err != nil || res.StatusCode != http.StatusOK {
			t.Fatalf("login %s failed: err=%v status=%v", username, err, res.StatusCode)
		}
		defer res.Body.Close()
		var out struct {
			Token string `json:"token"`
		}
		_ = json.NewDecoder(res.Body).Decode(&out)
		return out.Token
	}

	adminTok := login("admin", "admin123")
	aliceTok := login("alice", "alice123")
	bobTok := login("bob", "bob123")

	doJSON := func(method, tok, endpoint string, body any) (*http.Response, []byte) {
		var rd io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			rd = bytes.NewReader(b)
		}
		req, _ := http.NewRequest(method, srvCentral.URL+endpoint, rd)
		req.Header.Set("Authorization", "Bearer "+tok)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("%s %s: %v", method, endpoint, err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		return res, raw
	}

	// RBAC: normal user bob cannot create a folder
	resDenied, _ := doJSON(http.MethodPost, bobTok, "/api/folders", map[string]any{"path": "Unauthorized"})
	if resDenied.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin folder create, got %d", resDenied.StatusCode)
	}

	// TEST CASE #1: Admin creates "Private folder" -> created on #2, #3, #4 (assigned to Engineering)
	resTC1, rawTC1 := doJSON(http.MethodPost, adminTok, "/api/folders", map[string]any{"path": "Private folder"})
	if resTC1.StatusCode != http.StatusCreated {
		t.Fatalf("TC#1 create folder failed (%d): %s", resTC1.StatusCode, string(rawTC1))
	}
	for _, dir := range []string{mainDir, standbyDir, archDir} {
		info, statErr := os.Stat(filepath.Join(dir, "Private folder"))
		if statErr != nil || !info.IsDir() {
			t.Fatalf("TC#1 missing physical folder in %s: %v", dir, statErr)
		}
	}

	// Verify RBAC visibility: alice (Engineering) sees "Private folder", bob (Finance) does not
	_, aliceFoldersRaw := doJSON(http.MethodGet, aliceTok, "/api/folders", nil)
	if !strings.Contains(string(aliceFoldersRaw), "Private folder") {
		t.Fatalf("expected alice to see Private folder, got %s", string(aliceFoldersRaw))
	}
	_, bobFoldersRaw := doJSON(http.MethodGet, bobTok, "/api/folders", nil)
	if strings.Contains(string(bobFoldersRaw), "Private folder") {
		t.Fatalf("expected bob NOT to see Private folder, got %s", string(bobFoldersRaw))
	}

	// TEST CASE #2: Upload files into "Private folder" -> copied to #2, #3, #4 (+ versioning)
	uploadMultipart := func(tok, folder, filename, content string) db.FileRecord {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		_ = mw.WriteField("folder", folder)
		fw, _ := mw.CreateFormFile("file", filename)
		_, _ = fw.Write([]byte(content))
		mw.Close()

		req, _ := http.NewRequest(http.MethodPost, srvCentral.URL+"/api/files/upload", &buf)
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("upload %s: %v", filename, err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("upload %s status=%d: %s", filename, res.StatusCode, string(raw))
		}
		var out struct {
			File db.FileRecord `json:"file"`
		}
		_ = json.Unmarshal(raw, &out)
		return out.File
	}

	assertStatus := func(url string, want int) {
		r, err := http.Get(url)
		if err != nil {
			t.Fatalf("GET %s: %v", url, err)
		}
		r.Body.Close()
		if r.StatusCode != want {
			t.Fatalf("GET %s = %d, want %d", url, r.StatusCode, want)
		}
	}

	reportV1 := "quarterly report v1"
	reportRec := uploadMultipart(aliceTok, "Private folder", "report.txt", reportV1)
	notesRec := uploadMultipart(adminTok, "Private folder", "notes.txt", "notes v1")
	_ = notesRec

	// Upload writes ONLY to #2 Main initially (#3 and #4 remain empty until Sync)
	assertStatus(srvMain.URL+"/storage/files/Private%20folder/report.txt", http.StatusOK)
	assertStatus(srvStandby.URL+"/storage/files/Private%20folder/report.txt", http.StatusNotFound)
	assertStatus(srvArch.URL+"/storage/files/Private%20folder/report.txt", http.StatusNotFound)

	// Trigger Sync to replicate v1 across #2, #3, #4
	firstSyncRes, firstSyncRaw := doJSON(http.MethodPost, adminTok, "/api/sync", map[string]string{"target": "all", "mode": "full_sync"})
	if firstSyncRes.StatusCode != http.StatusOK {
		t.Fatalf("initial sync failed (%d): %s", firstSyncRes.StatusCode, string(firstSyncRaw))
	}

	sum := sha256.Sum256([]byte(reportV1))
	wantHash := hex.EncodeToString(sum[:])
	for _, base := range []string{srvMain.URL, srvStandby.URL, srvArch.URL} {
		r, err := http.Get(base + "/storage/files/Private%20folder/report.txt")
		if err != nil || r.StatusCode != http.StatusOK {
			t.Fatalf("TC#2 missing report.txt on %s after sync: err=%v status=%v", base, err, r.StatusCode)
		}
		b, _ := io.ReadAll(r.Body)
		r.Body.Close()
		gotSum := sha256.Sum256(b)
		if hex.EncodeToString(gotSum[:]) != wantHash {
			t.Fatalf("TC#2 sha256 mismatch on %s", base)
		}
	}

	// Re-upload notes.txt (v2) to #2 Main, then Sync -> confirms CurrentVersion increments to 2
	_ = uploadMultipart(adminTok, "Private folder", "notes.txt", "notes v2 updated")
	secondSyncRes, secondSyncRaw := doJSON(http.MethodPost, adminTok, "/api/sync", map[string]string{"target": "all", "mode": "full_sync"})
	if secondSyncRes.StatusCode != http.StatusOK {
		t.Fatalf("second sync failed (%d): %s", secondSyncRes.StatusCode, string(secondSyncRaw))
	}
	listFilesRes, listFilesRaw := doJSON(http.MethodGet, adminTok, "/api/files?include_archived=true", nil)
	if listFilesRes.StatusCode != http.StatusOK {
		t.Fatalf("list files failed (%d): %s", listFilesRes.StatusCode, string(listFilesRaw))
	}
	var listedFiles []db.FileRecord
	_ = json.Unmarshal(listFilesRaw, &listedFiles)
	notesVer := 0
	for _, lf := range listedFiles {
		if lf.Path == "Private folder/notes.txt" {
			notesVer = lf.CurrentVersion
		}
	}
	if notesVer != 2 {
		t.Fatalf("expected notes.txt current_version=2 after sync, got %d", notesVer)
	}

	// Verify inline preview + Range (206 Partial Content) streaming on /api/files/{id}/download
	prevReq, _ := http.NewRequest(http.MethodGet, srvCentral.URL+"/api/files/"+itoa(reportRec.ID)+"/download?node=main&inline=true", nil)
	prevReq.Header.Set("Authorization", "Bearer "+aliceTok)
	prevReq.Header.Set("Range", "bytes=0-8")
	prevRes, err := http.DefaultClient.Do(prevReq)
	if err != nil {
		t.Fatalf("inline preview request: %v", err)
	}
	prevBody, _ := io.ReadAll(prevRes.Body)
	prevRes.Body.Close()
	if prevRes.StatusCode != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content for ranged inline preview, got %d", prevRes.StatusCode)
	}
	if !strings.HasPrefix(prevRes.Header.Get("Content-Disposition"), "inline") {
		t.Fatalf("expected inline Content-Disposition, got %q", prevRes.Header.Get("Content-Disposition"))
	}
	if string(prevBody) != reportV1[:9] {
		t.Fatalf("expected ranged body %q, got %q", reportV1[:9], string(prevBody))
	}

	// TEST CASE #3: Remove report.txt via Web-App -> deleted from #2 and #3, NOT #4
	delRes, delRaw := doJSON(http.MethodDelete, adminTok, "/api/files/"+itoa(reportRec.ID), nil)
	if delRes.StatusCode != http.StatusOK {
		t.Fatalf("TC#3 delete failed (%d): %s", delRes.StatusCode, string(delRaw))
	}
	assertStatus(srvMain.URL+"/storage/files/Private%20folder/report.txt", http.StatusNotFound)
	assertStatus(srvStandby.URL+"/storage/files/Private%20folder/report.txt", http.StatusNotFound)
	assertStatus(srvArch.URL+"/storage/files/Private%20folder/report.txt", http.StatusOK)

	// TEST CASE #4: Click "Sync" -> all 3 servers become identical
	syncRes, syncRaw := doJSON(http.MethodPost, adminTok, "/api/sync", map[string]string{"target": "all", "mode": "full_sync"})
	if syncRes.StatusCode != http.StatusOK {
		t.Fatalf("TC#4 sync failed (%d): %s", syncRes.StatusCode, string(syncRaw))
	}
	var syncRep struct {
		Sync       syncer.SyncResult    `json:"sync"`
		Comparison syncer.CompareResult `json:"comparison"`
	}
	_ = json.Unmarshal(syncRaw, &syncRep)
	if !syncRep.Comparison.AllIdentical {
		t.Fatalf("TC#4 expected all_identical=true, got drifts: %+v", syncRep.Comparison.Drifts)
	}
	if len(syncRep.Comparison.Archived.Versions) < 3 {
		t.Fatalf("expected archived .versions snapshots preserved, got %d", len(syncRep.Comparison.Archived.Versions))
	}

	// Verify restore from Archived (#4) brings report.txt back to #2 and #3
	restRes, restRaw := doJSON(http.MethodPost, adminTok, "/api/files/"+itoa(reportRec.ID)+"/restore", map[string]int{"version_number": 1})
	if restRes.StatusCode != http.StatusOK {
		t.Fatalf("restore failed (%d): %s", restRes.StatusCode, string(restRaw))
	}
	assertStatus(srvMain.URL+"/storage/files/Private%20folder/report.txt", http.StatusOK)
	assertStatus(srvStandby.URL+"/storage/files/Private%20folder/report.txt", http.StatusOK)

	// Verify cron schedules & logs exist for admin
	schedRes, schedRaw := doJSON(http.MethodGet, adminTok, "/api/schedules", nil)
	if schedRes.StatusCode != http.StatusOK || !strings.Contains(string(schedRaw), "Standby Mirror") {
		t.Fatalf("schedules check failed (%d): %s", schedRes.StatusCode, string(schedRaw))
	}
	logsRes, logsRaw := doJSON(http.MethodGet, adminTok, "/api/logs", nil)
	if logsRes.StatusCode != http.StatusOK || !strings.Contains(string(logsRaw), "sync_full_sync") {
		t.Fatalf("logs check failed (%d): %s", logsRes.StatusCode, string(logsRaw))
	}

	// Strict RBAC: non-admin user bob cannot access admin system endpoints
	for _, ep := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/nodes/trees", nil},
		{http.MethodGet, "/api/logs", nil},
		{http.MethodGet, "/api/schedules", nil},
		{http.MethodGet, "/api/departments", nil},
		{http.MethodPost, "/api/sync", map[string]string{"target": "all", "mode": "full_sync"}},
	} {
		deniedRes, _ := doJSON(ep.method, bobTok, ep.path, ep.body)
		if deniedRes.StatusCode != http.StatusForbidden {
			t.Fatalf("expected 403 for non-admin %s %s, got %d", ep.method, ep.path, deniedRes.StatusCode)
		}
	}
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}
