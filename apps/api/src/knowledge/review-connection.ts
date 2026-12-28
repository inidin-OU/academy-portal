// The connection to a review model: an organisation's own or the platform's, probed over TLS and checked.
import { createHash } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import tls from "node:tls";
import { thirdPartyTls } from "@academy/pq-tls";
import type { KnowledgeReviewConnectionView, KnowledgeReviewManagedView, ReviewServer } from "@academy/contracts";
import { OpenAiCompatibleProvider } from "../ai/openai-compatible.js";
import type { LlmProvider } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { isPrivateAddress, outboundFetch } from "../integrations/http.js";
import { localDevelopment } from "../config.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * An organisation's review model (ADR 0482): a language model on a server of its own that reads
 * documents before anything else does. Only vLLM, Ollama and llama.cpp servers are taken, at an
 * https address with a key, never a cloud vendor's API (a list of their hosts is refused). The
 * server, its address and its certificate are kept when checked; a change asks the organisation
 * to confirm again. Nothing falls back to another model: a review model that fails stops the
 * documents that need it. The checks keep anyone from choosing a cloud vendor by mistake; an
 * organisation that hides one behind a gateway of its own does so on its own responsibility (its
 * administrator declares the server its own).
 *
 * The platform may also run a review model for an organisation in its own network (ADR 0486,
 * `knowledge_review_managed`): the operator sets it in the console, the organisation sees its model
 * but not its address or key and switches it on and off; while on, it serves in place of the
 * organisation's own. Only its calls may reach private addresses, trusting its own authority.
 */

const F_KEY = "knowledge_review_connections.api_key";
/** How long a check holds before the next use checks again. */
const RECHECK_MS = 24 * 60 * 60 * 1000;
/** How soon a review model the platform runs is tried again after it failed (ADR 0486). */
const RETRY_FAILED_MS = 15 * 60 * 1000;

/** Hosts of cloud AI vendors and gateways: never a review model. */
const VENDOR_HOSTS = [
  /(^|\.)openai\.com$/,
  /(^|\.)anthropic\.com$/,
  /(^|\.)claude\.ai$/,
  /(^|\.)mistral\.ai$/,
  /(^|\.)googleapis\.com$/,
  /(^|\.)openai\.azure\.com$/,
  /(^|\.)services\.ai\.azure\.com$/,
  /(^|\.)cognitiveservices\.azure\.com$/,
  /(^|\.)inference\.ai\.azure\.com$/,
  /^bedrock(-runtime)?\.[a-z0-9-]+\.amazonaws\.com$/,
  /(^|\.)groq\.com$/,
  /(^|\.)together\.(xyz|ai)$/,
  /(^|\.)openrouter\.ai$/,
  /(^|\.)deepseek\.com$/,
  /(^|\.)cohere\.(ai|com)$/,
  /(^|\.)perplexity\.ai$/,
  /(^|\.)fireworks\.ai$/,
  /(^|\.)x\.ai$/,
  /(^|\.)huggingface\.(co|cloud)$/,
  /(^|\.)replicate\.com$/,
  /(^|\.)deepinfra\.com$/,
  /(^|\.)cerebras\.ai$/,
  /(^|\.)sambanova\.ai$/,
  /(^|\.)novita\.ai$/,
  /(^|\.)aleph-alpha\.com$/,
  /(^|\.)scaleway\.ai$/,
  /(^|\.)ai\.cloud\.ovh\.net$/,
  /(^|\.)inference\.[a-z-]+\.ionos\.com$/,
  /(^|\.)nebius\.(ai|com)$/,
];

export class ReviewError extends Error {
  constructor(
    readonly code:
      | "https_required"
      | "vendor_not_allowed"
      | "private_address"
      | "unreachable"
      | "unauthorised"
      | "model_missing"
      | "server_unknown",
    message: string,
  ) {
    super(message);
  }
}

export interface ProbeResult {
  server: ReviewServer;
  address: string;
  certSha256: string;
}

