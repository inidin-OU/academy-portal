# Debian 12 or Ubuntu 24.04 with systemd as PID 1, as a server boots, for the public install test
# (infra/ci/public-install-e2e.sh): BASE is the system's image, pinned by its digest there. Debian 13 has
# its own (debian13.Dockerfile, the maintainers' installer test's). Nothing of ours is on it.
ARG BASE
FROM ${BASE} AS systemd
ENV container=docker
# apt (here and in the installers on these machines) tries a failed download again soon.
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
