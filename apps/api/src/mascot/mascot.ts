/** The mascot as pages and the learning app get it: the live set, its files and what the platform blocked. */
import type { MascotSpeechLoop, MascotStill, MascotView } from "@academy/contracts";
import type { Claims } from "../auth/plugin.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { freeLearnerAccount } from "../companion/home.js";
import { planIncludes } from "../billing/plans.js";
import { operatorSettings } from "../operator/operator.js";
import { blockedFiles, blocksInForce, withoutBlocked } from "./blocks.js";
import { ALT_MAX } from "./alt.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The mascot (ADR 0365): an operator setting with slots, uploaded in the admin console into
 * platform_mascot and platform_mascot_files (migration 0411). Read at runtime with a short cache,
 * like the operator's data (ADR 0269), so a new set shows within half a minute. The console checks
 * every manifest and file before it goes live; this side still reads the manifest defensively and
 * builds addresses only from names that fit the file pattern.
 *
 * An organisation on a plan with the feature may show its own set instead (ADR 0370), kept in
 * tenant_mascot and tenant_mascot_files (migration 0413) and read the same way. A person sees one
 * set only: a slot the organisation's set lacks falls back within that set, then on the neutral
 * figure, never on the operator's.
 *
 * The platform may block an organisation's set, or one slot or speech loop of it, and never removes
 * or changes it (ADR 0375, tenant_mascot_blocks, migration 0416): a blocked set is not shown (its
 * people see the operator's), a blocked slot or speech loop is missing from the set they see, and
 * the files of what is blocked are not served.
 */

/** A file's name as the manifest gives it: also its address, so nothing else ever gets in. */
export const MASCOT_FILE = /^[a-z0-9.-]{1,80}\.(webp|png|webm)$/;
const SLOT = /^[a-z][a-z0-9.-]{0,60}$/;
const VERSION = /^[a-z0-9]{1,24}$/;

interface StoredStill {
  alt?: Record<string, unknown>;
  files?: Record<string, unknown>;
}
interface StoredSpeech {
  variant?: unknown;
  frames?: { ms?: unknown; mouth?: unknown }[];
  files?: Record<string, { webm?: unknown; sprite?: unknown; columns?: unknown; rows?: unknown }>;
}
interface StoredManifest {
  stillScale?: unknown;
  /** The operator's description of the figure, plain text per language (ADR 0368). */
  persona?: { about?: Record<string, unknown> };
  stills?: Record<string, StoredStill>;
  speech?: StoredSpeech[];
}

/** A live set as stored: its names, version and manifest. */
export interface MascotRow {
  name: string;
  spokenName: string;
  version: string;
  manifest: StoredManifest;
}

const CACHE_MS = 30_000;
const cache = new WeakMap<Sql, { at: number; row: Promise<MascotRow | null> }>();

async function load(sql: Sql): Promise<MascotRow | null> {
  const [r] = await sql<MascotRow[]>`
    select name, spoken_name, version, manifest from platform_mascot where id and manifest is not null and version is not null`;
  return r && VERSION.test(r.version) && r.manifest && typeof r.manifest === "object" ? r : null;
}

/** The live set, at most half a minute old; null without one. */
export function mascotSettings(sql: Sql): Promise<MascotRow | null> {
  const hit = cache.get(sql);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.row;
  const row = load(sql);
  cache.set(sql, { at: Date.now(), row });
  // A failed read is not kept.
  row.catch(() => cache.delete(sql));
  return row;
}

/** Forgets the cached sets, the operator's and the organisations' (tests, and after a change here). */
export function forgetMascot(sql: Sql, tenantId?: string): void {
  if (tenantId) tenantCache.get(sql)?.delete(tenantId);
  else {
    cache.delete(sql);
    tenantCache.delete(sql);
  }
}

const tenantCache = new WeakMap<Sql, Map<string, { at: number; row: Promise<MascotRow | null> }>>();

/**
 * An organisation's live own set as its people get it, at most half a minute old (like the
 * operator's): without its blocked slots and speech loops; null without one or while the platform
 * blocks the whole set.
 */
export function tenantMascotSettings(sql: Sql, tenantId: string): Promise<MascotRow | null> {
  let byTenant = tenantCache.get(sql);
  if (!byTenant) tenantCache.set(sql, (byTenant = new Map()));
  const hit = byTenant.get(tenantId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.row;
  const row = withTenant(sql, { tenantId }, async (tx) => {
    const [r] = await tx<MascotRow[]>`
      select name, spoken_name, version, manifest from tenant_mascot where tenant_id = ${tenantId} and manifest is not null and version is not null`;
    if (!(r && VERSION.test(r.version) && r.manifest && typeof r.manifest === "object")) return null;
    const blocks = await blocksInForce(tx, tenantId);
    return blocks.set ? null : { ...r, manifest: withoutBlocked(r.manifest, blocks) };
  });
  const kept = byTenant;
  kept.set(tenantId, { at: Date.now(), row });
  row.catch(() => kept.delete(tenantId));
  // Never more than a few thousand organisations' sets in memory.
  const oldest = kept.size > 2000 ? kept.keys().next().value : undefined;
  if (oldest) kept.delete(oldest);
  return row;
}

/** Whose set a person sees, and the set; null: the neutral figure. */
export interface ResolvedMascot {
  owner: "operator" | "organisation";
  row: MascotRow;
  /** The organisation whose own set it is (owner "organisation"). */
  tenantId?: string;
}

/**
 * The set this person sees (ADR 0365, 0370):
 * - the organisation's own, when it chose "own", its plan includes the feature and its set is live;
 * - else the operator's, unless the organisation chose the neutral figure;
 * - a session without an organisation and a free learner (whose companion is the platform's, ADR
 *   0352) always get the operator's, and so does everyone in a single instance, whose operator's set
 *   is its organisation's.
 */
export async function resolveMascot(sql: Sql, user: Claims): Promise<ResolvedMascot | null> {
  if (user.kind === "account" || !user.tid) return operatorMascot(sql);
  if (await freeLearnerAccount(sql, user)) return operatorMascot(sql);
  return organisationMascot(sql, user.tid);
}

/** The operator's live set; null without one. */
async function operatorMascot(sql: Sql): Promise<ResolvedMascot | null> {
  const row = await mascotSettings(sql);
  return row ? { owner: "operator", row } : null;
}

/**
 * The set an organisation's own members see (not its free learners, who get the operator's): what
 * `resolveMascot` gives them. For places that know the organisation but not yet the person, such as
 * the knowledge bot's greeting when it is installed (ADR 0373).
 */
export async function organisationMascot(sql: Sql, tenantId: string): Promise<ResolvedMascot | null> {
  if ((await operatorSettings(sql)).operationMode === "single") return operatorMascot(sql);
  const [t] = await sql<{ mascot: string }[]>`select mascot from tenants where id = ${tenantId}`;
  if (t?.mascot === "neutral") return null;
  // Without the feature (a plan changed down), before its set is live or while the platform blocks it: the operator's; the set stays.
  if (t?.mascot === "own" && (await planIncludes(sql, tenantId, "own_mascot"))) {
    const own = await tenantMascotSettings(sql, tenantId);
    if (own) return { owner: "organisation", row: own, tenantId };
  }
  return operatorMascot(sql);
}

/**
 * One file of a resolved set by its name, from the set's own table (an organisation's read as that
 * organisation); null when the name doesn't fit or the file isn't there. For the mails' portrait and
 * the Teams app's icons (ADR 0373): never an address, always the bytes.
 */
export async function setFile(
  sql: Sql,
  set: ResolvedMascot,
  name: unknown,
): Promise<{ bytes: Buffer; type: string } | null> {
  if (typeof name !== "string" || !MASCOT_FILE.test(name)) return null;
  const version = set.row.version;
  if (set.owner === "organisation") {
    const tenantId = set.tenantId;
    if (!tenantId) return null;
    const f = await withTenant(sql, { tenantId }, async (tx) => {
      // What the platform blocked since the set was read is not given out (ADR 0375).
      if (await fileBlocked(tx, tenantId, version, name)) return undefined;
      const [row] = await tx<{ bytes: Buffer; contentType: string }[]>`
        select bytes, content_type from tenant_mascot_files where tenant_id = ${tenantId} and version = ${version} and name = ${name}`;
      return row;
    });
    return f ? { bytes: f.bytes, type: f.contentType } : null;
  }
  const [f] = await sql<{ bytes: Buffer; contentType: string }[]>`
    select bytes, content_type from platform_mascot_files where version = ${version} and name = ${name}`;
  return f ? { bytes: f.bytes, type: f.contentType } : null;
}

/** A still's files by size from a set's manifest: its WebP files, or its PNG copies (the portrait's, for mails). */
export function stillFiles(row: MascotRow, slot: string, kind: "webp" | "png"): Record<number, string> {
  const s = row.manifest.stills?.[slot] as (StoredStill & { png?: Record<string, unknown> }) | undefined;
  const files = kind === "png" ? s?.png : s?.files;
  const out: Record<number, string> = {};
  for (const [size, name] of Object.entries(files && typeof files === "object" ? files : {})) {
    const edge = int(Number(size), 1, 2048);
    if (edge !== null && isName(name) && name.endsWith(`.${kind}`)) out[edge] = name;
  }
  return out;
}

/** A still's alt text in this language, English when it has none; "" without one. */
export function stillAlt(row: MascotRow, slot: string, language: string): string {
  return altOf(row.manifest.stills?.[slot]?.alt, language.slice(0, 2).toLowerCase());
}

const fileUrl = (version: string, name: string) => `/v1/mascot/files/${version}/${name}`;
const isName = (v: unknown): v is string => typeof v === "string" && MASCOT_FILE.test(v);
const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** The alt text in this language, English when it has none; at most ALT_MAX characters, never cut inside one. */
function altOf(alt: Record<string, unknown> | undefined, language: string): string {
  const pick = (l: string) =>
    typeof alt?.[l] === "string" ? [...(alt[l] as string)].slice(0, ALT_MAX).join("") : null;
  return pick(language) ?? pick("en") ?? "";
}

/** A still's sizes by their address, largest first in `url`; null without a valid file. */
function stillOf(version: string, s: StoredStill, language: string): MascotStill | null {
  const sizes: Record<string, string> = {};
  for (const [size, name] of Object.entries(s.files ?? {})) {
    if (int(Number(size), 1, 2048) !== null && isName(name)) sizes[String(Number(size))] = fileUrl(version, name);
  }
  const largest = Object.keys(sizes).sort((a, b) => Number(b) - Number(a))[0];
  if (!largest) return null;
  return { url: sizes[largest]!, alt: altOf(s.alt, language), sizes };
}

/** A loop's first 64 frames as [ms, mouth]; a frame out of range is left out. */
function loopFrames(list: NonNullable<StoredSpeech["frames"]>): [number, number][] {
  const frames: [number, number][] = [];
  for (const f of list.slice(0, 64)) {
    const ms = int(f?.ms, 20, 2000);
    const mouth = int(f?.mouth, 1, 3);
    if (ms !== null && mouth !== null) frames.push([ms, mouth]);
  }
  return frames;
}

/** A speech loop at its largest size, with its frames; null where anything of it isn't valid. */
function speechLoopOf(version: string, v: StoredSpeech): MascotSpeechLoop | null {
  if (typeof v?.variant !== "string" || !SLOT.test(v.variant) || !Array.isArray(v.frames)) return null;
  const frames = loopFrames(v.frames);
  if (frames.length !== v.frames.length || !frames.length) return null;
  // The largest size the set has for this loop.
  const [size, f] = Object.entries(v.files ?? {}).sort(([a], [b]) => Number(b) - Number(a))[0] ?? [];
  const edge = int(Number(size), 16, 1024);
  const columns = int(f?.columns, 1, 64);
  const rows = int(f?.rows, 1, 64);
  if (
    edge === null ||
    columns === null ||
    rows === null ||
    !isName(f?.webm) ||
    !isName(f?.sprite) ||
    columns * rows < frames.length
  )
    return null;
  return {
    variant: v.variant,
    size: edge,
    webm: fileUrl(version, f.webm),
    sprite: fileUrl(version, f.sprite),
    columns,
    rows,
    frames,
  };
}

/** What a page or the learning app gets of a live set, in this language. */
export function mascotView(row: MascotRow, language: string, owner: MascotView["owner"] = "operator"): MascotView {
  const m = row.manifest;
  const stills: Record<string, MascotStill> = {};
  for (const [slot, s] of Object.entries(m.stills ?? {})) {
    if (!SLOT.test(slot) || !s || typeof s !== "object") continue;
    const still = stillOf(row.version, s, language);
    if (still) stills[slot] = still;
  }
  const speech: MascotSpeechLoop[] = [];
  for (const v of m.speech ?? []) {
    const loop = speechLoopOf(row.version, v);
    if (loop) speech.push(loop);
  }
  const scale = typeof m.stillScale === "number" && m.stillScale > 0.5 && m.stillScale <= 1 ? m.stillScale : 0.9;
  return { owner, name: row.name, spokenName: row.spokenName, version: row.version, stillScale: scale, stills, speech };
}

/**
 * One file of a live set, for /v1/mascot/files/:version/:name; null for anything else. The viewer's
 * organisation's own set first, read as that organisation (row-level security): a file of another
 * organisation's set is never found. Then the operator's, for every signed-in person.
 */
export async function mascotFile(
  sql: Sql,
  version: string,
  name: string,
  viewer?: Claims | null,
): Promise<{ bytes: Buffer; type: string } | null> {
  if (!VERSION.test(version) || !MASCOT_FILE.test(name)) return null;
  if (viewer?.tid && viewer.kind !== "account") {
    const tenantId = viewer.tid;
    const own = await withTenant(sql, { tenantId }, async (tx) => {
      const rows = await tx<{ bytes: Buffer; contentType: string }[]>`
        select f.bytes, f.content_type from tenant_mascot_files f join tenant_mascot m on m.tenant_id = f.tenant_id and m.version = f.version
        where f.tenant_id = ${tenantId} and f.version = ${version} and f.name = ${name}`;
      // A file of what the platform blocked is found for nobody of the organisation (ADR 0375).
      return rows[0] && (await fileBlocked(tx, tenantId, version, name)) ? "blocked" : rows[0];
    });
    if (own === "blocked") return null;
    if (own) return { bytes: own.bytes, type: own.contentType };
  }
  const [r] = await sql<{ bytes: Buffer; contentType: string }[]>`
    select f.bytes, f.content_type from platform_mascot_files f join platform_mascot m on m.id and m.version = f.version
    where f.version = ${version} and f.name = ${name}`;
  return r ? { bytes: r.bytes, type: r.contentType } : null;
}

/**
 * A file of the organisation's live set that the platform blocked, for its global administrators'
 * preview only (ADR 0375): null when it isn't blocked (the normal route serves it) or isn't there.
 * Read in the organisation's transaction.
 */
export async function blockedFile(
  tx: Tx,
  tenantId: string,
  version: string,
  name: string,
): Promise<{ bytes: Buffer; type: string } | null> {
  if (!VERSION.test(version) || !MASCOT_FILE.test(name)) return null;
  const [f] = await tx<{ bytes: Buffer; contentType: string }[]>`
    select f.bytes, f.content_type from tenant_mascot_files f join tenant_mascot m on m.tenant_id = f.tenant_id and m.version = f.version
    where f.tenant_id = ${tenantId} and f.version = ${version} and f.name = ${name}`;
  if (!f || !(await fileBlocked(tx, tenantId, version, name))) return null;
  return { bytes: f.bytes, type: f.contentType };
}

/**
 * Whether a file of an organisation's set is blocked (ADR 0375): the whole set is, or the file
 * belongs to a blocked slot or speech loop of that version's manifest. Read in the organisation's
 * transaction; the manifest only when a part is blocked.
 */
async function fileBlocked(tx: Tx, tenantId: string, version: string, name: string): Promise<boolean> {
  const blocks = await blocksInForce(tx, tenantId);
  if (blocks.set) return true;
  if (!blocks.slots.size && !blocks.speech.size) return false;
  const [m] = await tx<{ manifest: StoredManifest | null }[]>`
    select case when version = ${version} then manifest else pending_manifest end as manifest from tenant_mascot where tenant_id = ${tenantId}`;
  return blockedFiles(m?.manifest ?? {}, blocks).has(name);
}

/** At most this much of the operator's description goes into a prompt. */
const ABOUT_MAX = 2000;

/** The set's description in this language, English when it has none; null when missing or not plain text. */
export function personaAbout(manifest: StoredManifest | null | undefined, language: string): string | null {
  const about = manifest?.persona?.about;
  if (!about || typeof about !== "object" || Array.isArray(about)) return null;
  const pick = (l: string) => {
    const v = (about as Record<string, unknown>)[l];
    if (typeof v !== "string") return null;
    // One block of plain text: no markup that could close the prompt's block, no control characters.
    const clean = v
      .replace(/[<>]/g, " ")
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .replace(/[ \t]+/g, " ")
      .trim()
      .slice(0, ABOUT_MAX);
    return clean || null;
  };
  return pick(language.slice(0, 2).toLowerCase()) ?? pick("en");
}

/** The mascot as the AI speaks for it (ADR 0368). */
export interface MascotPersona {
  /** As written, for the screen. */
  name: string;
  /** As voices say it. */
  spokenName: string;
  /** The operator's description in the person's language, English otherwise; null without one. */
  about: string | null;
}

/**
 * The mascot for one person, from the set they see (the operator's or their organisation's own,
 * ADR 0370): null without a set or with the neutral figure (then nothing of it reaches a prompt).
 */
export async function mascotPersona(sql: Sql, user: Claims, language = "en"): Promise<MascotPersona | null> {
  const row = (
    await resolveMascot(sql, user).catch(
      warnIgnored("mascot.resolve", "the mascot couldn't be read: the assistant speaks without its persona", null),
    )
  )?.row;
  if (!row?.name?.trim()) return null;
  return {
    name: row.name.trim(),
    spokenName: row.spokenName?.trim() || row.name.trim(),
    about: personaAbout(row.manifest, language),
  };
}

/** A text for a voice with the mascot's written name swapped for its spoken one. */
export function sayName(text: string, persona: { name: string; spokenName: string } | null): string {
  if (!persona || persona.name === persona.spokenName) return text;
  return text.split(persona.name).join(persona.spokenName);
}
