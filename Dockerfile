# Multi-stage Dockerfile for CS495 Mission 2 (6-Server Distributed File Sync)

FROM golang:1.26-alpine AS builder
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY cmd ./cmd
COPY internal ./internal

RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-w -s" -o /out/storage-node ./cmd/storage-node \
 && CGO_ENABLED=0 GOOS=linux go build -ldflags="-w -s" -o /out/central-service ./cmd/central-service

FROM node:22-alpine AS web-builder
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Target: Server #2 (Main), #3 (Standby), #4 (Archived)
FROM alpine:3.21 AS storage-node
RUN apk add --no-cache ca-certificates
COPY --from=builder /out/storage-node /usr/local/bin/storage-node
ENTRYPOINT ["/usr/local/bin/storage-node"]

# Target: Server #5 (Central Distributed Service)
FROM alpine:3.21 AS central-service
RUN apk add --no-cache ca-certificates
COPY --from=builder /out/central-service /usr/local/bin/central-service
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/central-service"]

# Target: Server #1 (Web-App GUI - Next.js)
FROM node:22-alpine AS webapp
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=web-builder /web/.next/standalone ./
COPY --from=web-builder /web/.next/static ./.next/static
COPY --from=web-builder /web/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
