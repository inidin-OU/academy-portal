import type { LiveBlock, LiveMode, LiveProvider } from "@academy/contracts";
import { can, type Claims } from "../auth/plugin.js";

import type { Sql } from "../db/client.js";
import { consoleHas } from "../db/console-schema.js";
import { HttpError } from "../errors.js";

/**
 * The gate of the live modes (ADR 0311). Before the API opens a live session
 * with a provider (an OpenAI Realtime or Mistral session our relay connects to, ADR 0334; a
 * LiveAvatar session), the owner of that provider must have recorded its approval:
 * legal basis, data processing agreement, transfer basis and data flows. The owner is whose provider
 * is used: null for the platform's AI (the platform's own learners, Pro, platform sessions), else
 * the organisation's id (its own providers and keys). Request/response AI is not gated here.
 */

/** Whose provider: the platform (null) or the organisation (its id). */
export type LiveOwner = string | null;

/** Whether the owner approved the provider for the mode. Read through the owner connection, the owner filtered explicitly. */
export async function liveApproved(
  sql: Sql,
  owner: LiveOwner,
  provider: LiveProvider,
  mode: LiveMode,
): Promise<boolean> {
  // The platform's entries are the console's table (ADR 0467), the organisations' stay in the portal's. Without the
  // console nothing of the platform's is approved.
  if (!owner && !(await consoleHas(sql, "live_provider_approvals"))) return false;
  const [row] = owner
    ? await sql<{ ok: number }[]>`
        select 1 as ok from live_provider_approvals
        where tenant_id = ${owner}::uuid and provider = ${provider} and mode = ${mode}
      `
    : await sql<{ ok: number }[]>`
        select 1 as ok from platform.live_provider_approvals
        where provider = ${provider} and mode = ${mode}
      `;
  return Boolean(row);
}

/**
 * Who may record the missing entry, and where: the organisation's admins in the portal. The platform's
 * entries are the console's, whose people have no portal account (ADR 0450): nobody here records them.
 */
async function recordIn(_sql: Sql, user: Claims, owner: LiveOwner): Promise<LiveBlock["recordIn"]> {
  if (owner) return user.kind !== "account" && user.tid === owner && can(user, "manageOrg") ? "portal" : null;
  return null;
}

/**
 * Providers whose live modes can't run through our relay yet (ADR 0334): the browser would have to
 * connect to the provider itself. They stay closed, approved or not, until the relay carries them.
 * Since ADR 0335 none is left: LiveAvatar runs in LITE mode into our own LiveKit room, its voice
 * from our relay node. A provider added later that the relay can't carry goes here.
 */
export const NOT_RELAYED: readonly LiveProvider[] = [];

/** Why the mode is closed for this person (null: open). */
export async function liveBlock(
  sql: Sql,
  user: Claims,
  owner: LiveOwner,
  provider: LiveProvider,
  mode: LiveMode,
): Promise<LiveBlock | null> {
  const whose = owner ? ("organisation" as const) : ("platform" as const);
  if (!(await liveApproved(sql, owner, provider, mode)))
    return { reason: "not_approved", mode, provider, owner: whose, recordIn: await recordIn(sql, user, owner) };
  if (NOT_RELAYED.includes(provider)) return { reason: "not_relayed", mode, provider, owner: whose, recordIn: null };
  return null;
}

/** The 403 for a live mode whose provider isn't approved; the 409 for one that can't run through our servers yet. */
export const notApproved = (block: LiveBlock) =>
  block.reason === "not_relayed"
    ? new HttpError(
        409,
        "live_relay_pending",
        "this live mode isn't available yet: it can't run through our own servers yet",
        { ...block },
      )
    : new HttpError(
        403,
        "live_provider_not_approved",
        "this live mode isn't available: its provider hasn't been approved for live use yet",
        { ...block },
      );

/** Throws 403 `live_provider_not_approved` unless the owner approved the provider for the mode. */
export async function requireLiveApproval(
  sql: Sql,
  user: Claims,
  owner: LiveOwner,
  provider: LiveProvider,
  mode: LiveMode,
): Promise<void> {
  if (!(await liveApproved(sql, owner, provider, mode))) {
    throw notApproved({
      reason: "not_approved",
      mode,
      provider,
      owner: owner ? "organisation" : "platform",
      recordIn: await recordIn(sql, user, owner),
    });
  }
}

/**
 * Throws 409 `live_relay_pending` for a provider our relay can't carry yet: the browser never
 * connects to a provider itself (ADR 0334). After the approval and the other checks of the mode.
 */
export function requireRelayed(owner: LiveOwner, provider: LiveProvider, mode: LiveMode): void {
  if (NOT_RELAYED.includes(provider))
    throw notApproved({
      reason: "not_relayed",
      mode,
      provider,
      owner: owner ? "organisation" : "platform",
      recordIn: null,
    });
}
