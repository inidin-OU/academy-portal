// Slack's Web API: calls with the app's token, its scopes and the check of Slack's request signatures.
import { createHmac, timingSafeEqual } from "node:crypto";
import { ProviderError } from "../integrations/http.js";

import type { SlackEndpoints } from "./endpoints.js";
import { unreadBody } from "../logging/ignored.js";

export { defaultSlackEndpoints, type SlackEndpoints } from "./endpoints.js";

/** Bot scopes only: direct messages and finding people by email. No channel history is ever read. */
/** im:history lets the app read the direct messages people send it, for the knowledge bot (ADR 0090). */
export const SLACK_SCOPES = ["chat:write", "im:write", "im:history", "users:read", "users:read.email"] as const;

/**
 * One Slack Web API call. Slack answers 200 with `{ ok: false, error }` for most failures; those
 * become ProviderError (401 for a token Slack no longer accepts).
 */
export async function slackCall<T extends object>(
  ends: SlackEndpoints,
  method: string,
  token: string | null,
  params: Record<string, unknown>,
  form = false,
): Promise<T> {
  const url = `${ends.apiUrl.replace(/\/$/, "")}/${method}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      // Slack's read methods (users.lookupByEmail, users.info) take forms; its write methods JSON.
      headers: {
        "content-type": form ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: form
        ? new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()
        : JSON.stringify(params),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new ProviderError(
      "Slack",
      0,
      `Slack could not be reached: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const body = (await res.json().catch(unreadBody("slack.api", null))) as ({ ok?: boolean; error?: string } & T) | null;
  if (!res.ok || !body) throw new ProviderError("Slack", res.status || 502, `Slack answered ${res.status}`);
  if (!body.ok) {
    const revoked = [
      "invalid_auth",
      "account_inactive",
      "token_revoked",
      "not_authed",
      "invalid_client_id",
      "bad_client_secret",
    ].includes(body.error ?? "");
    throw new ProviderError("Slack", revoked ? 401 : 502, body.error ?? "error");
  }
  return body;
}

/**
 * Slack's request signature (https://api.slack.com/authentication/verifying-requests-from-slack):
 * `v0=` hex HMAC-SHA256 of `v0:<timestamp>:<body>` with the app's signing secret; requests older
 * than five minutes are refused.
 */
export function verifySlackSignature(
  raw: Buffer,
  timestamp: string | undefined,
  signature: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!timestamp || !/^\d{9,11}$/.test(timestamp) || !signature?.startsWith("v0=")) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = Buffer.from(
    `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:`).update(raw).digest("hex")}`,
  );
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
