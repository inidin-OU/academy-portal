# Rocky Linux 9 or AlmaLinux 10 with systemd as PID 1, as a server boots, for the public install test
# (infra/ci/public-install-e2e.sh): BASE is the system's image, pinned by its digest there. Nothing of ours
# is on it. curl-minimal gives way to curl, which the installers expect.
ARG BASE
FROM ${BASE} AS systemd
ENV container=docker
# dnf (here and in the installers on these machines) tries a failed download again soon.
RUN printf '%s\n' 'retries=20' 'timeout=15' >> /etc/dnf/dnf.conf
RUN dnf install -y -q --allowerasing systemd dbus iproute hostname procps-ng ca-certificates curl \
    findutils tar gzip xz which \
  && dnf clean all \
  && systemctl mask getty.target console-getty.service systemd-firstboot.service systemd-udevd.service \
    systemd-udev-trigger.service systemd-logind.service
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
