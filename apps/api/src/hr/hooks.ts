import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { withTenant } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { HrDeps } from "./sync.js";
import { verifyFrappeSignature } from "./frappe.js";
import { verifyFactorialChallenge } from "./factorial.js";
import { verifyBobSignature } from "./hibob.js";

export const F_HR_HOOK_SECRETS = "hr_connections.hook_secrets";
export interface HrHookSecrets {
  current: string;
  previous: { value: string; expiresAt: string } | null;
}
const invalid = () => new HttpError(401, "invalid_webhook", "Invalid HR webhook signature.");
const Event = z.object({
  company_id: z.string().min(1).max(200),
  event_name: z.string().min(1).max(200),
  occurred_at: z.iso.datetime({ offset: true }),
  payload: z.record(z.string(), z.unknown()),
});
const relevant = new Set([
  "person.created",
  "person.updated",
  "person.deleted",
  "employment.created",
  "employment.updated",
  "employment.deleted",
  "employment.started",
  "employment.terminated",
]);

/** Personio signs the timestamp and exact bytes. The secret is used verbatim. */
export function verifyPersonioSignature(
  raw: Buffer,
  timestamp: string | undefined,
  signatures: string | undefined,
  secrets: HrHookSecrets,
  now = new Date(),
): void {
  if (!timestamp || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(timestamp)) throw invalid();
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time) || Math.abs(now.getTime() - time) > 300_000) throw invalid();
  const candidates = (signatures ?? "").split(",").map((s) => s.trim());
  if (!candidates.length || candidates.length > 4 || candidates.some((s) => !/^[a-f0-9]{64}$/.test(s))) throw invalid();
  const keys = [secrets.current];
  if (secrets.previous && Date.parse(secrets.previous.expiresAt) > now.getTime()) keys.push(secrets.previous.value);
  let valid = false;
  for (const key of keys) {
    const expected = createHmac("sha256", key)
      .update(timestamp + ".")
      .update(raw)
      .digest();
    for (const signature of candidates) valid = timingSafeEqual(expected, Buffer.from(signature, "hex")) || valid;
  }
  if (!valid) throw invalid();
}

/** Acknowledge only after the receipt and pending sequence commit together. No remote HR call. */
export async function receivePersonioWebhook(
  deps: HrDeps,
  connectionId: string,
  raw: Buffer,
  timestamp: string | undefined,
  signature: string | undefined,
): Promise<void> {
  const [found] = await deps.sql<
    { tenantId: string }[]
  >`select tenant_id from hr_connections where id = ${connectionId}`;
  if (!found) throw invalid();
  await withTenant(deps.sql, { tenantId: found.tenantId }, async (tx) => {
    // A busy sync should cause a retryable response, not exceed Personio's 3-second ACK budget.
    await tx`set local lock_timeout = '1000ms'`;
    await tx`set local statement_timeout = '1500ms'`;
    await tx`select id from tenants where id = ${found.tenantId} for update`;
    const [c] = await tx<{ hookSecrets: unknown; hookCompanyId: string | null }[]>`
      select hook_secrets, hook_company_id from hr_connections where id = ${connectionId} for update`;
    if (!c?.hookSecrets || !c.hookCompanyId) throw invalid();
    const secrets = await deps.keyring.openJson<HrHookSecrets>(tx, found.tenantId, F_HR_HOOK_SECRETS, c.hookSecrets);
    verifyPersonioSignature(raw, timestamp, signature, secrets, deps.clock?.() ?? new Date());
    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new HttpError(400, "invalid_webhook", "Invalid JSON.");
    }
    const event = Event.safeParse(payload);
    if (!event.success) throw new HttpError(400, "invalid_webhook", "Invalid Personio event.");
    if (event.data.company_id !== c.hookCompanyId) throw invalid();
    if (!relevant.has(event.data.event_name)) return;
    // Only a digest is retained, never the webhook's personnel payload.
    const digest = createHash("sha256").update(raw).digest("hex");
    const [receipt] = await tx`insert into hr_hook_receipts (tenant_id, connection_id, event_hash)
      values (${found.tenantId}, ${connectionId}, ${digest}) on conflict do nothing returning event_hash`;
    if (receipt)
      await tx`update hr_connections set hook_requested_seq = hook_requested_seq + 1, hook_received_at = now()
      where id = ${connectionId}`;
  });
}

/**
 * Frappe HRMS (ADR 0060), Factorial and HiBob (ADR 0064): any verified change asks for a run. Only a
 * digest is kept; the payload, which may hold personal data, is dropped at once.
 */
export async function receiveVerifiedWebhook(
  deps: HrDeps,
  connectionId: string,
  raw: Buffer,
  kind: "frappe" | "factorial" | "hibob",
  verify: (secrets: string[]) => boolean,
): Promise<void> {
  const [found] = await deps.sql<
    { tenantId: string }[]
  >`select tenant_id from hr_connections where id = ${connectionId} and kind = ${kind}`;
  if (!found) throw invalid();
  await withTenant(deps.sql, { tenantId: found.tenantId }, async (tx) => {
    await tx`set local lock_timeout = '1000ms'`;
    await tx`set local statement_timeout = '1500ms'`;
    await tx`select id from tenants where id = ${found.tenantId} for update`;
    const [c] = await tx<
      { hookSecrets: unknown }[]
    >`select hook_secrets from hr_connections where id = ${connectionId} for update`;
    if (!c?.hookSecrets) throw invalid();
    const secrets = await deps.keyring.openJson<HrHookSecrets>(tx, found.tenantId, F_HR_HOOK_SECRETS, c.hookSecrets);
    const now = deps.clock?.() ?? new Date();
    const keys = [
      secrets.current,
      ...(secrets.previous && Date.parse(secrets.previous.expiresAt) > now.getTime() ? [secrets.previous.value] : []),
    ];
    if (!verify(keys)) throw invalid();
    const digest = createHash("sha256").update(raw).digest("hex");
    const [receipt] = await tx`insert into hr_hook_receipts (tenant_id, connection_id, event_hash)
      values (${found.tenantId}, ${connectionId}, ${digest}) on conflict do nothing returning event_hash`;
    if (receipt)
      await tx`update hr_connections set hook_requested_seq = hook_requested_seq + 1, hook_received_at = now()
      where id = ${connectionId}`;
  });
}

/** One address per connection; the system it belongs to decides how the call is signed. */
export async function receiveHrWebhook(
  deps: HrDeps,
  connectionId: string,
  raw: Buffer,
  header: (name: string) => string | undefined,
): Promise<void> {
  const [c] = await deps.sql<{ kind: string }[]>`select kind from hr_connections where id = ${connectionId}`;
  if (c?.kind === "frappe")
    return receiveVerifiedWebhook(deps, connectionId, raw, "frappe", (keys) =>
      verifyFrappeSignature(raw, header("x-frappe-webhook-signature"), keys),
    );
  if (c?.kind === "factorial")
    return receiveVerifiedWebhook(deps, connectionId, raw, "factorial", (keys) =>
      verifyFactorialChallenge(header("x-factorial-wh-challenge"), keys),
    );
  if (c?.kind === "hibob")
    return receiveVerifiedWebhook(deps, connectionId, raw, "hibob", (keys) =>
      verifyBobSignature(raw, header("bob-signature"), keys),
    );
  return receivePersonioWebhook(
    deps,
    connectionId,
    raw,
    header("x-personio-webhook-timestamp"),
    header("x-personio-webhook-signature"),
  );
}
