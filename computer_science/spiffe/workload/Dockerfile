FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
RUN CGO_ENABLED=0 go build -o /workload .

FROM alpine:3.22
RUN apk add --no-cache openssl curl jq
COPY --from=ghcr.io/spiffe/spire-agent:1.16.0 /opt/spire/bin/spire-agent /usr/local/bin/spire-agent
COPY --from=build /workload /usr/local/bin/workload
ENV SPIFFE_ENDPOINT_SOCKET=unix:///run/spire/sockets/agent.sock
# 실습 명령을 exec로 실행하려고 컨테이너만 띄워 둔다
CMD ["sleep", "infinity"]
