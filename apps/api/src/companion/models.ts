// The on-device models of the learning app (ADR 0392): fetched from their source into the store and offered.
import { createHash, randomBytes } from "node:crypto";
import { statfs } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { CompactSign, exportJWK, generateKeyPair, importJWK, type JWK } from "jose";
import {
  MODEL_CATALOG_JWS_TYPE,
  MODEL_CATALOG_VALID_SECONDS,
  type ModelCapability,
  type ModelCatalogEntry,
  type ModelCatalogKeysResponse,
  type ModelCatalogPayload,
} from "@academy/contracts";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { outboundFetch } from "../integrations/http.js";
import type { ObjectStore } from "../storage/store.js";
import { holdErrors, pipeOn } from "../storage/streams.js";
import { debugIgnored, failedWith, ignoreCancelFailure, warnIgnored } from "../logging/ignored.js";

/**
 * The learning app's model catalog (ADR 0378). The platform team lists models in the console; the
 * portal fetches each file from its source, checks size and SHA-256, and keeps it in its store. The
 * app gets a signed list of the listed models whose file is there and downloads them from here.
 */

export interface ModelRow {
  id: string;
  displayName: string;
  family: string;
  format: "gguf" | "litertlm";
  provider: string;
  licenseSpdx: string;
  licenseUrl: string;
  modelCardUrl: string | null;
  minRamMb: number;
  fileName: string;
  sizeBytes: string; // bigint
  sha256: string;
  sourceUrl: string;
  listed: boolean;
  state: "pending" | "fetching" | "ready" | "failed";
  version: string | null;
  parameterCount: string | null; // bigint
  quantization: string | null;
  contextTokens: number | null;
  languages: string[];
  capabilities: ModelCapability[];
  summaryDe: string | null;
  summaryEn: string | null;
  releasedOn: Date | string | null;
}

/** What the model is (ADR 0392): only the fields the console filled in. */
export function modelDetails(m: ModelRow): Partial<ModelCatalogEntry> {
  const summary = { ...(m.summaryDe ? { de: m.summaryDe } : {}), ...(m.summaryEn ? { en: m.summaryEn } : {}) };
  const released = m.releasedOn instanceof Date ? m.releasedOn.toISOString().slice(0, 10) : m.releasedOn;
  return {
    ...(m.version ? { version: m.version } : {}),
    ...(m.parameterCount ? { parameterCount: Number(m.parameterCount) } : {}),
    ...(m.quantization ? { quantization: m.quantization } : {}),
    ...(m.contextTokens ? { contextTokens: m.contextTokens } : {}),
    ...(m.languages?.length ? { languages: m.languages } : {}),
    ...(m.capabilities?.length ? { capabilities: m.capabilities } : {}),
    ...(Object.keys(summary).length ? { summary } : {}),
    ...(released ? { releasedOn: released } : {}),
  };
}

/** Where a model's file lives in the store: a new hash gets a new place, so cleaning up never meets the new file. */
export const modelPrefix = (m: { id: string; sha256: string }) => `companion-models/${m.id}/${m.sha256.slice(0, 16)}`;
export const modelKey = (m: { id: string; sha256: string; fileName: string }) => `${modelPrefix(m)}/${m.fileName}`;
export const modelFileUrl = (apiUrl: string, m: { id: string; fileName: string }) =>
  `${apiUrl}/v1/companion/models/${encodeURIComponent(m.id)}/files/${encodeURIComponent(m.fileName)}`;

// ── Signing ──────────────────────────────────────────────────────────────

interface KeyRow {
  kid: string;
  privateKey: Buffer;
  publicJwk: JWK;
}