/** What a probe reaches out with; tests give their own. */
export interface ProbeIo {
  json(url: string, apiKey: string | null): Promise<{ status: number; body: unknown }>;
  tls(host: string, port: number): Promise<{ address: string; certSha256: string }>;
}

/** The server's root: the address without a trailing /v1 and slashes. */
export const rootOf = (url: string) => url.replace(/\/+$/, "").replace(/\/v1$/, "");

/** An address a review model may have: https, no credentials in it, no cloud vendor. */
export function checkReviewUrl(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new ReviewError("https_required", "the review model needs an https address");
  if (u.username || u.password) throw new ReviewError("https_required", "no credentials in the address: give the key");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (VENDOR_HOSTS.some((re) => re.test(host)))
    throw new ReviewError("vendor_not_allowed", "a cloud vendor's API is not a review model of your own");
  return u;
}

/**
 * Checks a review model's server: it lists the model, it is vLLM, Ollama or llama.cpp, and its
 * address and certificate as seen now.
 */
export async function probeReview(
  input: { url: string; apiKey: string | null; model: string },
  io: ProbeIo = defaultIo,
): Promise<ProbeResult> {
  const u = checkReviewUrl(input.url);
  const root = rootOf(input.url);
  const models = await io.json(`${root}/v1/models`, input.apiKey).catch((err: unknown) => {
    throw new ReviewError("unreachable", `the server could not be reached: ${reason(err)}`);
  });
  if (models.status === 401 || models.status === 403)
    throw new ReviewError("unauthorised", "the server refused the key");
  if (models.status !== 200) throw new ReviewError("unreachable", `the server answered ${models.status}`);
  const list = ((models.body as { data?: { id?: string; owned_by?: string }[] })?.data ?? []).filter(Boolean);
  if (!list.some((m) => m.id === input.model))
    throw new ReviewError("model_missing", `the server doesn't offer the model ${input.model}`);
  const server = await detect(root, input.apiKey, list, io);
  if (!server) throw new ReviewError("server_unknown", "the server is neither vLLM, Ollama nor llama.cpp");
  const port = u.port ? Number(u.port) : 443;
  const seen = await io.tls(u.hostname.replace(/^\[|\]$/g, ""), port).catch((err: unknown) => {
    if (err instanceof ReviewError) throw err;
    throw new ReviewError("unreachable", `TLS failed: ${reason(err)}`);
  });
  return { server, ...seen };
}

async function detect(
  root: string,
  apiKey: string | null,
  models: { owned_by?: string }[],
  io: ProbeIo,
): Promise<ReviewServer | null> {
  const owner = models[0]?.owned_by?.toLowerCase();
  if (owner === "vllm") return "vllm";
  if (owner === "llamacpp" || owner === "llama.cpp") return "llamacpp";
  const answers = async (path: string, test: (body: Record<string, unknown>) => boolean) => {
    const r = await io
      .json(`${root}${path}`, apiKey)
      .catch(
        warnIgnored(
          "knowledge.review-check",
          "the review model's server couldn't be asked: the check shows it as not reached",
          null,
        ),
      );
    return (
      r?.status === 200 && typeof r.body === "object" && r.body !== null && test(r.body as Record<string, unknown>)
    );
  };
  if (await answers("/api/version", (b) => typeof b.version === "string")) return "ollama";
  if (await answers("/version", (b) => typeof b.version === "string")) return "vllm";
  if (await answers("/props", (b) => "default_generation_settings" in b)) return "llamacpp";
  return null;
}

/**
 * Why a connection failed. When every address of a name fails, Node gives an AggregateError
 * without a message of its own: then the attempts' messages, or its code.
 */
export function reason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.message) return err.message;
  const each = err instanceof AggregateError ? err.errors.map((e) => (e instanceof Error ? e.message : String(e))) : [];
  return each.filter(Boolean).join("; ") || ((err as { code?: string }).code ?? "no answer");
}

/** A name's addresses, all of them; tests give their own. */
export type Resolve = (host: string) => Promise<LookupAddress[]>;

/**
 * How a probe reaches out: an organisation's own server only at public addresses (outside a
 * developer's machine), the platform's own (ADR 0486) also in its network, trusting its authority.
 */
