import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Sql, Tx } from "../db/client.js";
import { addMonthsLocal } from "../time/calendar.js";
import { now } from "../time/clock.js";
import { zoneOf } from "../time/zones.js";

/**
 * The erasure log (ADR 0316): which membership, account or organisation (ADR 0330) was
 * erased and when, ids only.
 * Backups are kept up to 12 months; a restored one brings erased people back. So every erasure is
 * written to the log in its own transaction, the API keeps a copy of the log in a file outside the
 * database and the files store (ERASURE_LOG_FILE), and after a restore the erasures the file knows
 * but the database doesn't are run again (`replayErasures`, at the start of the API's background
 * work and by `erasure-log-cli.js replay`).
 */
export interface ErasureEntry {
  id: string;
  kind: "membership" | "account" | "organisation";
  tenantId: string | null;
  userId: string | null;
  accountId: string | null;
  erasedAt: string;
}

/** Entries older than this go: no backup is older than 12 months, so none can bring them back. */
export const KEEP_MONTHS = 13;

/** Writes an entry in the erasure's transaction (the application role may only insert). `id`: a replay keeps the entry's id. */
export async function logErasure(
  tx: Tx,
  e: {
    id?: string;
    kind: ErasureEntry["kind"];
    tenantId?: string | null;
    userId?: string | null;
    accountId?: string | null;
    erasedAt?: string;
  },
): Promise<string> {
  const id = e.id ?? randomUUID();
  await tx`
    insert into erasure_log (id, kind, tenant_id, user_id, account_id, erased_at)
    values (${id}, ${e.kind}, ${e.tenantId ?? null}, ${e.userId ?? null}, ${e.accountId ?? null}, ${e.erasedAt ?? new Date().toISOString()})
    on conflict do nothing`;
  return id;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOrNull = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

/** Lines of the file that are entries; anything else is skipped (a half-written line, a stray edit). */
export function parseErasureLog(text: string): ErasureEntry[] {
  const out: ErasureEntry[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line) as Record<string, unknown>;
      const e: ErasureEntry = {
        id: idOrNull(v.id)!,
        kind: v.kind as ErasureEntry["kind"],
        tenantId: idOrNull(v.tenantId),
        userId: idOrNull(v.userId),
        accountId: idOrNull(v.accountId),
        erasedAt: String(v.erasedAt),
      };
      if (!e.id || Number.isNaN(Date.parse(e.erasedAt))) continue;
      if (
        e.kind === "membership"
          ? !(e.userId && e.tenantId)
          : e.kind === "account"
            ? !e.accountId
            : e.kind !== "organisation" || !e.tenantId
      )
        continue;
      out.push(e);
    } catch {
      // not an entry
    }
  }
  return out;
}

async function readFileEntries(file: string): Promise<ErasureEntry[]> {
  try {
    return parseErasureLog(await readFile(file, "utf8"));
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") return [];
    throw err;
  }
}

async function tableEntries(sql: Sql): Promise<ErasureEntry[]> {
  const rows = await sql<
    {
      id: string;
      kind: ErasureEntry["kind"];
      tenantId: string | null;
      userId: string | null;
      accountId: string | null;
      erasedAt: Date;
    }[]
  >`
    select id, kind, tenant_id, user_id, account_id, erased_at from erasure_log order by erased_at, id`;
  return rows.map((r) => ({ ...r, erasedAt: r.erasedAt.toISOString() }));
}

/** KEEP_MONTHS before now, at the same time of day in the platform zone (ADR 0535, stage 1: the platform's own log). */
export const erasureLogCutoff = (at: Date = now()) => addMonthsLocal(zoneOf("operation"), at, -KEEP_MONTHS);
const cutoff = () => erasureLogCutoff();

/**
 * Brings the file up to date: what it had and what the table has, never fewer (a restored, older
 * table can't shorten it), without entries older than 13 months. The table loses those too. Written
 * whole into a temporary file and renamed, readable by the API's user only. Returns the entries.
 */
export async function saveErasureLog(sql: Sql, file: string): Promise<ErasureEntry[]> {
  const before = cutoff();
  await sql`delete from erasure_log where erased_at < ${before}`;
  const byId = new Map<string, ErasureEntry>();
  for (const e of [...(await readFileEntries(file)), ...(await tableEntries(sql))]) byId.set(e.id, e);
  const entries = [...byId.values()]
    .filter((e) => new Date(e.erasedAt) >= before)
    .sort((a, b) => a.erasedAt.localeCompare(b.erasedAt) || a.id.localeCompare(b.id));
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.part-${process.pid}-${Date.now()}`;
  await writeFile(tmp, entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : ""), {
    mode: 0o600,
  });
  await rename(tmp, file);
  return entries;
}

/** The entries in the file that the database doesn't have: what a restore undid. */
export async function missingErasures(sql: Sql, file: string): Promise<ErasureEntry[]> {
  const inFile = (await readFileEntries(file)).filter((e) => new Date(e.erasedAt) >= cutoff());
  if (!inFile.length) return [];
  const known = new Set(
    (await sql<{ id: string }[]>`select id from erasure_log where id in ${sql(inFile.map((e) => e.id))}`).map(
      (r) => r.id,
    ),
  );
  return inFile
    .filter((e) => !known.has(e.id))
    .sort((a, b) => a.erasedAt.localeCompare(b.erasedAt) || a.id.localeCompare(b.id));
}
