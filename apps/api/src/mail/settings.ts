import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { Sql } from "../db/client.js";

/*
 * The platform's mail as the admin console saves it (the console's ADR 0002 and 0003, here ADR 0452
 * and 0455): one SMTP server or Microsoft 365 in the console's mail_settings (schema `platform`, read
 * through academy_platform_reader), its secrets sealed with MAIL_SETTINGS_KEY. Read live, at most 30 s
 * old, no restart. Nothing else: no SMTP_URL or M365_* from the settings file, no Postfix.
 */

/** How old what the portal read may be. */
export const MAIL_CACHE_MS = 30_000;

export type MailRoute = "smtp" | "m365";
export type SmtpTls = "implicit" | "starttls" | "none";

/** The console's mail settings, secrets still sealed. */
export interface StoredMail {
  route: MailRoute;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpTls: SmtpTls | null;
  smtpUser: string | null;
  smtpPassword: Buffer | null;
  m365TenantId: string | null;
  m365ClientId: string | null;
  m365Sender: string | null;
  m365ClientSecret: Buffer | null;
  fromAddress: string;
  fromName: string;
  updatedAt: Date;
}

export interface MailSnapshot {
  stored: StoredMail | null;
  /** The console is older than its ADR 0003 (no separate SMTP fields): nothing can be sent. */
  consoleTooOld: boolean;
}

/** One read of the console's tables; a table that isn't there (an older console) reads as empty. */
export async function readMail(sql: Sql): Promise<MailSnapshot> {
  const [has] = await sql<{ settings: boolean; direct: boolean }[]>`
    select to_regclass('mail_settings') is not null as settings,
      exists (select from pg_attribute where attrelid = to_regclass('mail_settings') and attname = 'smtp_tls' and not attisdropped) as direct`;
  const [stored] = has?.direct
    ? await sql<StoredMail[]>`
        select route, smtp_host, smtp_port, smtp_tls, smtp_user, smtp_password, m365_tenant_id, m365_client_id, m365_sender, m365_client_secret,
          from_address, from_name, updated_at
        from mail_settings`
    : [];
  return { stored: stored ?? null, consoleTooOld: !!has?.settings && !has.direct };
}

const cache = new WeakMap<Sql, { at: number; value: Promise<MailSnapshot> }>();

/** The snapshot at most MAIL_CACHE_MS old, per database connection. */
export function mailSnapshot(sql: Sql): Promise<MailSnapshot> {
  const hit = cache.get(sql);
  if (hit && Date.now() - hit.at <= MAIL_CACHE_MS) return hit.value;
  const value = readMail(sql);
  cache.set(sql, { at: Date.now(), value });
  // A failed read isn't kept: the next send asks again.
  value.catch(() => cache.delete(sql));
  return value;
}

/** After a change the caller knows of (the tests). */
export function forgetMail(sql: Sql): void {
  cache.delete(sql);
}

const MAIL_PREFIX = Buffer.from("MK1");
const MAIL_AAD = "mail-secret";

/** Whether a value is sealed with the mail key (`MK1` | iv | tag | ciphertext, AAD "mail-secret", the console's ADR 0003). */
export const isMailSealed = (sealed: Buffer | null | undefined) =>
  !!sealed && sealed.length > MAIL_PREFIX.length + 28 && sealed.subarray(0, MAIL_PREFIX.length).equals(MAIL_PREFIX);

export function openMailSecret(key: Buffer, sealed: Buffer): string {
  if (!isMailSealed(sealed))
    throw new Error("the mail secret isn't sealed with MAIL_SETTINGS_KEY yet (the console re-seals it at its start)");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(3, 15), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(MAIL_AAD));
  decipher.setAuthTag(sealed.subarray(15, 31));
  return Buffer.concat([decipher.update(sealed.subarray(31)), decipher.final()]).toString("utf8");
}

/** As the console seals (its mail-send.ts sealMail); the tests. */
export function sealMailSecret(key: Buffer, secret: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(MAIL_AAD));
  const body = Buffer.concat([cipher.update(Buffer.from(secret, "utf8")), cipher.final()]);
  return Buffer.concat([MAIL_PREFIX, iv, cipher.getAuthTag(), body]);
}

/**
 * A loopback or private address, the only place an SMTP server may be reached without TLS:
 * localhost, 127/8, 10/8, 172.16/12, 192.168/16, ::1, fc00::/7. A
 * host name never counts. The same rule as the console's.
 */
export function privateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost") return true;
  const v = isIP(h);
  if (v === 4) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (v === 6) return h === "::1" || /^f[cd][0-9a-f]{0,2}:/.test(h);
  return false;
}

/** Why the saved settings can't send now, or null: the console's notReady, the same rule. */
export function notReady(m: MailSnapshot, key: Buffer | null): string | null {
  const s = m.stored;
  if (m.consoleTooOld) return "the admin console is older than its ADR 0003: update it first";
  if (!s) return "no mail is set up under Mail in the admin console";
  if (!key)
    return "MAIL_SETTINGS_KEY is missing (the admin console's /etc/academy/keys/mail-settings-key.env, read by the API's unit): the sealed mail settings can't be opened";
  if (s.route === "smtp") {
    if (!s.smtpHost || !s.smtpPort || !s.smtpTls)
      return "the SMTP server isn't complete under Mail (or the console hasn't re-sealed it yet)";
    if (s.smtpTls === "none" && !privateHost(s.smtpHost))
      return "TLS is required for an SMTP server outside the private network";
    if (s.smtpPassword && !isMailSealed(s.smtpPassword))
      return "the console hasn't re-sealed the SMTP password yet (its start does)";
    return null;
  }
  if (!s.m365TenantId || !s.m365ClientId || !s.m365Sender || !s.m365ClientSecret)
    return "Microsoft 365 isn't complete under Mail";
  if (!isMailSealed(s.m365ClientSecret))
    return "the console hasn't re-sealed the Microsoft 365 secret yet (its start does)";
  return null;
}

/** "Name" <address> for a From line. */
export const fromLine = (name: string, address: string) =>
  name ? `"${name.replace(/["\\\r\n]/g, "")}" <${address}>` : address;