/** The active signing key, made once on first use (P-256; the private key sealed by the platform's key service). */
async function activeKey(sql: Sql, kms: PlatformKms): Promise<KeyRow> {
  const pick = () =>
    sql<KeyRow[]>`select kid, private_key, public_jwk from companion_catalog_keys where retired_at is null`;
  const [row] = await pick();
  if (row) return row;
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('companion-catalog-key'))`;
    const [again] = await tx<
      KeyRow[]
    >`select kid, private_key, public_jwk from companion_catalog_keys where retired_at is null`;
    if (again) return again;
    const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
    const kid = randomBytes(12).toString("base64url");
    const publicJwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
    const sealed = kms.sealSecret(JSON.stringify({ ...(await exportJWK(privateKey)), kid, alg: "ES256" }));
    await tx`insert into companion_catalog_keys (kid, private_key, public_jwk) values (${kid}, ${sealed}, ${tx.json(publicJwk)})`;
    return { kid, privateKey: sealed, publicJwk };
  }) as Promise<KeyRow>;
}

/** The public keys, the active one first (also retired ones: an app may still ship with one). */
export async function catalogKeys(sql: Sql, kms: PlatformKms): Promise<ModelCatalogKeysResponse> {
  await activeKey(sql, kms);
  const rows = await sql<{ publicJwk: ModelCatalogKeysResponse["keys"][number] }[]>`
    select public_jwk from companion_catalog_keys order by retired_at is null desc, created_at desc
  `;
  return { keys: rows.map((r) => r.publicJwk) };
}

/** What the app may download now: listed models whose file is in the store. */
export async function catalogPayload(sql: Sql, apiUrl: string, now = new Date()): Promise<ModelCatalogPayload> {
  const rows = await sql<
    ModelRow[]
  >`select * from companion_models where listed and state = 'ready' order by display_name, id`;
  const [state] = await sql<{ version: string }[]>`select version from companion_catalog_state`;
  const models: ModelCatalogEntry[] = rows.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    family: m.family,
    format: m.format,
    provider: m.provider,
    license: { spdx: m.licenseSpdx, url: m.licenseUrl },
    modelCard: m.modelCardUrl,
    minRamMb: m.minRamMb,
    files: [{ name: m.fileName, sizeBytes: Number(m.sizeBytes), sha256: m.sha256, url: modelFileUrl(apiUrl, m) }],
    ...modelDetails(m),
  }));
  return {
    catalogVersion: Number(state?.version ?? 0),
    origin: apiUrl,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + MODEL_CATALOG_VALID_SECONDS * 1000).toISOString(),
    models,
  };
}

/** A document for the learning app as a compact JWS with the platform's companion key (ES256): the model catalog, policy profiles, tool facts. */
export async function signCompanionDocument(
  sql: Sql,
  kms: PlatformKms,
  typ: string,
  payload: unknown,
): Promise<string> {
  const key = await activeKey(sql, kms);
  const jwk = JSON.parse(kms.openSecret(key.privateKey)) as JWK;
  const privateKey = await importJWK(jwk, "ES256");
  return new CompactSign(new TextEncoder().encode(JSON.stringify(payload)))
    .setProtectedHeader({ alg: "ES256", kid: key.kid, typ })
    .sign(privateKey);
}

/** The catalog as a compact JWS (ES256, `typ: model-catalog+jws`). */
export async function signedCatalog(sql: Sql, kms: PlatformKms, apiUrl: string, now = new Date()): Promise<string> {
  return signCompanionDocument(sql, kms, MODEL_CATALOG_JWS_TYPE, await catalogPayload(sql, apiUrl, now));
}

// ── Serving a file ───────────────────────────────────────────────────────

/** A listed, fetched model by its id and file name; null for anything else. */
export async function servableModel(sql: Sql, id: string, fileName: string): Promise<ModelRow | null> {
  const [row] = await sql<ModelRow[]>`
    select * from companion_models where id = ${id} and file_name = ${fileName} and listed and state = 'ready'
  `;
  return row ?? null;
}

/** `Range: bytes=a-b` / `bytes=a-` / `bytes=-n` → [start, end] inclusive; null: whole file; "bad": unsatisfiable. */
export function parseRange(header: string | undefined, size: number): [number, number] | null | "bad" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null; // several ranges or junk: the whole file, as RFC 9110 allows
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "bad";
    return [Math.max(0, size - n), size - 1];
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return "bad";
  return [start, end];
}

/** A read stream over the stored file, or null when it is not there with the expected size. */
export async function openModelFile(
  store: ObjectStore,
  m: ModelRow,
  range: [number, number] | null,
): Promise<Readable | null> {
  if ((await store.size(modelKey(m))) !== Number(m.sizeBytes)) return null;
  return store.get(modelKey(m), range ? { start: range[0], end: range[1] } : undefined);
}

// ── Fetching from the source ─────────────────────────────────────────────

export interface FetchDeps {
  sql: Sql;
  store: ObjectStore;
  storageDir: string;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  allowPrivate?: boolean;
  /** Free space that must stay after the file (default 5 GiB). */
  reserveBytes?: number;
  fetchImpl?: typeof outboundFetch;
}

const FETCH_TIMEOUT_MS = 3 * 60 * 60 * 1000;
/** A fetch older than this is taken as dead (a restart): fetched anew. */
const STALE_FETCH = "4 hours";
const PROGRESS_EVERY_MS = 5000;

/** Removes the files of deleted or changed rows, except one a current row still uses. */
export async function sweepModelFiles(sql: Sql, store: ObjectStore): Promise<number> {
  const gone = await sql<{ objectKey: string; inUse: boolean }[]>`
    select c.object_key, exists (
      select 1 from companion_models m where 'companion-models/' || m.id || '/' || left(m.sha256, 16) = c.object_key
    ) as in_use
    from companion_model_cleanup c order by c.queued_at limit 50
  `;
  for (const g of gone) {
    if (!g.inUse) await store.deletePrefix(g.objectKey);
    await sql`delete from companion_model_cleanup where object_key = ${g.objectKey}`;
  }
  return gone.length;
}

/** Fetches the next pending model's file (one at a time); false when there was none. */
export async function fetchNextModel(deps: FetchDeps): Promise<boolean> {
  const { sql } = deps;
  const [m] = await sql<ModelRow[]>`
    update companion_models set state = 'fetching', fetch_started_at = now(), fetched_bytes = 0, error = null
    where id = (
      select id from companion_models
      where state = 'pending' or (state = 'fetching' and fetch_started_at < now() - ${STALE_FETCH}::interval)
      order by created_at limit 1 for update skip locked
    )
    returning *
  `;
  if (!m) return false;
  const fail = async (message: string) => {
    await deps.store
      .deletePrefix(modelPrefix(m))
      .catch(warnIgnored("companion.model-files", "a failed model's fetched files couldn't be removed from the store"));
    await sql`update companion_models set state = 'failed', error = ${message.slice(0, 500)}
      where id = ${m.id} and sha256 = ${m.sha256} and state = 'fetching'`;
  };
  try {
    const size = Number(m.sizeBytes);
    const reserve = deps.reserveBytes ?? 5 * 1024 ** 3;
    const fs = await statfs(deps.storageDir);
    if (fs.bavail * fs.bsize < size + reserve) {
      await fail(`not enough disk space: ${size + reserve} bytes needed, ${fs.bavail * fs.bsize} free`);
      return true;
    }
    const res = await (deps.fetchImpl ?? outboundFetch)(m.sourceUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      ...(deps.allowPrivate === undefined ? {} : { allowPrivate: deps.allowPrivate }),
    });
    if (!res.ok || !res.body) {
      await fail(`the source answered ${res.status}`);
      return true;
    }
    const length = res.headers.get("content-length");
    if (length !== null && Number(length) !== size) {
      await res.body.cancel().catch(ignoreCancelFailure);
      await fail(`the source sends ${length} bytes, ${size} expected`);
      return true;
    }
    const hash = createHash("sha256");
    let received = 0;
    let lastReport = Date.now();
    let reporting: Promise<unknown> = Promise.resolve();
    const tap = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        hash.update(chunk);
        received += chunk.length;
        if (Date.now() - lastReport >= PROGRESS_EVERY_MS) {
          lastReport = Date.now();
          const n = received;
          reporting = reporting
            .then(() => sql`update companion_models set fetched_bytes = ${n} where id = ${m.id} and state = 'fetching'`)
            .catch(debugIgnored("companion.model-progress", "the fetch's progress couldn't be noted; the next one is"));
        }
        cb(null, chunk);
      },
    });
    // A network drop mid-download fails the store's write instead of the process (ADR 0519).
    const body = holdErrors(
      pipeOn(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream<Uint8Array>), tap),
    );
    await deps.store.put(modelKey(m), body, { maxBytes: size });
    await reporting;
    const actual = hash.digest("hex");
    if (received !== size || actual !== m.sha256) {
      await fail(
        `the file does not match: ${received} bytes with SHA-256 ${actual}, expected ${size} bytes with ${m.sha256}`,
      );
      return true;
    }
    const [done] = await sql`
      update companion_models set state = 'ready', fetched_bytes = ${received}, fetched_at = now(), error = null
      where id = ${m.id} and sha256 = ${m.sha256} and state = 'fetching' returning id
    `;
    // Changed or deleted meanwhile: the trigger queued this file for cleanup already.
    if (!done) deps.log.warn({ model: m.id }, "model changed while it was fetched; the fetched file is dropped");
  } catch (err) {
    deps.log.error({ err, model: m.id }, "model fetch failed");
    await fail(err instanceof Error ? err.message : String(err)).catch(
      failedWith(
        "companion.model-fail-note",
        "a failed model fetch couldn't be noted: the model stays in fetching",
        undefined,
        { log: deps.log, fields: { model: m.id } },
      ),
    );
  }
  return true;
}
