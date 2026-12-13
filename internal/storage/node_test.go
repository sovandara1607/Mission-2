package storage

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSanitizeRelPath(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"Private folder", "Private folder"},
		{"Private folder/report.txt", "Private folder/report.txt"},
		{"  Finance / Q4 Report.pdf ", "Finance / Q4 Report.pdf"},
		{`folder\sub\doc.txt`, "folder/sub/doc.txt"},
	}
	for _, tc := range valid {
		got, err := SanitizeRelPath(tc.in)
		if err != nil {
			t.Fatalf("SanitizeRelPath(%q) unexpected err: %v", tc.in, err)
		}
		if got != tc.want {
			t.Fatalf("SanitizeRelPath(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	invalid := []string{"", "   ", "/etc/passwd", "../secret", "a/../b", ".versions/x", "a/.versions", "bad\x00path"}
	for _, in := range invalid {
		if got, err := SanitizeRelPath(in); err == nil {
			t.Fatalf("SanitizeRelPath(%q) expected error, got %q", in, got)
		}
	}
}

func TestArchivedVersioningAndDeleteSemantics(t *testing.T) {
	dir := t.TempDir()
	node, err := NewNode(Config{
		NodeID:    "archived",
		Name:      "Archived Storage",
		Role:      RoleArchived,
		DataDir:   dir,
		PublicURL: "http://localhost:8004",
	})
	if err != nil {
		t.Fatalf("NewNode: %v", err)
	}
	srv := httptest.NewServer(node.Handler())
	defer srv.Close()

	// 1. Create folder "Private folder"
	res, err := http.Post(srv.URL+"/storage/folders", "application/json", bytes.NewBufferString(`{"path":"Private folder"}`))
	if err != nil || res.StatusCode != http.StatusCreated {
		t.Fatalf("create folder failed: %v status=%v", err, res.StatusCode)
	}
	res.Body.Close()

	// 2. Upload v1
	req, _ := http.NewRequest(http.MethodPut, srv.URL+"/storage/files?path=Private%20folder/notes.txt", bytes.NewBufferString("version one"))
	res, err = http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != http.StatusCreated {
		t.Fatalf("upload v1 failed: %v", err)
	}
	var up1 UploadResponse
	_ = json.NewDecoder(res.Body).Decode(&up1)
	res.Body.Close()
	if up1.VersionNumber != 1 {
		t.Fatalf("expected version 1, got %d", up1.VersionNumber)
	}

	// 3. Upload v2
	req2, _ := http.NewRequest(http.MethodPut, srv.URL+"/storage/files?path=Private%20folder/notes.txt", bytes.NewBufferString("version two"))
	res2, err := http.DefaultClient.Do(req2)
	if err != nil || res2.StatusCode != http.StatusCreated {
		t.Fatalf("upload v2 failed: %v", err)
	}
	var up2 UploadResponse
	_ = json.NewDecoder(res2.Body).Decode(&up2)
	res2.Body.Close()
	if up2.VersionNumber != 2 {
		t.Fatalf("expected version 2, got %d", up2.VersionNumber)
	}

	// 4. Normal DELETE (without force) preserves file on archived storage (TC#3)
	delReq, _ := http.NewRequest(http.MethodDelete, srv.URL+"/storage/files?path=Private%20folder/notes.txt", nil)
	delRes, err := http.DefaultClient.Do(delReq)
	if err != nil || delRes.StatusCode != http.StatusOK {
		t.Fatalf("delete failed: %v", err)
	}
	delRes.Body.Close()

	getRes, err := http.Get(srv.URL + "/storage/files/Private%20folder/notes.txt")
	if err != nil || getRes.StatusCode != http.StatusOK {
		t.Fatalf("expected archived file to still be preserved (200), got %v", getRes.StatusCode)
	}
	body, _ := io.ReadAll(getRes.Body)
	getRes.Body.Close()
	if string(body) != "version two" {
		t.Fatalf("unexpected body: %q", string(body))
	}

	// 5. Force DELETE (manual Sync TC#4) removes active file while keeping .versions intact
	forceReq, _ := http.NewRequest(http.MethodDelete, srv.URL+"/storage/files?path=Private%20folder/notes.txt&force=true", nil)
	forceRes, err := http.DefaultClient.Do(forceReq)
	if err != nil || forceRes.StatusCode != http.StatusOK {
		t.Fatalf("force delete failed: %v", err)
	}
	forceRes.Body.Close()

	getAfterForce, _ := http.Get(srv.URL + "/storage/files/Private%20folder/notes.txt")
	if getAfterForce.StatusCode != http.StatusNotFound {
		t.Fatalf("expected active file removed after force=true (404), got %d", getAfterForce.StatusCode)
	}
	getAfterForce.Body.Close()

	// Verify both versions still exist on disk
	vDir := filepath.Join(dir, versionsDirName, "Private folder", "notes.txt")
	entries, err := os.ReadDir(vDir)
	if err != nil || len(entries) != 2 {
		t.Fatalf("expected 2 preserved versions in %s, got %d (err=%v)", vDir, len(entries), err)
	}
}

func TestInternalTokenAuth(t *testing.T) {
	node, err := NewNode(Config{
		NodeID:        "main",
		Name:          "Main Storage",
		Role:          RoleMain,
		DataDir:       t.TempDir(),
		PublicURL:     "http://localhost:8002",
		InternalToken: "secret-node-token",
	})
	if err != nil {
		t.Fatalf("NewNode: %v", err)
	}
	srv := httptest.NewServer(node.Handler())
	defer srv.Close()

	// Health endpoint remains accessible for monitoring
	hRes, err := http.Get(srv.URL + "/health")
	if err != nil || hRes.StatusCode != http.StatusOK {
		t.Fatalf("GET /health expected 200, got err=%v status=%v", err, hRes)
	}
	hRes.Body.Close()

	// Missing token on storage endpoint -> 401
	tRes, err := http.Get(srv.URL + "/storage/tree")
	if err != nil || tRes.StatusCode != http.StatusUnauthorized {
		t.Fatalf("GET /storage/tree without token expected 401, got err=%v status=%v", err, tRes)
	}
	tRes.Body.Close()

	// Wrong token -> 401
	badReq, _ := http.NewRequest(http.MethodPut, srv.URL+"/storage/files?path=test.txt", bytes.NewBufferString("hi"))
	badReq.Header.Set("X-Internal-Token", "wrong")
	badRes, err := http.DefaultClient.Do(badReq)
	if err != nil || badRes.StatusCode != http.StatusUnauthorized {
		t.Fatalf("PUT with wrong token expected 401, got err=%v status=%v", err, badRes)
	}
	badRes.Body.Close()

	// Correct token -> 201
	okReq, _ := http.NewRequest(http.MethodPut, srv.URL+"/storage/files?path=test.txt", bytes.NewBufferString("hi"))
	okReq.Header.Set("X-Internal-Token", "secret-node-token")
	okRes, err := http.DefaultClient.Do(okReq)
	if err != nil || okRes.StatusCode != http.StatusCreated {
		t.Fatalf("PUT with valid token expected 201, got err=%v status=%v", err, okRes)
	}
	okRes.Body.Close()
}
