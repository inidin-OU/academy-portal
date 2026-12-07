FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
# PowerShell 7 (LTS) from its release archive. On Linux it has the language, pipelines, objects and
# modules, but none of Windows' own commands (registry, services, Active Directory, WMI).
ARG PWSH=7.6.10
# SHA-256 of the archives, from the release's hashes.sha256 (a new version needs both again).
ARG PWSH_SHA256_X64=e261cabc91c78a9afe8d1e5f24731ab0d38204735ab2ec94b0af55102652e10d
ARG PWSH_SHA256_ARM64=439432cdecf4418413b9a8f547e3ab4d9b40e8e4258913ec3d15fc92c67a9235
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl libicu76 libssl3t64 \
 && arch=$(dpkg --print-architecture | sed 's/amd64/x64/') \
 && curl -fsSL -o /tmp/pwsh.tgz "https://github.com/PowerShell/PowerShell/releases/download/v$PWSH/powershell-$PWSH-linux-$arch.tar.gz"  && if [ "$arch" = x64 ]; then sum=$PWSH_SHA256_X64; else sum=$PWSH_SHA256_ARM64; fi  && echo "$sum  /tmp/pwsh.tgz" | sha256sum -c - \
 && mkdir -p /opt/microsoft/powershell \
 && tar -xzf /tmp/pwsh.tgz -C /opt/microsoft/powershell \
 && chmod +x /opt/microsoft/powershell/pwsh \
 && ln -s /opt/microsoft/powershell/pwsh /usr/bin/pwsh \
 && rm /tmp/pwsh.tgz \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /work && chmod 1777 /work
