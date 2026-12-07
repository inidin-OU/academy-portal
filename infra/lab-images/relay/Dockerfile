# academy-relay (ADR 0186, 0548): a static program that environment images copy in, for the preview of a
# session without network and for its model bridge. Built once on the node; nothing runs from this image
# itself. The build runs the listen mode's tests first.
FROM golang:1.27-trixie@sha256:f18c3d73a184fb0582828510722e723b63a93f7188d11dd223d9be6f6880e65d AS build
WORKDIR /src
COPY *.go ./
RUN CGO_ENABLED=0 GOFLAGS=-buildvcs=false go mod init academy-relay && CGO_ENABLED=0 go vet ./... && CGO_ENABLED=0 go test -count=1 ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /relay .

FROM scratch
COPY --from=build /relay /relay
