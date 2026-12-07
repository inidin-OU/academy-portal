#!/usr/bin/env bash
# Discover registered directories and maintain their bind mounts, labels and fstab entries.
# ── The folders ─────────────────────────────────────────────────────────

# This machine's roles: ACADEMY_ROLES (install.sh passes it), else roles.env's, else portal.
machine_roles() {
  local roles=${ACADEMY_ROLES:-}
  [ -n "$roles" ] || roles=$(sed -n 's/^ACADEMY_ROLES=//p' /etc/academy/roles.env 2>/dev/null | tail -1 | tr -d "\"'")
  printf '%s' "${roles:-portal}" | tr ',' ' '
}

# This repository's list, its lines for this machine's roles, into data-dir.d (so the copy in
# /usr/local/sbin and the other repositories' scripts know them too).
register_list() {
  [ -f "$own_list" ] || return 0
  local repo roles path r rest role mine
  repo=$(sed -n 's/^repo=//p' "$own_list" | head -1)
  [[ $repo =~ ^[a-z]+$ ]] || fail "$own_list names no repo=…"
  roles=$(machine_roles)
  install -d -m 755 "$data_lists"
  while read -r path r rest; do
    case $path in "" | "#"* | repo=*) continue ;; esac
    good_path "$path" || fail "$own_list: $path isn't a folder"
    mine=""
    for role in ${r//,/ }; do case " $roles " in *" $role "*) mine=1 ;; esac; [ "$role" != all ] || mine=1; done
    [ -z "$mine" ] || printf '%s %s\n' "$path" "$rest"
  done < "$own_list" > "$data_lists/$repo.list.new"
  mv -f "$data_lists/$repo.list.new" "$data_lists/$repo.list"
}

# Every folder of every list: "<folder> <mode> <owner> <units…>", each folder once.
entries() {
  local f
  for f in "$data_lists"/*.list; do [ -f "$f" ] && cat "$f"; done | awk 'NF >= 3 && !seen[$1]++'
}
folders() { entries | awk '{print $1}'; }
# Whether another folder of the lists holds <folder>: it moves with that one.
inside_listed() {
  local p=$1 t
  while read -r t; do
    [[ $p == "$t"/* ]] && return 0
  done < <(folders)
  return 1
}
entry() { entries | awk -v p="$1" '$1 == p'; }

# The folders fstab binds from DATA_DIR: lines whose source is DATA_DIR followed by the target.
bound() {
  [ -f "$fstab" ] || return 0
  awk -v d="$data" '!/^[[:space:]]*#/ && $3 == "none" && $4 ~ /(^|,)bind(,|$)/ && $1 == d $2 {print $2}' "$fstab"
}

# The folder bound that holds <folder>: itself or one above it.
covering() {
  local p=$1 t
  while read -r t; do
    [ -n "$t" ] || continue
    if [ "$p" = "$t" ] || [[ $p == "$t"/* ]]; then printf '%s' "$t"; return 0; fi
  done < <(bound)
}

# Where a folder is:
#   data     bound from DATA_DIR and mounted
#   pending  bound in fstab, not mounted (yet)
#   covered  inside a folder that is bound
#   own      a mount or link of its own (someone set it up by hand): left alone
#   empty    missing or empty: it can be bound right away
#   system   it holds data on the system disk: deploy/data-dir.sh move
where_is() {
  local p=$1 t
  t=$(covering "$p")
  if [ -n "$t" ] && [ "$t" != "$p" ]; then echo covered; return; fi
  if [ -n "$t" ]; then
    if mountpoint -q "$p" 2>/dev/null; then echo data; else echo pending; fi
    return
  fi
  if [ -L "$p" ] || mountpoint -q "$p" 2>/dev/null; then echo own; return; fi
  if [ ! -e "$p" ] || { [ -d "$p" ] && [ -z "$(ls -A "$p" 2>/dev/null)" ]; }; then echo empty; return; fi
  echo system
}

# ── SELinux, the placeholder, fstab, the mount ──────────────────────────

# A folder with its mode and owner (<user>:<group>, names or numbers); the owner only as root.
mk_dir() {
  if [ "$(id -u)" -eq 0 ]; then install -d -m "$1" -o "${2%%:*}" -g "${2##*:}" "$3"; else install -d -m "$1" "$3"; fi
}

selinux_on() { command -v selinuxenabled >/dev/null 2>&1 && selinuxenabled; }

# Under SELinux DATA_DIR<folder> is labelled as the folder is (an equivalence rule), so a relabel
# of the whole system gives its files the labels they have now. AppArmor needs nothing: its profiles
# name the folder's path, and the services reach the files through it.
label() {
  local p=$1 d=$2
  selinux_on || return 0
  if ! command -v semanage >/dev/null 2>&1 && command -v dnf >/dev/null 2>&1; then
    dnf install -y -q policycoreutils-python-utils >/dev/null 2>&1 || true
  fi
  if command -v semanage >/dev/null 2>&1; then
    semanage fcontext -l -C 2>/dev/null | grep -qx "$d = $p" || semanage fcontext -a -e "$p" "$d" ||
      warn "SELinux: no equivalence $d = $p (semanage fcontext -a -e $p $d by hand)"
    restorecon "$d" 2>/dev/null || true
  elif [ -e "$p" ]; then
    chcon --reference="$p" "$d" 2>/dev/null || true
  fi
}

# The folder beneath the mount: empty, immutable (where the file system allows it).
hold() { chattr +i "$1" 2>/dev/null || true; }
release() { chattr -i "$1" 2>/dev/null || true; }

fstab_add() {
  local p=$1
  bound | grep -qxF "$p" && return 0
  [ -f "$fstab.before-data-dir" ] || cp -p "$fstab" "$fstab.before-data-dir"
  [ -z "$(tail -c1 "$fstab")" ] || echo >> "$fstab"
  # nofail: a missing data disk doesn't stop the boot; the empty, immutable folder beneath keeps the
  # services from writing to the system disk meanwhile.
  printf '%s %s none bind,nofail,x-systemd.requires-mounts-for=%s 0 0\n' "$data$p" "$p" "$data" >> "$fstab"
}

fstab_remove() {
  local p=$1 tmp
  tmp=$(mktemp)
  awk -v s="$data$p" -v t="$p" '!($1 == s && $2 == t && $3 == "none")' "$fstab" > "$tmp"
  cat "$tmp" > "$fstab"
  rm -f "$tmp"
}

mount_folder() {
  systemctl daemon-reload 2>/dev/null || true
  mount "$1" || return 1
  mountpoint -q "$1"
}

# A missing or empty folder onto DATA_DIR: DATA_DIR<folder> made (its mode and owner those of the
# folder, or the list's for a new one), the folder beneath held, the bind in fstab, mounted.
bind_folder() {
  local p=$1 mode=$2 owner=$3 d=$data$1
  if [ -d "$p" ]; then
    mode=$(stat -c %a "$p")
    owner=$(stat -c %U:%G "$p")
  fi
  id -u "${owner%%:*}" >/dev/null 2>&1 && getent group "${owner##*:}" >/dev/null 2>&1 || owner=root:root
  install -d -m 755 "$(dirname "$d")"
  [ -d "$d" ] || mk_dir "$mode" "$owner" "$d"
  label "$p" "$d"
  [ -d "$p" ] || mk_dir "$mode" "$owner" "$p"
  hold "$p"
  fstab_add "$p"
  if ! mount_folder "$p"; then
    fstab_remove "$p"
    release "$p"
    warn "$p could not be mounted from $d: it stays on the system disk"
    return 1
  fi
  echo "$p → $d"
}
