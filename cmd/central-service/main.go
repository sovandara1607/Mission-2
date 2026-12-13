package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"mission2-filesync/internal/api"
	"mission2-filesync/internal/auth"
	"mission2-filesync/internal/db"
	"mission2-filesync/internal/storage"
	"mission2-filesync/internal/syncer"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := flag.String("port", envOr("PORT", "8080"), "HTTP port")
	databaseURL := flag.String("database-url", envOr("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/filesync_db?sslmode=disable"), "Server #6 PostgreSQL URL")
	authSecret := flag.String("auth-secret", envOr("AUTH_SECRET", "cs495-mission2-secret"), "Token HMAC secret")
	internalToken := flag.String("internal-token", envOr("INTERNAL_TOKEN", ""), "Optional shared secret sent to storage nodes as X-Internal-Token")

	mainInternal := flag.String("main-internal", envOr("MAIN_INTERNAL_URL", "http://localhost:8002"), "Main (#2) internal URL")
	mainPublic := flag.String("main-public", envOr("MAIN_PUBLIC_URL", "http://localhost:8002"), "Main (#2) public URL")
	standbyInternal := flag.String("standby-internal", envOr("STANDBY_INTERNAL_URL", "http://localhost:8003"), "Standby (#3) internal URL")
	standbyPublic := flag.String("standby-public", envOr("STANDBY_PUBLIC_URL", "http://localhost:8003"), "Standby (#3) public URL")
	archivedInternal := flag.String("archived-internal", envOr("ARCHIVED_INTERNAL_URL", "http://localhost:8004"), "Archived (#4) internal URL")
	archivedPublic := flag.String("archived-public", envOr("ARCHIVED_PUBLIC_URL", "http://localhost:8004"), "Archived (#4) public URL")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	store, err := db.Connect(ctx, *databaseURL)
	if err != nil {
		log.Fatalf("connect database (Server #6): %v", err)
	}
	defer store.Close()

	if err := store.Migrate(ctx); err != nil {
		log.Fatalf("database migrate: %v", err)
	}

	nodes := []db.NodeSeed{
		{ID: "main", Name: "Main Storage Server (#2)", Role: storage.RoleMain, InternalURL: *mainInternal, PublicURL: *mainPublic},
		{ID: "standby", Name: "Standby Storage Server (#3)", Role: storage.RoleStandby, InternalURL: *standbyInternal, PublicURL: *standbyPublic},
		{ID: "archived", Name: "Archived Storage Server (#4)", Role: storage.RoleArchived, InternalURL: *archivedInternal, PublicURL: *archivedPublic},
	}
	if err := store.Seed(ctx, nodes); err != nil {
		log.Fatalf("database seed: %v", err)
	}

	engine := syncer.NewEngineWithToken(
		syncer.NodeEndpoint{ID: "main", Name: nodes[0].Name, Role: storage.RoleMain, InternalURL: *mainInternal, PublicURL: *mainPublic},
		syncer.NodeEndpoint{ID: "standby", Name: nodes[1].Name, Role: storage.RoleStandby, InternalURL: *standbyInternal, PublicURL: *standbyPublic},
		syncer.NodeEndpoint{ID: "archived", Name: nodes[2].Name, Role: storage.RoleArchived, InternalURL: *archivedInternal, PublicURL: *archivedPublic},
		*internalToken,
	)

	srv := api.NewServer(store, auth.NewManager(*authSecret), engine)
	if err := srv.StartScheduler(ctx); err != nil {
		log.Printf("warning: scheduler start failed: %v", err)
	}
	defer srv.StopScheduler()

	httpSrv := &http.Server{
		Addr:    ":" + *port,
		Handler: srv.Handler(),
	}

	go func() {
		log.Printf("Central Distributed Service (Server #5) listening on :%s", *port)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("central service failed: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
}
