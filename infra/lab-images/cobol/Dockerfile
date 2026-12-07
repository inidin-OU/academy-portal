FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
# COBOL with GnuCOBOL 3.2 from Debian (ADR 0521): cobc translates a program to C, gcc compiles it.
# The package's version is fixed; a new one is a version change and needs the owner's approval
# (it fails to build once Debian has replaced it, rather than taking another one silently).
ARG GNUCOBOL=3.2-3
RUN apt-get update \
 && apt-get install -y --no-install-recommends "gnucobol3=$GNUCOBOL" \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /work && chmod 1777 /work