export function reviewProbeIo(opts: { allowPrivate?: boolean; ca?: string | null; resolve?: Resolve } = {}): ProbeIo {
  const allow = () => opts.allowPrivate ?? localDevelopment(process.env);
  const ca = opts.ca ?? undefined;
  return {
    async json(url, apiKey) {
      const res = await outboundFetch(url, {
        headers: { accept: "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
        allowPrivate: allow(),
        ...(ca ? { ca } : {}),
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      return { status: res.status, body };
    },
    async tls(host, port) {
      const family = isIP(host);
      const addresses = family
        ? [{ address: host, family }]
        : await (opts.resolve ?? ((name: string) => lookup(name, { all: true })))(host);
      if (!allow() && addresses.some((a) => isPrivateAddress(a.address)))
        throw new ReviewError("private_address", `${host} is a private address`);
      // Exactly the addresses checked, one after the other, IPv6 and IPv4 alike (autoSelectFamily): a
      // server that answers on one of them is reached however the name resolves, and the address kept
      // is the one its certificate was seen on.
      const pinned = (_name: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) =>
        options.all ? cb(null, addresses) : cb(null, addresses[0]?.address, addresses[0]?.family);
      // autoSelectFamily is net's (and on by default); @types/node leaves it out of tls's options.
      // TLS 1.3 (ADR 0610), the hybrid first; a server with an older OpenSSL falls back.
      const options: tls.ConnectionOptions & { autoSelectFamily: boolean } = thirdPartyTls({
        host,
        port,
        ...(family ? {} : { servername: host }),
        autoSelectFamily: true,
        lookup: pinned as NonNullable<tls.ConnectionOptions["lookup"]>,
        timeout: 10_000,
        ...(ca ? { ca } : {}),
      });
      return new Promise((done, reject) => {
        const socket = tls.connect(options, () => {
          const raw = socket.getPeerCertificate().raw;
          const address = socket.remoteAddress ?? addresses[0]?.address ?? host;
          socket.end();
          done({ address, certSha256: createHash("sha256").update(raw).digest("hex") });
        });
        socket.on("error", reject);
        socket.on("timeout", () => socket.destroy(new Error("timeout")));
      });
    },
  };
}

const defaultIo: ProbeIo = reviewProbeIo();

/** The probe of a review model the platform runs (ADR 0486): in its own network, with its authority. */
export const managedIo = (ca: string | null): ProbeIo => reviewProbeIo({ allowPrivate: true, ca });

interface Row {
  id: string;
  baseUrl: string;
  apiKey: string | null;
  model: string;
  server: ReviewServer | null;
  address: string | null;
  certSha256: string | null;
  state: "ok" | "changed" | "failed";
  checkError: string | null;
  checkedAt: Date | null;
  declaredAt: Date;
  declaredBy: string | null;
  declaredByName?: string | null;
}

export async function reviewRow(tx: Tx): Promise<Row | null> {
  const [r] = await tx<Row[]>`
    select r.id, r.base_url, r.api_key, r.model, r.server, r.address, r.cert_sha256, r.state, r.check_error, r.checked_at,
      r.declared_at, r.declared_by, a.name as declared_by_name
    from knowledge_review_connections r left join users a on a.id = r.declared_by
  `;
  return r ?? null;
}

export const reviewView = (r: Row): KnowledgeReviewConnectionView => ({
  url: r.baseUrl,
  model: r.model,
  server: r.server,
  address: r.address,
  certificate: r.certSha256 ? r.certSha256.slice(0, 16) : null,
  state: r.state,
  error: r.checkError,
  checkedAt: r.checkedAt?.toISOString() ?? null,
  declaredAt: r.declaredAt.toISOString(),
  declaredBy: r.declaredByName ?? null,
  hasKey: Boolean(r.apiKey),
});

/** Saves a review model after its check, with the administrator's declaration. */
export async function saveReview(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
  s: { url: string; apiKey: string | null; model: string; declaredBy: string },
  seen: ProbeResult,
): Promise<void> {
  const key = s.apiKey ? await keyring.encrypt(tx, tenantId, F_KEY, s.apiKey) : null;
  await tx`
    insert into knowledge_review_connections (tenant_id, base_url, api_key, model, server, address, cert_sha256, state, check_error,
      checked_at, declared_by, declared_at, updated_at)
    values (${tenantId}, ${rootOf(s.url)}, ${key}, ${s.model}, ${seen.server}, ${seen.address}, ${seen.certSha256}, 'ok', null,
      now(), ${s.declaredBy}, now(), now())
    on conflict (tenant_id) do update set base_url = excluded.base_url, api_key = excluded.api_key, model = excluded.model,
      server = excluded.server, address = excluded.address, cert_sha256 = excluded.cert_sha256, state = 'ok', check_error = null,
      checked_at = now(), declared_by = excluded.declared_by, declared_at = now(), updated_at = now()
  `;
}

/** The stored key, unsealed, for a new check or a call. */
export async function reviewKey(tx: Tx, keyring: Keyring, tenantId: string, r: Row): Promise<string | null> {
  return r.apiKey ? keyring.decrypt(tx, tenantId, F_KEY, r.apiKey) : null;
}

/** What the knowledge pipeline gets of the review model. */
export type ReviewUse =
  | { kind: "none" }
  | { kind: "ready"; provider: LlmProvider }
  | {
      kind: "unavailable";
      reason: "review_changed" | "review_failed" | "review_managed_changed" | "review_managed_failed";
    };

/**
 * The organisation's review model for the pipeline: none set, ready, or unavailable. The one the
 * platform runs for it (ADR 0486) serves while the organisation has it on, else its own. A check
 * older than a day is made again; an address or certificate that changed marks the organisation's
 * own changed (an administrator confirms again), a server that doesn't answer marks it failed.
 * `io`: the tests' own servers, for either.
 */
export async function reviewFor(sql: Sql, keyring: Keyring, tenantId: string, io?: ProbeIo): Promise<ReviewUse> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const m = await managedRow(tx);
    if (m?.orgEnabled) return managedUse(tx, keyring, m, io);
    const r = await reviewRow(tx);
    if (!r) return { kind: "none" } as const;
    const apiKey = await reviewKey(tx, keyring, tenantId, r);
    let state = r.state;
    if (state === "ok" && (!r.checkedAt || Date.now() - r.checkedAt.getTime() > RECHECK_MS)) {
      state = await recheck(tx, r, apiKey, io);
    }
    if (state !== "ok") return unavailable(state);
    const provider = new OpenAiCompatibleProvider({
      provider: "compatible",
      apiKey: apiKey ?? undefined,
      model: r.model,
      baseUrl: r.baseUrl,
    });
    return { kind: "ready", provider } as const;
  });
}

