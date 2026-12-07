#!/usr/bin/env python3
"""Writes deploy/docling-models.lock: the models Docling reads, each at a fixed commit
of its Hugging Face repository, every file with its hash. Reads only the Hub's metadata
(api/models/<repo>/revision/<ref>?blobs=true), never a model. RapidOCR's models come inside the
rapidocr wheel, which deploy/docling-requirements.txt already locks by hash; their SHA-256 here are
the ones rapidocr's own registry names.

    python3 scripts/pin-docling-models.py [<repo>@<ref> …]   (no arguments: the refs below)

Then commit the lock. deploy/docling-models.py fetches exactly this and stops at any difference.
"""
import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

# What docling's own `docling-tools models download` fetches by default (docling 2.151: layout with
# its ONNX export, TableFormer, the picture classifier, CodeFormula), at the refs docling names;
# folder = where docling looks under its artifacts path.
DEFAULT = [
    "docling-project/docling-layout-heron@main",
    "docling-project/docling-layout-heron-onnx@main",
    "docling-project/docling-models@v2.3.0",
    "docling-project/DocumentFigureClassifier-v2.5@main",
    "docling-project/CodeFormulaV2@main",
]
# Files docling never reads: left out.
SKIP = (".gitattributes", ".gitignore", "README.md")
SKIP_SUFFIX = (".png", ".jpg", ".md")
# The onnxruntime defaults of RapidOCR (PP-OCRv6 small, PP-OCRv4 cls), as rapidocr 3.10.0's
# default_models.yaml names them; the wheel carries the same files.
RAPIDOCR = [
    ("PP-OCRv6_det_small.onnx", "090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f"),
    ("PP-OCRv6_rec_small.onnx", "6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884"),
    ("ch_ppocr_mobile_v2.0_cls_mobile.onnx", "e47acedf663230f8863ff1ab0e64dd2d82b838fceb5957146dab185a89d6215c"),
]


def meta(repo: str, ref: str) -> dict:
    req = urllib.request.Request(f"https://huggingface.co/api/models/{repo}/revision/{ref}?blobs=true", headers={"user-agent": "academy-pin-check"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main(specs: list[str]) -> None:
    root = Path(__file__).resolve().parent.parent
    lines = [
        "# The models Docling reads, written by scripts/pin-docling-models.py: each Hugging Face",
        "# repository at one commit, every file with its hash (sha256 for LFS files, the git blob's sha1",
        "# otherwise), and RapidOCR's models out of the hash-locked rapidocr wheel. deploy/docling-models.py",
        "# fetches exactly these and stops the installation at any difference; the service then runs offline.",
        f"# Taken from the Hub's metadata on {date.today().isoformat()}, no model downloaded: the first live",
        "# installation confirms them.",
        "#   repo <repository> <commit> <folder>",
        "#   file <folder>/<path> <sha256|gitsha1>:<hex> <size>",
        "#   wheel <folder>/<file> rapidocr:models/<file> sha256:<hex>",
    ]
    for spec in specs:
        repo, ref = spec.split("@", 1)
        m = meta(repo, ref)
        folder = repo.replace("/", "--")
        lines.append(f"repo {repo} {m['sha']} {folder}")
        for f in sorted(m["siblings"], key=lambda s: s["rfilename"]):
            name = f["rfilename"]
            if name in SKIP or name.endswith(SKIP_SUFFIX):
                continue
            digest = f"sha256:{f['lfs']['sha256']}" if f.get("lfs") else f"gitsha1:{f['blobId']}"
            lines.append(f"file {folder}/{name} {digest} {f['size']}")
        print(f"{repo}@{ref} -> {m['sha']}")
    for name, sha in RAPIDOCR:
        lines.append(f"wheel RapidOcr/{name} rapidocr:models/{name} sha256:{sha}")
    (root / "deploy" / "docling-models.lock").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("deploy/docling-models.lock written")


if __name__ == "__main__":
    main(sys.argv[1:] or DEFAULT)
