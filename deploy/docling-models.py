"""Puts Docling's models into place, exactly as deploy/docling-models.lock names them, and
checks every file: each Hugging Face repository at its pinned commit, every file against its hash,
RapidOCR's models copied out of the installed (hash-locked) rapidocr package. Any difference stops it
with exit code 1 and leaves nothing half there; deploy/install-docling.sh then keeps the environment
it had. docling.service reads only this folder and runs offline (HF_HUB_OFFLINE=1).

Run with Docling's own Python (huggingface_hub comes with it), as the user docling:
    /opt/docling/bin/python -I deploy/docling-models.py <lock> <models folder>

Every file is checked on every run (a few seconds for about 1.4 GB); what is missing or wrong is
fetched again from the pinned commit and checked once more.
"""
import hashlib
import shutil
import sys
from pathlib import Path


def fail(msg: str) -> None:
    print(f"!! Docling's models: {msg}", file=sys.stderr)
    sys.exit(1)


def digest(path: Path, kind: str) -> str:
    h = hashlib.sha256() if kind == "sha256" else hashlib.sha1()
    if kind == "gitsha1":
        # git's blob id: sha1 of "blob <size>\0" and the content (files kept in git, not in LFS).
        h.update(b"blob %d\0" % path.stat().st_size)
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_lock(lock: Path):
    repos, files, wheel = [], {}, []
    for n, line in enumerate(lock.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split()
        if parts[0] == "repo" and len(parts) == 4 and len(parts[2]) == 40:
            repos.append((parts[1], parts[2], parts[3]))
        elif parts[0] == "file" and len(parts) == 4:
            kind, _, hexd = parts[2].partition(":")
            files[parts[1]] = (kind, hexd, int(parts[3]))
        elif parts[0] == "wheel" and len(parts) == 4:
            pkg, _, inner = parts[2].partition(":")
            kind, _, hexd = parts[3].partition(":")
            wheel.append((parts[1], pkg, inner, kind, hexd))
        else:
            fail(f"{lock}:{n} can't be read: {line}")
    if not repos or not files:
        fail(f"{lock} names no models")
    return repos, files, wheel


def ok(path: Path, kind: str, hexd: str) -> bool:
    return path.is_file() and digest(path, kind) == hexd


def main(lock: Path, out: Path) -> None:
    repos, files, wheel = read_lock(lock)
    out.mkdir(parents=True, exist_ok=True)

    for repo, commit, folder in repos:
        wanted = {rel: spec for rel, spec in files.items() if rel.startswith(folder + "/")}
        if not wanted:
            fail(f"{repo}: no files in the lock")
        bad = [rel for rel, (kind, hexd, _) in wanted.items() if not ok(out / rel, kind, hexd)]
        if not bad:
            continue
        # Only the files of the lock, from the pinned commit (never a branch or a tag).
        names = [rel[len(folder) + 1:] for rel in wanted]
        try:
            from huggingface_hub import snapshot_download

            snapshot_download(repo_id=repo, revision=commit, local_dir=out / folder, allow_patterns=names)
        except Exception as err:  # noqa: BLE001 — any failure stops the installation the same way
            fail(f"{repo}@{commit} could not be fetched: {err}")
        for rel, (kind, hexd, _) in wanted.items():
            if not ok(out / rel, kind, hexd):
                (out / rel).unlink(missing_ok=True)
                fail(f"{rel} isn't the file pinned in {lock.name} ({kind} {hexd[:12]}…): the installation stops")
        print(f"Docling's models: {repo} at {commit[:12]}, {len(wanted)} files checked")

    for rel, pkg, inner, kind, hexd in wheel:
        target = out / rel
        if ok(target, kind, hexd):
            continue
        import importlib.util

        spec = importlib.util.find_spec(pkg)
        if not spec or not spec.origin:
            fail(f"{pkg} isn't installed in Docling's environment")
        # The package's own copy (rapidocr/models/…), installed by its hash from the lock.
        source = Path(spec.origin).parent / inner
        if not ok(source, kind, hexd):
            fail(f"{source} isn't the file pinned in {lock.name}: the installation stops")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        print(f"Docling's models: {rel} from {pkg}")

    print(f"Docling's models: as {lock.name} names them ({len(files) + len(wheel)} files checked)")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        fail("usage: docling-models.py <lock> <models folder>")
    main(Path(sys.argv[1]), Path(sys.argv[2]))
