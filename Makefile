.PHONY: all build build-linux test docker-up docker-down docker-logs clean

all: build

build:
	@echo "Building Go binaries into bin/ and Next.js web/..."
	@mkdir -p bin
	go build -o bin/storage-node ./cmd/storage-node
	go build -o bin/central-service ./cmd/central-service
	cd web && npm run build && cp -R public .next/standalone/public && mkdir -p .next/standalone/.next && cp -R .next/static .next/standalone/.next/static
	@echo "Built: bin/storage-node, bin/central-service, web/.next"

build-linux:
	@echo "Cross-compiling static Linux AMD64 binaries into bin/linux/..."
	@mkdir -p bin/linux
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-w -s" -o bin/linux/storage-node ./cmd/storage-node
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-w -s" -o bin/linux/central-service ./cmd/central-service
	@echo "Linux binaries ready in bin/linux/"

web-dev:
	cd web && npm run dev

web-start:
	cd web && PORT=3000 HOSTNAME=0.0.0.0 node .next/standalone/server.js

test:
	go test -v -count=1 ./...

docker-up:
	docker compose up --build -d
	@echo "All 6 servers are running:"
	@echo "  #1 Web-App GUI:       http://localhost:3000"
	@echo "  #5 Central Service:   http://localhost:8080"
	@echo "  #2 Main Storage:      http://localhost:8002"
	@echo "  #3 Standby Storage:   http://localhost:8003"
	@echo "  #4 Archived Storage:  http://localhost:8004"
	@echo "  #6 PostgreSQL DB:     localhost:5432"

docker-down:
	docker compose down -v

docker-logs:
	docker compose logs -f

clean:
	rm -rf bin/ data/ logs/ web/.next/
