import { recordStatement } from "../notices/notices.js";
import { createHash } from "node:crypto";
import type { AvatarJobRequest, LikenessKind, LikenessProvider, LikenessStatus } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { heygenAvatars } from "../integrations/avatar-catalog.js";
import { SYNTHESIA_AVATARS, listOf } from "../integrations/catalog.js";
import type { HeyGen } from "../integrations/heygen.js";
import { ProviderError } from "../integrations/http.js";
import type { LiveAvatar } from "../integrations/liveavatar.js";
import { stringsIn } from "./media-safety.js";

/**
 * Own avatars and cloned voices of real people may only be used with the recorded, unrevoked consent
 * of the person shown (ADR 0288). Which avatars and voices are "own" the providers say where they can:
 *
 * - HeyGen: the account's private looks and private voices;
 * - Synthesia: every avatar that isn't one of its stock avatars the Studio offers (custom avatars are
 *   pasted by id); its voices can't be told apart, so a pasted voice counts once it is in the register;
 * - LiveAvatar: the account's own avatars; its voices as with Synthesia.
 *
 * Whatever the provider says, an avatar or voice that is in the register needs a given consent there:
 * a revoked one is blocked at once, everywhere (jobs not yet handed over, live sessions, the Studio).
 */

export interface LikenessRef {
  provider: LikenessProvider;
  kind: LikenessKind;
  externalId: string;
}

const keyOf = (r: LikenessRef) => `${r.provider}:${r.kind}:${r.externalId}`;

/** The avatars and voices an AI video job names; a template's variables can name them too, so each of their values counts. */
export function jobLikenessRefs(body: AvatarJobRequest): LikenessRef[] {
  const provider = body.provider;
  const refs: LikenessRef[] = [];
  const add = (avatarId: string | undefined, voiceId: string | undefined) => {
    if (avatarId) refs.push({ provider, kind: "avatar", externalId: avatarId });
    if (voiceId) refs.push({ provider, kind: "voice", externalId: voiceId });
  };
  if (body.kind === "video") for (const s of body.scenes) add(s.avatarId, s.voiceId);
  if (body.kind === "slides" || body.kind === "agent") add(body.avatarId, body.voiceId);
  if (body.kind === "template")
    for (const v of new Set(stringsIn(body.variables).filter((x) => x.length <= 200))) add(v, v);
  return refs;
}

/** The register's word on each avatar or voice: given, revoked, or nothing (absent from the map). */
export async function registerStatuses(
  tx: Tx,
  refs: LikenessRef[],
): Promise<Map<string, Exclude<LikenessStatus, "missing">>> {
  const out = new Map<string, Exclude<LikenessStatus, "missing">>();
  const ids = [...new Set(refs.map((r) => r.externalId))];
  if (!ids.length) return out;
  const rows = await tx<{ provider: LikenessProvider; kind: LikenessKind; externalId: string; given: boolean }[]>`
    select provider, kind, external_id, bool_or(active) as given
    from likeness_consent_items where external_id in ${tx(ids)}
    group by provider, kind, external_id
  `;
  for (const r of rows) out.set(keyOf(r), r.given ? "given" : "revoked");
  return out;
}

/** What the person who wants to use an avatar or voice sees: null for stock ones, else the consent's state. */
export function statusOf(
  ref: LikenessRef,
  own: boolean,
  register: Map<string, Exclude<LikenessStatus, "missing">>,
): LikenessStatus | null {
  return register.get(keyOf(ref)) ?? (own ? "missing" : null);
}

/**
 * A provider's list with the consent of each own avatar or voice, for the pickers: only `given`
 * may be chosen; `missing` and `revoked` are shown as blocked. `ownAll`: the list is the account's own.
 */
