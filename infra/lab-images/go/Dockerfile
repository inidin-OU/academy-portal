FROM golang:1.27-trixie@sha256:f18c3d73a184fb0582828510722e723b63a93f7188d11dd223d9be6f6880e65d
# The same settings as the runs (apps/api/src/labs/container-sandbox.ts), so they find the warm cache.
ENV GOCACHE=/opt/go-cache GOTOOLCHAIN=local GOPROXY=off GOFLAGS=-buildvcs=false CGO_ENABLED=0
COPY warm.go /tmp/warm.go
# Compiles the packages beginners use once, so a run only builds its own code and links.
RUN cd /tmp && go build -o /dev/null warm.go && rm warm.go \
 && chmod -R a+rwX /opt/go-cache \
 && mkdir -p /work && chmod 1777 /work
