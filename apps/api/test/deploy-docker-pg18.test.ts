// Guard (ADR 0622): the Docker variant runs PostgreSQL 18 from versions.json, and an installation from before is
// copied over once from PostgreSQL 17's volume, which stays as it was; a failed copy removes the new volume.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

describe("the Docker variant on PostgreSQL 18", () => {
  it("runs the PostgreSQL image versions.json pins, with its data in a volume of its own", () => {
    const pinned = read("versions.json").match(/"postgres":\s*"(pgvector\/pgvector:[^"]+)"/)?.[1];
    expect(pinned).toMatch(/-pg18-trixie@sha256:[0-9a-f]{64}$/);
    const compose = read("deploy/docker/compose.yml");
    expect(compose).toContain(`image: ${pinned}`);
    expect(compose).toContain("volumes: [pgdata18:/var/lib/postgresql]");
    // PostgreSQL 17's volume isn't named: compose never makes or removes it.
    expect(compose).not.toMatch(/^\s+pgdata:/m);
    expect(compose).not.toContain("/var/lib/postgresql/data");
  });

  it("moves the database before anything else of the update, with the image that wrote it", () => {
    const end = read("deploy/install/docker-end.sh");
    const update = end.slice(end.indexOf("docker_update() {"));
    expect(update.indexOf("docker_pg18_move")).toBeGreaterThan(0);
    expect(update.indexOf("docker_pg18_move")).toBeLessThan(update.indexOf("pull --quiet"));
    expect(read("install.sh")).toContain("deploy/install/docker-pg18.sh");
    const move = read("deploy/install/docker-pg18.sh");
    const old = move.match(/^PG17_IMAGE=(.+)$/m)?.[1];
    expect(read("versions.json")).toContain(old);
    expect(old).toMatch(/-pg17-trixie@sha256:/);
  });

  /** docker_pg18_move in bash with a stand-in docker: `volumes` exist; `copy` ok, or the row counts differ. */
  function move(volumes: string[], copy: "ok" | "differs" = "ok") {
    const script = `
log() { echo "== $*"; }; warn() { echo "!! $*"; }
here=/nonexistent
. "${root.replace(/\\/g, "/")}/deploy/install/docker-pg18.sh"
vols=" ${volumes.join(" ")} "
docker() {
  echo "docker $*" >> "$calls"
  case "$1 $2" in
    "volume inspect") case "$vols" in *" $3 "*) return 0 ;; *) return 1 ;; esac ;;
    "volume rm") echo "removed $3" ;;
    "exec academy-portal-pg17-move") [ "$3" != pg_isready ] || return 0
      case "$*" in *pg_dumpall*) echo "-- dump" ;; *string_agg*) echo "q" ;; *) echo "public.users 3" ;; esac ;;
    "exec -i") case "$*" in *string_agg*) echo "q" ;; *) echo "public.users 3" ;; esac ;;
  esac
  return 0
}
compose() {
  echo "compose $*" >> "$calls"
  case "$*" in
    *string_agg*) echo q ;;
    "exec -T postgres psql -X -qtA"*) echo "public.users ${copy === "ok" ? 3 : 2}" ;;
    "exec -T postgres psql -X -q "*) cat > /dev/null ;;
  esac
  return 0
}
calls=$(mktemp); POSTGRES_PASSWORD=pw
docker_pg18_move compose 2>&1 > /dev/null; echo "rc=$?"; cat "$calls"`;
    const r = spawnSync(
      bash,
      ["-c", script.replace("here=/nonexistent", `here=$(mktemp -d); mkdir -p "$here/deploy/docker"`)],
      {
        encoding: "utf8",
      },
    );
    return r.stdout + r.stderr;
  }

  it("does nothing on a new installation or once PostgreSQL 18 holds the data", () => {
    expect(move([])).toMatch(/^rc=0\ndocker volume inspect academy-portal_pgdata\n$/);
    const done = move(["academy-portal_pgdata", "academy-portal_pgdata18"]);
    expect(done).toContain("rc=0");
    expect(done).not.toContain("pg_dumpall");
  });

  it("copies PostgreSQL 17's data into 18 once, and leaves the old volume as it was", () => {
    const out = move(["academy-portal_pgdata"]);
    expect(out).toContain("rc=0");
    expect(out).toContain("compose stop");
    expect(out).toMatch(
      /docker run -d --name academy-portal-pg17-move --network none -v academy-portal_pgdata:\/var\/lib\/postgresql\/data/,
    );
    expect(out).toContain("compose up -d --wait postgres");
    expect(out).toContain("pg_dumpall -U postgres --clean --if-exists");
    expect(out).not.toContain("volume rm");
  });

  it("removes the new volume and stops the update when the copy differs", () => {
    const out = move(["academy-portal_pgdata"], "differs");
    expect(out).toContain("rc=1");
    expect(out).toContain("docker volume rm academy-portal_pgdata18");
    expect(out).not.toContain("docker volume rm academy-portal_pgdata\n");
  });
});
