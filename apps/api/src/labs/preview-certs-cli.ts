// First: TLS 1.3 and the post-quantum hybrid for every outgoing connection (ADR 0610).
import "../commons/pq-tls-boot.js";
import { readFileSync } from "node:fs";
import { startCertGate } from "./preview-certs.js";

/**
 * The preview certificates' service (ADR 0186 addendum), run as root by
 * academy-preview-certs.service with PREVIEW_CERTIFICATES=single. It reads none of the API's
 * settings, only its own environment (/etc/academy/preview-certs.env, written by deploy/update.sh):
 * - PREVIEW_DOMAIN and PREVIEW_CERT_SOCKET;
 * - PREVIEW_CERT_GROUP: the API's group, which may connect;
 * - PREVIEW_WEBROOT, PREVIEW_TLS_DIR, PREVIEW_CERT_HOOK and PREVIEW_CERT_STATE: the folders, the hook and its record;
 * - PREVIEW_CERT_WEEKLY and ACADEMY_CERT_EMAIL.
 */
const env = (name: string, fallback?: string) => {
  const v = process.env[name] || fallback;
  if (!v) throw new Error(`${name} is missing`);
  return v;
};
const domain = env("PREVIEW_DOMAIN");
if (!/^[a-z0-9.-]+$/.test(domain)) throw new Error("PREVIEW_DOMAIN: a domain");
const group = env("PREVIEW_CERT_GROUP", "academy-api");
const gid = Number(
  readFileSync("/etc/group", "utf8")
    .split("\n")
    .find((l) => l.split(":")[0] === group)
    ?.split(":")[2],
);
if (!gid) throw new Error(`no group ${group} other than root`);
const weekly = Number(env("PREVIEW_CERT_WEEKLY", "20"));
if (!Number.isInteger(weekly) || weekly < 1 || weekly > 45) throw new Error("PREVIEW_CERT_WEEKLY: 1 to 45");

const socket = env("PREVIEW_CERT_SOCKET", "/run/academy-preview/certs.sock");
await startCertGate({
  socket,
  gid,
  domain,
  certbot: env("PREVIEW_CERTBOT", "certbot"),
  webroot: env("PREVIEW_WEBROOT", "/var/lib/academy-preview/webroot"),
  tls: env("PREVIEW_TLS_DIR", "/var/lib/academy-preview/tls"),
  hook: env("PREVIEW_CERT_HOOK"),
  state: env("PREVIEW_CERT_STATE", "/var/lib/academy-preview/state.json"),
  email: process.env.ACADEMY_CERT_EMAIL || null,
  weekly,
  log: console,
});
console.log(`academy-preview-certs: certificates for p-<16 hex>.${domain} at ${socket}, at most ${weekly} new a week`);
