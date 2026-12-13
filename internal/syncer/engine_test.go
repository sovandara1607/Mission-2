package syncer

import (
	"context"
	"net/http/httptest"
	"testing"

	"mission2-filesync/internal/storage"
)

func TestFourTestCasesInSyncEngine(t *testing.T) {
	nMain, err := storage.NewNode(storage.Config{NodeID: "main", Name: "Main", Role: storage.RoleMain, DataDir: t.TempDir(), PublicURL: "http://main"})
	if err != nil {
		t.Fatal(err)
	}
	nStandby, err := storage.NewNode(storage.Config{NodeID: "standby", Name: "Standby", Role: storage.RoleStandby, DataDir: t.TempDir(), PublicURL: "http://standby"})
	if err != nil {
		t.Fatal(err)
	}
	nArchived, err := storage.NewNode(storage.Config{NodeID: "archived", Name: "Archived", Role: storage.RoleArchived, DataDir: t.TempDir(), PublicURL: "http://archived"})
	if err != nil {
		t.Fatal(err)
	}

	sMain := httptest.NewServer(nMain.Handler())
	defer sMain.Close()
	sStandby := httptest.NewServer(nStandby.Handler())
	defer sStandby.Close()
	sArchived := httptest.NewServer(nArchived.Handler())
	defer sArchived.Close()

	eng := NewEngine(
		NodeEndpoint{ID: "main", Name: "Main", Role: storage.RoleMain, InternalURL: sMain.URL, PublicURL: sMain.URL},
		NodeEndpoint{ID: "standby", Name: "Standby", Role: storage.RoleStandby, InternalURL: sStandby.URL, PublicURL: sStandby.URL},
		NodeEndpoint{ID: "archived", Name: "Archived", Role: storage.RoleArchived, InternalURL: sArchived.URL, PublicURL: sArchived.URL},
	)
	ctx := context.Background()

	// TC#1: Create folder "Private folder" on all 3 servers
	if _, err := eng.CreateFolderAll(ctx, "Private folder"); err != nil {
		t.Fatalf("TC#1 CreateFolderAll failed: %v", err)
	}
	cmp1, err := eng.CompareAllServers(ctx)
	if err != nil || !cmp1.AllIdentical || len(cmp1.Main.Folders) != 1 || cmp1.Main.Folders[0] != "Private folder" {
		t.Fatalf("TC#1 Compare failed: %+v err=%v", cmp1, err)
	}

	// TC#2: Upload files into "Private folder" -> replicated to #2, #3, #4 (with versioning on #4)
	if _, up1, err := eng.UploadFileAll(ctx, "Private folder/report.txt", []byte("annual report v1")); err != nil || up1.VersionNumber != 1 {
		t.Fatalf("TC#2 upload report.txt failed: err=%v up=%+v", err, up1)
	}
	if _, _, err := eng.UploadFileAll(ctx, "Private folder/notes.txt", []byte("meeting notes")); err != nil {
		t.Fatalf("TC#2 upload notes.txt failed: %v", err)
	}
	cmp2, err := eng.CompareAllServers(ctx)
	if err != nil || !cmp2.AllIdentical || len(cmp2.Archived.Files) != 2 {
		t.Fatalf("TC#2 Compare failed: identical=%v files=%d err=%v", cmp2.AllIdentical, len(cmp2.Archived.Files), err)
	}

	// TC#3: Remove report.txt -> removed from #2 Main and #3 Standby, preserved on #4 Archived
	if _, err := eng.DeleteFileMainAndStandby(ctx, "Private folder/report.txt"); err != nil {
		t.Fatalf("TC#3 delete failed: %v", err)
	}
	cmp3, err := eng.CompareAllServers(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if cmp3.AllIdentical {
		t.Fatal("TC#3 expected drift because report.txt is preserved on #4 Archived")
	}
	if len(cmp3.Main.Files) != 1 || len(cmp3.Standby.Files) != 1 || len(cmp3.Archived.Files) != 2 {
		t.Fatalf("TC#3 unexpected file counts: main=%d standby=%d archived=%d", len(cmp3.Main.Files), len(cmp3.Standby.Files), len(cmp3.Archived.Files))
	}

	// TC#4: Click "Sync" -> full one-direction sync makes all 3 active servers identical while preserving .versions on #4
	syncRes, err := eng.SyncFromMain(ctx, "all", ModeFullSync)
	if err != nil {
		t.Fatalf("TC#4 SyncFromMain failed: %v", err)
	}
	if !syncRes.AllIdentical || syncRes.FilesPruned != 1 {
		t.Fatalf("TC#4 unexpected sync result: %+v", syncRes)
	}
	cmp4, err := eng.CompareAllServers(ctx)
	if err != nil || !cmp4.AllIdentical {
		t.Fatalf("TC#4 expected all 3 servers identical after Sync: %+v err=%v", cmp4.Drifts, err)
	}
	if len(cmp4.Archived.Versions) != 2 {
		t.Fatalf("TC#4 expected 2 immutable archived version snapshots preserved, got %d", len(cmp4.Archived.Versions))
	}
}
