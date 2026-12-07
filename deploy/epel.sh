# shellcheck shell=bash
# EPEL on AlmaLinux, Rocky and RHEL 9 and 10, for the packages the distribution lacks (certbot, and the
# portal's ffmpeg-free, coturn and ClamAV). Sourced by the installers; the same file in the portal and the
# admin console.
#
# AlmaLinux and Rocky carry the package epel-release in their own repositories, and it comes from
# there as before. RHEL doesn't: there it comes from the Fedora project, from the address EPEL's own
# guide names for the major version (over HTTPS, as the PostgreSQL project's repository package
# does). Every package from EPEL is then checked against the key epel-release brings (gpgcheck in
# its repository file).
epel() {
  local version
  rpm -q epel-release >/dev/null 2>&1 && return 0
  timeout 600 dnf install -y -q epel-release >/dev/null 2>&1 && return 0
  version=$(. /etc/os-release && echo "${VERSION_ID%%.*}")
  echo "epel-release isn't in this system's repositories (RHEL): from dl.fedoraproject.org"
  timeout 600 dnf install -y -q "https://dl.fedoraproject.org/pub/epel/epel-release-latest-$version.noarch.rpm" >/dev/null
}
