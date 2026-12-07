#!/usr/bin/env node
// Refreshes the C2PA trust lists the portal checks Content Credentials against (ADR 0295, ADR 0417):
//   node deploy/c2pa-trust-list.mjs <commit of c2pa-org/conformance-public>
// Fetches trust-list/C2PA-TRUST-LIST.pem and C2PA-TSA-TRUST-LIST.pem at exactly that commit and writes them, with where
// they came from, to apps/api/src/media/c2pa-trust-list.ts: the source and the subjects there, the certificates in
// parts under c2pa-trust-list/ (each well under the 500-line limit), joined again by that module. Review the diff
// (which CAs came and went) and commit it. The list is the C2PA's, licensed CC BY 4.0.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * About the most PEM lines one part file holds (a part can run over by up to one certificate); a longer list is cut
 * into parts of about equal length.
 */
const PART_LINES = 400;

const commit = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(commit ?? "")) {
  console.error("usage: node deploy/c2pa-trust-list.mjs <40-digit commit of c2pa-org/conformance-public>");
  process.exit(2);
}
/** One list of the repository at that commit, checked to be certificates and nothing else. */
async function list(name) {
  const url = `https://raw.githubusercontent.com/c2pa-org/conformance-public/${commit}/trust-list/${name}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    console.error(`download failed: ${res.status} ${url}`);
    process.exit(4);
  }
  const pem = (await res.text()).replace(/\r\n/g, "\n");
  const certificates = pem.match(/-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----/g) ?? [];
  if (certificates.length < 5 || pem.includes("`") || pem.includes("${")) {
    console.error(`${name} is no trust list`);
    process.exit(5);
  }
  const subjects = pem
    .split("\n")
    .filter((l) => /^Subject\s/.test(l))
    .map((l) => l.replace(/^Subject\s+/, ""));
  return { certificates, subjects, sha: createHash("sha256").update(pem).digest("hex") };
}

/**
 * The certificates in parts of about equal length, whole certificates only and in their order: a certificate goes
 * to the part its first line falls in.
 */
function parts(certificates) {
  const lines = certificates.map((c) => c.split("\n").length);
  const total = lines.reduce((a, b) => a + b, 0);
  const count = Math.ceil(total / PART_LINES);
  const out = Array.from({ length: count }, () => []);
  let start = 0;
  certificates.forEach((c, i) => {
    out[Math.min(count - 1, Math.floor((start * count) / total))].push(c);
    start += lines[i];
  });
  return out.filter((p) => p.length);
}

/** A subject list as the module holds it: one subject per line, each with a comma. */
const subjectList = (subjects) =>
  subjects.length ? `[\n${subjects.map((s) => `  ${JSON.stringify(s)},\n`).join("")}]` : "[]";

/** One part file: a header, and the certificates as one string that ends with a newline. */
const partFile = (what, name, index, count, certificates) => `/**
 * The C2PA trust list of ${what}, part ${index} of ${count}, as PEM. Cut into parts only to keep each
 * file short. Written by deploy/c2pa-trust-list.mjs; don't edit by hand (© C2PA, CC BY 4.0).
 */

/** Part ${index} of the ${what}' certificates, as PEM. */
export const ${name} = \`${certificates.join("\n")}
\`;
`;

const ca = await list("C2PA-TRUST-LIST.pem");
// The time-stamp authorities whose time-stamps count as trusted (ADR 0417): checked with the signers.
const tsa = await list("C2PA-TSA-TRUST-LIST.pem");
const media = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "api", "src", "media");
const folder = join(media, "c2pa-trust-list");
mkdirSync(folder, { recursive: true });
// The parts of an earlier run go: a shorter list has fewer.
for (const f of readdirSync(folder)) if (/^(ca|tsa)-\d+\.ts$/.test(f)) rmSync(join(folder, f));

const imports = [];
/** `export const name = A + B + …;` laid out as Prettier lays it out at 120 columns, so a fresh run stays format-clean. */
function joinedConst(name, parts) {
  const flat = parts.join(" + ");
  if (`export const ${name} = ${flat};`.length <= 120) return `export const ${name} = ${flat};`;
  if (`  ${flat};`.length <= 120) return `export const ${name} =\n  ${flat};`;
  return `export const ${name} =\n${parts.map((p) => `  ${p}`).join(" +\n")};`;
}

/** Writes a list's parts and answers the names that join them again. */
function writeParts(prefix, what, constant, certificates) {
  const cut = parts(certificates);
  const names = cut.map((_, i) => `${constant}_PART_${i + 1}`);
  cut.forEach((p, i) => {
    writeFileSync(join(folder, `${prefix}-${i + 1}.ts`), partFile(what, names[i], i + 1, cut.length, p));
    imports.push(`import { ${names[i]} } from "./c2pa-trust-list/${prefix}-${i + 1}.js";`);
  });
  return names;
}
const caJoined = writeParts("ca", "claim signers' certification authorities", "C2PA_CA", ca.certificates);
const tsaJoined = writeParts("tsa", "time-stamp authorities", "C2PA_TSA", tsa.certificates);

const out = `/**
 * The C2PA trust lists: the certification authorities whose claim signing certificates count as
 * trusted (ADR 0295), and the time-stamp authorities whose time-stamps do (ADR 0417). Written by
 * deploy/c2pa-trust-list.mjs; don't edit by hand. The certificates are in parts under c2pa-trust-list/.
 * Source: c2pa-org/conformance-public, trust-list/C2PA-TRUST-LIST.pem and C2PA-TSA-TRUST-LIST.pem at ${commit}
 * (© C2PA, CC BY 4.0). ${ca.certificates.length} and ${tsa.certificates.length} certificates, SHA-256 of the files ${ca.sha} and ${tsa.sha}.
 */
${imports.join("\n")}

/** The commit of c2pa-org/conformance-public the lists were taken at. */
export const C2PA_TRUST_LIST_SOURCE = "${commit}";

/** Whose certificates these are, for the status pages. */
export const C2PA_TRUST_LIST_SUBJECTS: readonly string[] = ${subjectList(ca.subjects)};

/** The claim signers' certification authorities, as PEM, one certificate after the other. */
${joinedConst("C2PA_TRUST_LIST", caJoined)}

/** Whose time-stamp certificates these are, for the status pages. */
export const C2PA_TSA_TRUST_LIST_SUBJECTS: readonly string[] = ${subjectList(tsa.subjects)};

/** The time-stamp authorities, as PEM, one certificate after the other. */
${joinedConst("C2PA_TSA_TRUST_LIST", tsaJoined)}
`;
writeFileSync(join(media, "c2pa-trust-list.ts"), out);
console.log(
  `${join(media, "c2pa-trust-list.ts")}: ${ca.certificates.length} + ${tsa.certificates.length} certificates from ${commit}`,
);
