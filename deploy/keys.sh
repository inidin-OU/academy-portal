# shellcheck shell=bash
# This file exists in all three repositories, byte for byte: the console's deploy/keys.sh is the source, the
# portal's and the website's are copies (the portal's installer-e2e.sh fails when they differ).
#
# The keys the applications on a machine share, each in ONE file under KEYS_DIR (/etc/academy/keys, root only). A
# copy of MAIL_SETTINGS_KEY in the portal's settings was once lost, and no mail went out. So no
# application keeps a copy: its systemd unit reads the key files it needs after its own settings (EnvironmentFile=,
# read by systemd as root), and its deploy passes them to whatever it starts (node --env-file). Keys never go into the
# database: they open what is sealed there, and a dump would carry both.
#
#   CONSOLE_KMS_KEY    console-kms-key.env    seals what the console manages for the portal (the portal's ADR 0442);
#                                             the console and the portal read it, the website never
#   MAIL_SETTINGS_KEY  mail-settings-key.env  seals the platform's mail settings (the console's ADR 0003); all three
#
# The console makes them (its install.sh and deploy/update.sh); the portal and the website only read them. A server
# without the console gets root-only copies of the console server's files at the same paths.
#
#   key_file NAME              the key's file
#   key_get NAME               the key's value (empty when none)
#   key_valid VALUE            0 when it is 32 bytes in base64
#   key_set NAME VALUE         writes the key's file (root only)
#   keys_ready NAME...         0 when every named key has a valid value
#   keys_take_over FILE NAME... copies the named keys FILE has and KEYS_DIR hasn't; 1 when one in FILE differs
#   keys_drop_copies FILE      removes from FILE the shared keys KEYS_DIR holds with the same value

# Status lines and the run's verdict: deploy/ui.sh (ADR 0626). Installed elsewhere without it, the plain lines.
# shellcheck source=deploy/ui.sh
if declare -F ui_end >/dev/null; then :; elif [ -r "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh" ]; then . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"; else
  log() { printf '\n== %s\n' "$*"; }; say() { printf '%s\n' "$*"; }; ok() { printf 'OK  %s\n' "$*"; }
  warn() { printf '!! %s\n' "$*" >&2; }; err() { warn "$@"; }; fail() { printf '\n!! %s\n' "$*" >&2; exit 1; }; die() { fail "$@"; }
  ui_on_exit() { trap "$1" EXIT; }; ui_end() { :; }
fi

KEYS_DIR=${ACADEMY_KEYS_DIR:-/etc/academy/keys}
KEYS_SHARED="CONSOLE_KMS_KEY MAIL_SETTINGS_KEY"

key_file() {
  case $1 in
    CONSOLE_KMS_KEY) printf '%s/console-kms-key.env' "$KEYS_DIR" ;;
    MAIL_SETTINGS_KEY) printf '%s/mail-settings-key.env' "$KEYS_DIR" ;;
    *) err "$1 is no shared key"; return 1 ;;
  esac
}

key_from() { # $1 file, $2 name
  [ -r "$1" ] || return 0
  sed -n "s/^$2=//p" "$1" | tail -1 | tr -d "\"' \r"
}

key_get() { key_from "$(key_file "$1")" "$1"; }

key_valid() { [ "$(printf '%s' "$1" | base64 -d 2>/dev/null | wc -c)" = 32 ]; }

keys_ready() {
  local name
  for name in "$@"; do key_valid "$(key_get "$name")" || return 1; done
}

key_set() {
  local name=$1 value=$2 file tmp
  file=$(key_file "$name") || return 1
  key_valid "$value" || { err "$name isn't 32 bytes in base64: not written"; return 1; }
  install -d -m 700 "$KEYS_DIR"
  tmp=$(umask 077 && mktemp "$file.XXXXXX")
  printf '# %s, shared by the applications on this machine (deploy/keys.sh). Root only; keep a copy elsewhere:\n# what it sealed can'"'"'t be opened without it.\n%s=%s\n' "$name" "$name" "$value" > "$tmp"
  chown root:root "$tmp" 2>/dev/null || true
  chmod 600 "$tmp" && mv -f "$tmp" "$file"
}

keys_take_over() {
  local file=$1 name theirs ours differ=0
  shift
  for name in "$@"; do
    theirs=$(key_from "$file" "$name")
    [ -n "$theirs" ] || continue
    ours=$(key_get "$name")
    if [ -z "$ours" ]; then
      key_set "$name" "$theirs" && echo "$name: taken over from $file into $(key_file "$name")"
    elif [ "$ours" != "$theirs" ]; then
      warn "$name in $file differs from $(key_file "$name"): one of them opens what was sealed, the other doesn't"
      differ=1
    fi
  done
  return "$differ"
}

keys_drop_copies() {
  local file=$1 name pattern="" tmp
  [ -f "$file" ] || return 0
  for name in $KEYS_SHARED; do
    [ -n "$(key_from "$file" "$name")" ] || continue
    [ "$(key_from "$file" "$name")" = "$(key_get "$name")" ] || continue
    pattern+="${pattern:+|}$name"
  done
  [ -n "$pattern" ] || return 0
  tmp=$(umask 077 && mktemp "$file.XXXXXX")
  grep -vE "^($pattern)=" "$file" > "$tmp" || true
  chown --reference="$file" "$tmp" 2>/dev/null || true
  chmod --reference="$file" "$tmp" 2>/dev/null || chmod 600 "$tmp"
  mv -f "$tmp" "$file"
  echo "${pattern//|/, }: no copy in $file any more (the one source is $KEYS_DIR)"
}
