/** The organisation mascot routes and the view its administrators get of their own set. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { can, preparedLocales, type OrganisationMascot, type OrganisationMascotView } from "@academy/contracts";
import type { Claims } from "../auth/plugin.js";
import { planIncludes } from "../billing/plans.js";
import type { Sql, Tx } from "../db/client.js";
import { mascotView, type MascotRow } from "./mascot.js";
import { blocksForOrganisation, blocksInForce, withoutBlocked, type MascotBlocks } from "./blocks.js";
import { LIMITS, type Manifest } from "./own-set.js";
import { fallbacks, SLOTS, SPEECH_VARIANTS } from "./slots.js";
import { registerBlockedFiles } from "./org-routes/blocked-files.js";
import type { Row } from "./org-routes/common.js";
import { orgMascotContext } from "./org-routes/context.js";
import { registerDraft } from "./org-routes/draft.js";
import { registerParts } from "./org-routes/parts.js";
import { registerSet, registerSetRemoval } from "./org-routes/set.js";
import { registerUploads } from "./org-routes/uploads.js";

export { globalAdmin, setOrganisationMascot } from "./org-routes/common.js";

/**
 * An organisation's own mascot (ADR 0370): Manage → Organisation → Mascot. The same operations as
 * the operator's in the admin console (ADR 0365, 0369), on the organisation's own set in
 * tenant_mascot and tenant_mascot_files, read and written as the organisation (row-level security).
 *
 * Organisation administrators are less trusted than the platform's: only the organisation's global
 * administrators change the set (in the portal, never with an access token), every upload needs
 * their confirmation that the organisation holds the rights to the pictures, every picture is
 * decoded and encoded anew, WebM is checked by its bytes, the limits of the operator's set apply,
 * uploads are rate-limited, and every change goes into the organisation's audit log. Without the
 * plan's feature nothing can be added; what is there can still be removed.
 *
 * The platform may block the set or a part of it (ADR 0375): the view says what is blocked, since
 * when and why; the organisation can still change its set, and a blocked part stays blocked until
 * the platform lifts it.
 */

/**
 * What the platform blocked of the live set, for the global administrators' preview (ADR 0375): each
 * blocked slot's largest picture and each blocked speech loop's largest WebM, by the preview route's
 * address. Null when nothing is blocked.
 */
function blockedPreview(
  m: Manifest,
  version: string,
  b: MascotBlocks,
): { stills: Record<string, string>; speech: Record<string, string> } | null {
  if (!b.set && !b.slots.size && !b.speech.size) return null;
  const url = (name: string) => `/v1/admin/organisation/mascot/blocked-files/${version}/${name}`;
  const stills: Record<string, string> = {};
  for (const [slot, s] of Object.entries(m.stills)) {
    if (!b.set && !b.slots.has(slot)) continue;
    const largest = Object.entries(s.files ?? {}).sort(([x], [y]) => Number(y) - Number(x))[0]?.[1];
    if (largest) stills[slot] = url(largest);
  }
  const speech: Record<string, string> = {};
  for (const v of m.speech) {
    if (!b.set && !b.speech.has(v.variant)) continue;
    const largest = Object.entries(v.files ?? {}).sort(([x], [y]) => Number(y) - Number(x))[0]?.[1];
    if (largest?.webm) speech[v.variant] = url(largest.webm);
  }
  return { stills, speech };
}

type View = OrganisationMascotView;
/** The live set with the name it is shown under. */
type Live = { manifest: Manifest; version: string; name: string; spokenName: string | null };

/** What the organisation's people are shown: neutral, its own (with the plan, a set, no block) or the operator's. */
function shownOf(choice: OrganisationMascot, feature: boolean, live: unknown, blocks: MascotBlocks): View["shown"] {
  return choice === "neutral" ? "neutral" : choice === "own" && feature && live && !blocks.set ? "own" : "operator";
}

/** Why the organisation's own mascot, chosen, isn't shown: no plan, no set, or blocked; null otherwise. */
function fallbackOf(
  choice: OrganisationMascot,
  feature: boolean,
  live: unknown,
  blocks: MascotBlocks,
): View["fallback"] {
  return choice !== "own" ? null : !feature ? "plan" : !live ? "no_set" : blocks.set ? "blocked" : null;
}

/** The draft being prepared, if any. */
function draftOf(r: Row | undefined): View["pending"] {
  return r?.pendingManifest?.draft && r.pendingVersion
    ? { version: r.pendingVersion, ...r.pendingManifest.draft }
    : null;
}

/** The set's name and dates. */
function setOf(r: Row | undefined): View["set"] {
  return r
    ? {
        name: r.name,
        spokenName: r.spokenName,
        updatedAt: r.updatedAt.toISOString(),
        rightsAt: r.rightsAt?.toISOString() ?? null,
      }
    : null;
}