const unavailable = (state: "changed" | "failed", managed = false) =>
  ({
    kind: "unavailable",
    reason: managed
      ? state === "changed"
        ? "review_managed_changed"
        : "review_managed_failed"
      : state === "changed"
        ? "review_changed"
        : "review_failed",
  }) as const;

/** A new check: ok while server, address and certificate are as they were. */
export async function recheck(tx: Tx, r: Row, apiKey: string | null, io: ProbeIo = defaultIo): Promise<Row["state"]> {
  const { state, error } = await compare(r, apiKey, io, true);
  await tx`
    update knowledge_review_connections set state = ${state}, check_error = ${error}, checked_at = now(), updated_at = now()
    where id = ${r.id}
  `;
  return state;
}

/**
 * The server as it answers now against what was seen when it was set. `pinned`: its address and
 * certificate count too (an organisation's own server); the platform's own is trusted by its
 * authority, so a renewed certificate or a moved address doesn't stop it.
 */
async function compare(
  r: { baseUrl: string; model: string; server: ReviewServer | null; address: string | null; certSha256: string | null },
  apiKey: string | null,
  io: ProbeIo,
  pinned: boolean,
): Promise<{ state: Row["state"]; error: string | null; seen?: ProbeResult }> {
  try {
    const seen = await probeReview({ url: r.baseUrl, apiKey, model: r.model }, io);
    if (seen.server !== r.server)
      return { state: "changed", error: "the server software changed since it was set", seen };
    if (pinned && (seen.address !== r.address || seen.certSha256 !== r.certSha256))
      return { state: "changed", error: "the server's address or certificate changed since it was confirmed", seen };
    return { state: "ok", error: null, seen };
  } catch (err) {
    return { state: "failed", error: err instanceof Error ? err.message.slice(0, 300) : String(err) };
  }
}