export async function withConsent<T extends { id: string; own?: boolean; consent?: LikenessStatus | null }>(
  tx: Tx,
  provider: LikenessProvider,
  kind: LikenessKind,
  items: T[],
  ownAll = false,
): Promise<T[]> {
  const register = await registerStatuses(
    tx,
    items.map((i) => ({ provider, kind, externalId: i.id })),
  );
  return items.map((i) => {
    const consent = statusOf({ provider, kind, externalId: i.id }, ownAll || Boolean(i.own), register);
    return consent ? { ...i, consent } : i;
  });
}

/** Throws 409 when one of the avatars or voices may not be used. `own` names those the provider says are own. */
export async function assertLikenessUsable(
  tx: Tx,
  refs: LikenessRef[],
  own: (r: LikenessRef) => boolean,
): Promise<void> {
  const register = await registerStatuses(tx, refs);
  for (const ref of refs) {
    const status = statusOf(ref, own(ref), register);
    if (status === "revoked")
      throw new HttpError(
        409,
        "likeness_consent_revoked",
        `the person shown revoked their consent: the ${ref.kind} ${ref.externalId} can't be used any more`,
      );
    if (status === "missing") {
      throw new HttpError(
        409,
        "likeness_consent_missing",
        `the ${ref.kind} ${ref.externalId} is an own ${ref.kind} of a real person: an admin records the person's consent under Administration → Integrations first`,
      );
    }
  }
}

/** The ones the register blocks (revoked), without asking the provider: for work that runs later. */
export async function revokedLikeness(tx: Tx, refs: LikenessRef[]): Promise<LikenessRef[]> {
  const register = await registerStatuses(tx, refs);
  return refs.filter((r) => register.get(keyOf(r)) === "revoked");
}

// ── What the providers say is own ──

/** Own lists change when people make new avatars or voices; kept for a few minutes. */
const OWN_TTL_MS = 5 * 60_000;
const ownCache = new Map<string, { at: number; ids: Promise<Set<string>> }>();

function cached(key: string, load: () => Promise<Set<string>>): Promise<Set<string>> {
  const hit = ownCache.get(key);
  if (hit && Date.now() - hit.at < OWN_TTL_MS) return hit.ids;
  const ids = load();
  ownCache.set(key, { at: Date.now(), ids });
  ids.catch(() => ownCache.get(key)?.ids === ids && ownCache.delete(key));
  if (ownCache.size > 2000) ownCache.delete(ownCache.keys().next().value!);
  return ids;
}

const keyHash = (apiKey: string) => createHash("sha256").update(apiKey).digest("hex").slice(0, 16);

/** HeyGen: the account's private looks. */
export async function heygenOwnAvatars(heygen: HeyGen, tenantId: string, apiKey: string): Promise<Set<string>> {
  return new Set((await heygenAvatars(heygen, tenantId, apiKey, "private")).map((a) => a.id));
}

/** HeyGen: the account's private (cloned) voices. */
export function heygenOwnVoices(heygen: HeyGen, tenantId: string, apiKey: string): Promise<Set<string>> {
  return cached(`heygen:voice:${tenantId}:${keyHash(apiKey)}`, async () => {
    const ids = new Set<string>();
    let token: string | undefined;
    for (let page = 0; page < 40; page++) {
      const { items, next } = listOf(await heygen.voices({ type: "private", token }));
      for (const v of items) {
        const id = typeof v.voice_id === "string" ? v.voice_id : typeof v.id === "string" ? v.id : null;
        if (id) ids.add(id);
      }
      if (!next || !items.length) break;
      token = next;
    }
    return ids;
  });
}

/** LiveAvatar: the account's own avatars. */
export function liveAvatarOwnAvatars(client: LiveAvatar, tenantId: string, apiKey: string): Promise<Set<string>> {
  return cached(`liveavatar:avatar:${tenantId}:${keyHash(apiKey)}`, async () => {
    const ids = new Set<string>();
    for (let page = 1; page <= 40; page++) {
      const data = await client.ownAvatars(page);
      for (const a of data.results ?? []) if (typeof a.id === "string" && a.id) ids.add(a.id);
      if (!data.next || !(data.results ?? []).length) break;
    }
    return ids;
  });
}

