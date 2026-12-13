package auth

import (
	"testing"

	"mission2-filesync/internal/db"
)

func TestPasswordAndTokenLifecycle(t *testing.T) {
	hash, err := HashPassword("admin123")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !VerifyPassword(hash, "admin123") {
		t.Fatal("expected password to verify")
	}
	if VerifyPassword(hash, "wrong") {
		t.Fatal("expected wrong password to fail")
	}

	deptID := 2
	mgr := NewManager("test-secret")
	tok, err := mgr.Sign(db.User{
		ID:           7,
		Username:     "alice",
		Role:         "user",
		DepartmentID: &deptID,
	})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}

	claims, err := mgr.Verify(tok)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if claims.UserID != 7 || claims.Username != "alice" || claims.Role != "user" || claims.DepartmentID == nil || *claims.DepartmentID != 2 {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	if _, err := mgr.Verify(tok + "tamper"); err == nil {
		t.Fatal("expected tampered token to be rejected")
	}
}
