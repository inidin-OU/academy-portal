import type { FastifyInstance } from "fastify";
import {
  EmbedProvider,
  OnceNotice,
  SaveEmbedChoice,
  SaveVoiceNotice,
  type PrivacyChoicesView,
  type VoiceNoticeVendor,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";

export interface Stored {
  embeds?: Record<string, string>;
  voiceNotices?: Record<string, string>;
  /** Vendor → the notice version seen last (ADR 0435). */
  voiceNoticeVersions?: Record<string, string>;
  notices?: Record<string, string>;
}

/** Only what the contract knows: a value written by an older version never reaches the page. */
function viewOf(stored: Stored | null | undefined): PrivacyChoicesView {
  const pick = (from: Record<string, string> | undefined, keys: readonly string[]) =>
    Object.fromEntries(Object.entries(from ?? {}).filter(([k, v]) => keys.includes(k) && typeof v === "string"));
  return {
    embeds: pick(stored?.embeds, EmbedProvider.options),
    voiceNotices: pick(stored?.voiceNotices, SaveVoiceNotice.shape.vendors.element.options),
    voiceNoticeVersions: pick(stored?.voiceNoticeVersions, SaveVoiceNotice.shape.vendors.element.options),
    notices: pick(stored?.notices, OnceNotice.options),
  };
}

/**
 * The person's choices about third parties in the browser (ADR 0292): which video players load
 * without a click, which speech providers' notice they have seen, and which notices shown once
 * they put away (ADR 0318). Kept with the person the session belongs to: the platform's account
 * for platform sessions, else the organisation's user (as the dictation setting, ADR 0202). Only
 * the person reads and changes them.
 */
/** The person's stored choices: with the account (platform sessions), else with the organisation's user. */
export async function readChoices(sql: Sql, user: Claims): Promise<Stored> {
  const [r] =
    user.kind === "account"
      ? await sql<{ choices: Stored }[]>`select privacy_choices as choices from accounts where id = ${user.sub}`
      : await withTenant(
          sql,
          { tenantId: user.tid },
          (tx) => tx<{ choices: Stored }[]>`select privacy_choices as choices from users where id = ${user.sub}`,
        );
  return r?.choices ?? {};
}

/** The current notice version of each vendor (ADR 0435), from the speech set up for the person. */
export type NoticeVersions = (
  user: Claims,
  vendors: readonly VoiceNoticeVendor[],
  acceptLanguage?: string | string[],
) => Promise<Partial<Record<VoiceNoticeVendor, string>>>;

export async function privacyChoicesRoutes(
  app: FastifyInstance,
  { sql, noticeVersions }: { sql: Sql; noticeVersions?: NoticeVersions },
) {
  const signedIn = { preHandler: [app.authenticateAccount] };
  const read = (user: Claims) => readChoices(sql, user);

  /** Changes one entry in one place of the choices, in the database (no read-modify-write race). */
  async function change(
    user: Claims,
    area: "embeds" | "voiceNotices" | "voiceNoticeVersions" | "notices",
    key: string,
    at: string | null,
  ): Promise<Stored> {
    const path = [area, key];
    const [r] =
      user.kind === "account"
        ? await sql<{ choices: Stored }[]>`
            update accounts set privacy_choices = ${at === null ? sql`privacy_choices #- ${path}` : sql`jsonb_set(jsonb_set(privacy_choices, ${[area]}, coalesce(privacy_choices -> ${area}, '{}'::jsonb)), ${path}, to_jsonb(${at}::text))`}
            where id = ${user.sub} returning privacy_choices as choices`
        : await withTenant(
            sql,
            { tenantId: user.tid },
            (tx) => tx<{ choices: Stored }[]>`
            update users set privacy_choices = ${at === null ? tx`privacy_choices #- ${path}` : tx`jsonb_set(jsonb_set(privacy_choices, ${[area]}, coalesce(privacy_choices -> ${area}, '{}'::jsonb)), ${path}, to_jsonb(${at}::text))`}
            where id = ${user.sub} returning privacy_choices as choices`,
          );
    if (!r) throw new HttpError(404, "not_found", "this person was not found");
    return r.choices;
  }

  /** A choice is the person's own: an agent with an access token reads it but never makes it for them. */
  const ownSession = (user: Claims) => {
    if (user.via && !user.app) throw new HttpError(403, "forbidden", "this choice needs the person's own session");
  };

  app.get("/v1/me/privacy-choices", signedIn, async (req): Promise<PrivacyChoicesView> => viewOf(await read(req.user)));

  /** "Always allow" a video provider, or withdraw it: withdrawing is as easy as giving (GDPR Art. 7(3)). */
  app.put("/v1/me/privacy-choices/embeds/:provider", signedIn, async (req): Promise<PrivacyChoicesView> => {
    ownSession(req.user);
    const provider = EmbedProvider.safeParse((req.params as { provider: string }).provider);
    if (!provider.success) throw new HttpError(404, "not_found", "no such video provider");
    const { allowed } = parseBody(SaveEmbedChoice, req.body);
    return viewOf(await change(req.user, "embeds", provider.data, allowed ? new Date().toISOString() : null));
  });

  /** The person saw the notice before speaking for these providers; kept when first seen. */
  app.post("/v1/me/privacy-choices/voice-notice", signedIn, async (req): Promise<PrivacyChoicesView> => {
    ownSession(req.user);
    const { vendors } = parseBody(SaveVoiceNotice, req.body);
    let stored = await read(req.user);
    const now = new Date().toISOString();
    for (const vendor of new Set(vendors))
      if (!stored.voiceNotices?.[vendor]) stored = await change(req.user, "voiceNotices", vendor, now);
    // Which version was seen (ADR 0435): a later change to what the notice says asks again.
    const versions = noticeVersions
      ? await noticeVersions(req.user, [...new Set(vendors)], req.headers["accept-language"])
      : {};
    for (const [vendor, version] of Object.entries(versions))
      if (version && stored.voiceNoticeVersions?.[vendor] !== version)
        stored = await change(req.user, "voiceNoticeVersions", vendor, version);
    return viewOf(stored);
  });

  /**
   * The person put a notice shown once away (ADR 0318), such as the companion's note on special
   * categories of data: it isn't shown again, on any device. Kept when first put away.
   */
  app.post("/v1/me/privacy-choices/notices/:notice", signedIn, async (req): Promise<PrivacyChoicesView> => {
    ownSession(req.user);
    const notice = OnceNotice.safeParse((req.params as { notice: string }).notice);
    if (!notice.success) throw new HttpError(404, "not_found", "no such notice");
    const stored = await read(req.user);
    if (stored.notices?.[notice.data]) return viewOf(stored);
    return viewOf(await change(req.user, "notices", notice.data, new Date().toISOString()));
  });
}