const SYNTHESIA_STOCK_IDS = new Set(SYNTHESIA_AVATARS.map((a) => a.id));
/** Synthesia: anything but its stock avatars the Studio offers is treated as an own avatar. */
export const synthesiaOwnAvatar = (id: string) => !SYNTHESIA_STOCK_IDS.has(id);

/** A provider's list that couldn't be read: the avatar can't be checked, so it isn't used now. */
export function ownListFailure(err: unknown): never {
  if (err instanceof ProviderError && err.unauthorized)
    throw new HttpError(409, "integration_key_invalid", `${err.provider} no longer accepts the saved key`);
  if (err instanceof ProviderError) throw new HttpError(502, "integration_provider", `${err.provider}: ${err.message}`);
  throw err;
}

/** A LiveAvatar avatar (and voice) for the live tutor or the presenter: 409 when the person's consent is missing or revoked. */
export async function assertLiveAvatarUsable(
  tx: Tx,
  input: { tenantId: string; client: LiveAvatar; apiKey: string; avatarId: string; voiceId: string | null },
): Promise<void> {
  const refs: LikenessRef[] = [{ provider: "liveavatar", kind: "avatar", externalId: input.avatarId }];
  if (input.voiceId) refs.push({ provider: "liveavatar", kind: "voice", externalId: input.voiceId });
  const own = await liveAvatarOwnAvatars(input.client, input.tenantId, input.apiKey).catch(ownListFailure);
  await assertLikenessUsable(tx, refs, (r) => r.kind === "avatar" && own.has(r.externalId));
}

/** For tests: forget the kept lists. */
export function clearOwnLikeness(): void {
  ownCache.clear();
}

// ── Library videos of a person who revoked (ADR 0315, KI-08) ──

interface MadeBy {
  kind: AvatarJobRequest["kind"];
  request: AvatarJobRequest;
  videoAssetIds: string[];
}

/**
 * The voice a translation (HeyGen) or a dubbing (Synthesia) of a library video re-voices: the avatars
 * and voices of the AI video job that made it (through edited versions and earlier translations), or,
 * for a recording, the person speaking in it, registered as the recording itself (`library`).
 */
export async function sourceVoiceRefs(
  tx: Tx,
  videoAssetId: string,
): Promise<{ refs: LikenessRef[]; recording: string | null }> {
  let id = videoAssetId;
  const refs: LikenessRef[] = [];
  for (let depth = 0; depth < 10; depth++) {
    const [job] = await tx<
      MadeBy[]
    >`select kind, request, video_asset_ids from avatar_jobs where ${id}::uuid = any(video_asset_ids) limit 1`;
    if (job && (job.kind === "translation" || job.kind === "dubbing") && "videoAssetId" in job.request) {
      id = job.request.videoAssetId;
      continue;
    }
    if (job) return { refs: [...refs, ...jobLikenessRefs(job.request)], recording: null };
    const [asset] = await tx<{ derivedFrom: string | null }[]>`select derived_from from video_assets where id = ${id}`;
    if (asset?.derivedFrom) {
      id = asset.derivedFrom;
      continue;
    }
    return { refs: [...refs, { provider: "library", kind: "voice", externalId: id }], recording: id };
  }
  return { refs, recording: null };
}

/**
 * Before a translation or a dubbing: the voice it re-voices needs the person's consent. A recording's
 * speaker needs a given consent in the register (the recording as a `library` voice); an AI video's
 * avatars and voices must not be revoked (their own ones were checked when the video was made).
 */