/** The live set: its slots, loops, size, texts and the preview of what the organisation's people see. */
function liveOf(
  live: Live,
  files: { byteSize: number }[],
  blocks: MascotBlocks,
  language: string,
): NonNullable<View["live"]> {
  return {
    version: live.version,
    slots: Object.keys(live.manifest.stills).sort(),
    speech: live.manifest.speech.map((v) => v.variant),
    bytes: files.reduce((s, f) => s + f.byteSize, 0),
    files: files.length,
    alt: Object.fromEntries(Object.entries(live.manifest.stills).map(([slot, s]) => [slot, s.alt])),
    altOrigin: Object.fromEntries(
      Object.entries(live.manifest.stills).flatMap(([slot, s]) => (s.altOrigin ? [[slot, s.altOrigin]] : [])),
    ),
    about: live.manifest.persona?.about ?? {},
    aboutOrigin: live.manifest.persona?.origin ?? null,
    // What the organisation's people see of the set, with the same fallbacks: the preview uses the same
    // pictures. Without what the platform blocked, whose files nobody of the organisation gets (ADR 0375).
    preview: mascotView(
      {
        name: live.name,
        spokenName: live.spokenName,
        version: live.version,
        manifest: blocks.set ? { ...live.manifest, stills: {}, speech: [] } : withoutBlocked(live.manifest, blocks),
      } as MascotRow,
      language,
      "organisation",
    ),
  };
}

/**
 * What the organisation's administrators see of its mascot: the choice, what its people are shown and why, the set,
 * the draft, what the platform blocked, and the limits and lists the page needs.
 */
async function view(app: FastifyInstance, tx: Tx, user: Claims, language: string): Promise<OrganisationMascotView> {
  const tenantId = user.tid;
  const [t] = await tx<{ mascot: OrganisationMascot }[]>`select mascot from tenants where id = ${tenantId}`;
  const [r] = await tx<
    Row[]
  >`select name, spoken_name, manifest, version, pending_manifest, pending_version, rights_at, updated_at
    from tenant_mascot where tenant_id = ${tenantId}`;
  const feature = await planIncludes(tx, tenantId, "own_mascot");
  const choice = t?.mascot ?? "operator";
  const live = r?.manifest && r.version ? { manifest: r.manifest, version: r.version } : null;
  const blocks = await blocksInForce(tx, tenantId);
  const shown = shownOf(choice, feature, live, blocks);
  const files = live
    ? await tx<
        { byteSize: number }[]
      >`select byte_size from tenant_mascot_files where tenant_id = ${tenantId} and version = ${live.version}`
    : [];
  const draft = draftOf(r);
  const canEdit = !user.via && can(user, "grantRoles") && !(await app.adminPaused(user));
  // Its own DeepL account (Admin → Integrations) translates its texts; the platform's never does (ADR 0266, 0376).
  const deepl = (await tx`select 1 from integration_settings where provider = 'deepl'`).length > 0;
  return {
    choice,
    shown,
    fallback: fallbackOf(choice, feature, live, blocks),
    feature,
    canEdit,
    set: setOf(r),
    live: live ? liveOf({ ...live, name: r!.name, spokenName: r!.spokenName }, files, blocks, language) : null,
    pending: draft,
    blocks: await blocksForOrganisation(tx, tenantId),
    blockedPreview: canEdit && live ? blockedPreview(live.manifest, live.version, blocks) : null,
    limits: {
      about: LIMITS.about,
      alt: LIMITS.alt,
      upload: LIMITS.upload,
      set: LIMITS.set,
      webm: LIMITS.webm,
      sprite: LIMITS.spriteUpload,
    },
    registry: {
      slots: SLOTS.map((s) => ({ key: s.key, group: s.group, fallbacks: fallbacks(s.key) })),
      speech: [...SPEECH_VARIANTS],
      // Every language the platform has for content (ADR 0376).
      languages: [...preparedLocales],
    },
    deepl,
  };
}

/**
 * Registers the organisation mascot's routes. The parts share one context, built once here, and are registered in
 * this order: the blocked files' preview, the set, its parts, the draft, removing the set, and the uploads.
 */
export async function organisationMascotRoutes(app: FastifyInstance, { sql, redis }: { sql: Sql; redis: Redis }) {
  const ctx = orgMascotContext(app, { sql, redis }, (tx, user, language) => view(app, tx, user, language));
  app.addHook("onSend", async (req, reply) => {
    if (req.url.startsWith("/v1/admin/organisation/mascot")) reply.header("cache-control", "no-store");
  });

  registerBlockedFiles(app, ctx);
  registerSet(app, ctx);
  registerParts(app, ctx);
  registerDraft(app, ctx);
  registerSetRemoval(app, ctx);
  await registerUploads(app, ctx);
}
