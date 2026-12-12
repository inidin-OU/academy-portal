# shellcheck shell=bash
# The loud notice for a database dump kept unsealed (post-quantum plan 2c, the owner's decision of 11.12.2026,
# ADR 0623). Sourced by deploy/update.sh and deploy/app-update.sh. A dump stays unsealed only where no seal key is
# set up yet (dump-seal-cli.js exit 3: files not encrypted, or the update that brings the file keys); it is the way
# back for that update, and this notice makes it stand out in the output and the update's log with what to do.
# Every other seal failure stops the update instead (app_seal_dump, sealed_dump).

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

# $1: the unsealed dump. Prints to stdout, in yellow on a terminal (warn_block, deploy/ui.sh; the run's verdict lists it
# once); a caller whose stdout is captured sends it to stderr.
unsealed_dump_notice() {
  warn_block "UNSEALED BACKUP: $1 is NOT sealed: set up the seal key, run the update again, then delete it (ADR 0623)" \
    "========================================================================================" \
    "UNSEALED BACKUP: $1 is NOT sealed (readable by root only)." \
    "No seal key is set up on this server yet: files aren't encrypted, or this is the update that" \
    "brings the file keys. It stays as the way back for this update only." \
    "What to do: set up the seal key (FILES_ENCRYPTION=on with the platform's file key, docs/deploy.md," \
    "ADR 0448), run the update again, and delete this dump once a sealed one is beside it." \
    "========================================================================================"
}
