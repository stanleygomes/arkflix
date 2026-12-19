# arkflix: um contêiner com a API (arkflix-server) e o web em /app/.
# Contexto = raiz do repo: docker build -f infra/Dockerfile -t arkflix .

FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
ENV ARKFLIX_WEB_BASE=/app/
RUN npm run build

FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /arkflix-server ./cmd/arkflix-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd -r -u 1000 -m arkflix
COPY --from=build /arkflix-server /usr/local/bin/arkflix-server
COPY --from=web /web/dist /usr/share/arkflix/web
USER arkflix
ENV ARKFLIX_SERVER_ADDR=:8097 ARKFLIX_SERVER_DATA=/data ARKFLIX_SERVER_WEB_DIR=/usr/share/arkflix/web
EXPOSE 8097
VOLUME /data
HEALTHCHECK CMD ["/bin/bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8097"]
ENTRYPOINT ["arkflix-server"]
