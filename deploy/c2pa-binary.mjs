#!/usr/bin/env node
// Fetches the native part of @contentauth/c2pa-node for this machine and checks it (ADR 0290):
//   node deploy/c2pa-binary.mjs <folder>
// Downloads the release zip named in deploy/c2pa-binaries.json, refuses it unless its SHA-256 is the
// pinned one, and writes the one file in it to <folder>/<version>/index.node (atomically). Prints the
// file's path; the API finds it through C2PA_LIBRARY_PATH. Already there and checked: nothing is
// fetched. The package's own install script (which downloads the same file without any check) never runs.
import { createHash } from "node:crypto";
import {
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { arch, platform } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const pins = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "c2pa-binaries.json"), "utf8"));
const folder = process.argv[2];
if (!folder) {
  console.error("usage: node deploy/c2pa-binary.mjs <folder>");
  process.exit(2);
}

const target = {
  "linux-x64": "x86_64-unknown-linux-gnu",
  "linux-arm64": "aarch64-unknown-linux-gnu",
  "darwin-x64": "x86_64-apple-darwin",
  "darwin-arm64": "aarch64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
}[`${platform()}-${arch()}`];
const sha = target && pins.sha256[target];
const file = target && pins.files[target];
if (!sha || !file) {
  console.error(`no checked C2PA binary for ${platform()}-${arch()}`);
  process.exit(3);
}

const dest = join(folder, pins.version, "index.node");
// A prior installer may have left an archive-hash marker. Always verify the bytes at the load path.
async function matchesInstalled(path, pin) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size !== pin.nativeBytes) return false;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path, { end: pin.nativeBytes })) hash.update(chunk);
    return hash.digest("hex") === pin.nativeSha256;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

if (await matchesInstalled(dest, file)) {
  console.log(dest);
  process.exit(0);
}

const url = pins.url.replaceAll("{version}", pins.version).replaceAll("{platform}", target);
const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
if (!res.ok) {
  console.error(`download failed: ${res.status} ${url}`);
  process.exit(4);
}
/** Read exactly the release's pinned byte length, including when the server omits Content-Length. */
async function readArchive(response, length) {
  const bytes = Buffer.alloc(length);
  let offset = 0;
  for await (const chunk of response.body) {
    if (chunk.length > length - offset) throw new Error("C2PA archive exceeds its pinned length");
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== length) throw new Error("C2PA archive is shorter than its pinned length");
  return bytes;
}
const zip = await readArchive(res, file.archiveBytes);
const got = createHash("sha256").update(zip).digest("hex");
if (got !== sha) {
  console.error(`refused: SHA-256 ${got} is not the pinned ${sha} (${url})`);
  process.exit(5);
}

/** The single file in the zip, from its central directory (sizes there are always set). */
function onlyFile(buf, nativeBytes) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("bad central directory");
    const method = buf.readUInt16LE(at + 10),
      size = buf.readUInt32LE(at + 20),
      plain = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28),
      extra = buf.readUInt16LE(at + 30),
      comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString();
    at += 46 + nameLength + extra + comment;
    if (name.endsWith("/")) continue;
    if (name !== "index.node" || plain !== nativeBytes) throw new Error("unexpected C2PA archive member");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    const out = method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: nativeBytes }) : null;
    if (!out || out.length !== plain) throw new Error(`cannot read ${name}`);
    return out;
  }
  throw new Error("empty zip");
}

const binary = onlyFile(zip, file.nativeBytes);
if (createHash("sha256").update(binary).digest("hex") !== file.nativeSha256) {
  throw new Error("C2PA binary does not match the pinned native SHA-256");
}
mkdirSync(dirname(dest), { recursive: true });
// Separate staging directories let concurrent installers publish the same verified file independently.
const staging = mkdtempSync(join(dirname(dest), ".c2pa-"));
try {
  const temporary = join(staging, "index.node");
  writeFileSync(temporary, binary, { flag: "wx", mode: 0o644 });
  renameSync(temporary, dest);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
console.log(dest);
