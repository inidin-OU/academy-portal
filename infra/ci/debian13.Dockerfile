# Debian 13 with systemd as PID 1, as a server boots, for the installer's end-to-end tests in CI
# (infra/ci/installer-e2e.sh, installer-move-e2e.sh, ADR 0444): the database server's provision, the
# portal's server, a lab node, the old server of the move. Nothing of ours is on it.
FROM debian:trixie@sha256:3cda3ca472ce45507a5109c6a3907093e24d9ae67d55954c9a07a45665dafba2 AS systemd
ENV container=docker
# CI only: three proxies in round robin; apt (here and in install.sh on these machines) tries a
# failed download again soon instead of giving up or waiting long.
RUN printf '%s\n' 'Acquire::Retries "20";' 'Acquire::Retries::Delay::Maximum "5";' \
    'Acquire::http::Timeout "10";' 'Acquire::https::Timeout "10";' > /etc/apt/apt.conf.d/80-ci-retries
RUN apt-get update -qq \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
    systemd systemd-sysv dbus iproute2 hostname procps ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && systemctl mask getty.target console-getty.service systemd-firstboot.service systemd-udevd.service \
    systemd-udev-trigger.service systemd-logind.service systemd-timesyncd.service
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
