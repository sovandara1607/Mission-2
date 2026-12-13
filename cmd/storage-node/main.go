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

	"mission2-filesync/internal/storage"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	nodeID := flag.String("id", envOr("NODE_ID", "main"), "Unique storage node ID")
	name := flag.String("name", envOr("NODE_NAME", "Main Storage Server"), "Display name")
	role := flag.String("role", envOr("NODE_ROLE", storage.RoleMain), "Role: main | standby | archived")
	port := flag.String("port", envOr("PORT", "8002"), "HTTP listen port")
	dataDir := flag.String("data-dir", envOr("DATA_DIR", "./data/main"), "Data directory path")
	publicURL := flag.String("public-url", envOr("PUBLIC_URL", ""), "Public base URL")
	internalToken := flag.String("internal-token", envOr("INTERNAL_TOKEN", ""), "Optional shared secret for X-Internal-Token auth")
	flag.Parse()

	if *publicURL == "" {
		*publicURL = "http://localhost:" + *port
	}

	node, err := storage.NewNode(storage.Config{
		NodeID:        *nodeID,
		Name:          *name,
		Role:          *role,
		Port:          *port,
		DataDir:       *dataDir,
		PublicURL:     *publicURL,
		InternalToken: *internalToken,
	})
	if err != nil {
		log.Fatalf("failed to initialize storage node: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	addr := ":" + *port
	httpSrv := &http.Server{
		Addr:              addr,
		Handler:           node.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("Storage Node [%s | role=%s] listening on %s (dir=%s, public=%s)", *nodeID, *role, addr, *dataDir, *publicURL)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server stopped: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
}
