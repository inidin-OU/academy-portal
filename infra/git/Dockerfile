# academy-git (ADR 0188): git http-backend for the Git area. deploy/update.sh runs it as one long-lived
# container under gVisor, without network and with a read-only root; it sees only the repositories
# (/repos). The API calls git in it with `docker exec` for each request.
FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache git && adduser -D -H -u 10001 git
COPY --chmod=0555 hooks/ /academy/hooks/
USER 10001:10001
ENV HOME=/tmp GIT_CONFIG_NOSYSTEM=1
WORKDIR /repos
CMD ["sleep", "2147483647"]