export async function assertSourceVoiceUsable(tx: Tx, videoAssetId: string): Promise<void> {
  const { refs, recording } = await sourceVoiceRefs(tx, videoAssetId);
  const register = await registerStatuses(tx, refs);
  for (const ref of refs) {
    const status = register.get(keyOf(ref));
    if (status === "revoked")
      throw new HttpError(
        409,
        "likeness_consent_revoked",
        `the person shown revoked their consent: the ${ref.kind} ${ref.externalId} can't be used any more`,
      );
  }
  if (recording && register.get(keyOf({ provider: "library", kind: "voice", externalId: recording })) !== "given") {
    throw new HttpError(
      409,
      "likeness_speaker_consent_missing",
      `the voice of the person speaking in this recording is re-voiced by the AI: an admin records their consent under Administration → Integrations (media library, video ${recording}) first`,
    );
  }
}

/** The statement of reasons of a video hidden because a consent was revoked (ADR 0332). */
const REVOKED_FACTS =
  "A person shown or heard in this video withdrew their consent, so learners no longer see it. The organisation deletes or replaces it.";
const REVOKED_RULE = "Art. 7(3) GDPR: a person may withdraw their consent at any time";

/**
 * Marks the organisation's library videos that show an avatar or voice whose consent is revoked:
 * those an AI video job made with it, a recording whose speaker revoked, and every edited version,
 * translation and dubbing of them. Learners no longer see them; the organisation deletes or replaces
 * them. Returns how many were marked now.
 */
export async function markRevokedVideos(tx: Tx): Promise<number> {
  const revoked = await tx<{ provider: LikenessProvider; kind: LikenessKind; externalId: string }[]>`
    select provider, kind, external_id from likeness_consent_items group by provider, kind, external_id having not bool_or(active)
  `;
  if (!revoked.length) return 0;
  const blocked = new Set(revoked.map(keyOf));
  const marked = new Set<string>(revoked.filter((r) => r.provider === "library").map((r) => r.externalId));
  const ids = [...new Set(revoked.filter((r) => r.provider !== "library").map((r) => r.externalId))];
  if (ids.length) {
    // Only jobs naming one of the ids are read (a template's variables are in its request too).
    const jobs = await tx<MadeBy[]>`
      select kind, request, video_asset_ids from avatar_jobs
      where kind not in ('translation', 'dubbing') and cardinality(video_asset_ids) > 0
        and exists (select 1 from unnest(${tx.array(ids)}::text[]) x where strpos(request::text, x) > 0)
    `;
    for (const j of jobs)
      if (jobLikenessRefs(j.request).some((r) => blocked.has(keyOf(r)))) for (const v of j.videoAssetIds) marked.add(v);
  }
  // What was made from them: edited versions, translations and dubbings, and so on.
  let frontier = [...marked];
  for (let round = 0; frontier.length && round < 10; round++) {
    const next = await tx<{ id: string }[]>`
      select id from video_assets where derived_from in ${tx(frontier)}
      union
      select unnest(video_asset_ids) as id from avatar_jobs where kind in ('translation', 'dubbing') and request->>'videoAssetId' in ${tx(frontier)}
    `;
    frontier = next.map((r) => r.id).filter((id) => !marked.has(id));
    for (const id of frontier) marked.add(id);
  }
  if (!marked.size) return 0;
  const rows = await tx<
    { id: string; tenantId: string; createdBy: string; title: string | null; originalFilename: string | null }[]
  >`
    update video_assets set likeness_revoked_at = now(), updated_at = now() where id in ${tx([...marked])} and likeness_revoked_at is null
    returning id, tenant_id, created_by, title, original_filename`;
  // Whoever made each video learns why learners no longer see it (Art. 17 DSA, ADR 0332); the portal mails it.
  for (const v of rows) {
    await recordStatement(tx, {
      accountId: null,
      userId: v.createdBy,
      tenantId: v.tenantId,
      decidedBy: "organisation",
      action: "video_hidden",
      itemKind: "video",
      itemId: v.id,
      itemLabel: v.title || v.originalFilename || "",
      facts: REVOKED_FACTS,
      ground: "law",
      rule: REVOKED_RULE,
      until: null,
      noticeId: null,
      automatedDetection: true,
      automatedDecision: true,
    });
  }
  return rows.length;
}