// ── The review model the platform runs for an organisation (ADR 0486) ──

interface ManagedRow {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  caCert: string | null;
  server: ReviewServer | null;
  address: string | null;
  certSha256: string | null;
  state: "ok" | "changed" | "failed";
  checkedAt: Date | null;
  orgEnabled: boolean;
  orgSwitchedAt: Date | null;
  orgSwitchedByName: string | null;
  setAt: Date;
}

/** The review model the platform runs for the organisation of the transaction, if any. */
export async function managedRow(tx: Tx): Promise<ManagedRow | null> {
  const [m] = await tx<ManagedRow[]>`
    select m.base_url, m.api_key, m.model, m.ca_cert, m.server, m.address, m.cert_sha256, m.state, m.checked_at,
      m.org_enabled, m.org_switched_at, a.name as org_switched_by_name, m.set_at
    from knowledge_review_managed m left join users a on a.id = m.org_switched_by
  `;
  return m ?? null;
}

/**
 * What the organisation sees of it: the model and the server software, whether it is ready, and
 * its own switch. Never the address, the key, the certificate or a check's message, which would
 * name the platform's network.
 */
export const managedView = (m: ManagedRow): KnowledgeReviewManagedView => ({
  model: m.model,
  server: m.server,
  state: m.state,
  checkedAt: m.checkedAt?.toISOString() ?? null,
  setAt: m.setAt.toISOString(),
  enabled: m.orgEnabled,
  switchedAt: m.orgSwitchedAt?.toISOString() ?? null,
  switchedBy: m.orgSwitchedByName,
});

/** The organisation switches the platform's review model on or off; only its switch is its to write. */
export async function switchManaged(tx: Tx, enabled: boolean, by: string): Promise<boolean> {
  const rows = await tx`
    update knowledge_review_managed set org_enabled = ${enabled}, org_switched_by = ${by}, org_switched_at = now(), updated_at = now()
    returning 1
  `;
  return rows.length > 0;
}

/**
 * Calls to the platform's own server: in its network (the one place the platform calls a private
 * address for an organisation, set only by the operator), trusting its authority where it has one.
 */
const managedFetch = (ca: string | null): typeof fetch =>
  ((input: string | URL, init?: RequestInit) =>
    outboundFetch(input, { ...init, allowPrivate: true, ...(ca ? { ca } : {}) })) as typeof fetch;

async function managedUse(tx: Tx, keyring: Keyring, m: ManagedRow, io?: ProbeIo): Promise<ReviewUse> {
  const apiKey = m.apiKey ? keyring.openConsoleSecret(m.apiKey) : null;
  let state = m.state;
  // A failed one is tried again soon: the organisation can't, and the platform's server comes back by itself.
  const age = m.checkedAt ? Date.now() - m.checkedAt.getTime() : Infinity;
  if ((state === "ok" && age > RECHECK_MS) || (state === "failed" && age > RETRY_FAILED_MS)) {
    const now = await compare(m, apiKey, io ?? managedIo(m.caCert), false);
    state = now.state;
    // The portal may write the check, not what the operator set.
    await tx`
      update knowledge_review_managed set state = ${now.state}, check_error = ${now.error}, checked_at = now(), updated_at = now()
    `;
  }
  if (state !== "ok") return unavailable(state, true);
  const provider = new OpenAiCompatibleProvider({
    provider: "compatible",
    apiKey: apiKey ?? undefined,
    model: m.model,
    baseUrl: m.baseUrl,
    fetch: managedFetch(m.caCert),
  });
  return { kind: "ready", provider } as const;
}
