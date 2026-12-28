/**
 * Media for a course from the factory (ADR 0164), each on a button, never by itself: the speaker
 * notes of every slide read aloud by the narrator's voice, a freely licensed picture from Wikimedia
 * Commons on each lesson's title slide (with its credit), and, for organisations with HeyGen or
 * Synthesia, an avatar video per lesson from its speaker notes.
 */

import { randomBytes } from "node:crypto";
import { CreateAvatarJobRequest, type CanvasDeck, type DeckItem } from "@academy/contracts";
import type postgres from "postgres";
import type { AiRouter } from "../ai/resolver.js";
import { markedSpeech, recordAudio } from "../ai/audio.js";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { ContentCredentialsConfig } from "../media/provenance.js";
import { integrationRow } from "../integrations/settings.js";
import { imageTypeOf } from "../storage/images.js";
import type { ObjectStore } from "../storage/store.js";
import { FETCH_AGENT } from "./fetch.js";
import { outboundFetch } from "../integrations/http.js";
import { debugIgnored } from "../logging/ignored.js";

const folder = (tenantId: string, id: string) => `presentations/${tenantId}/${id}`;

interface CourseDeck {
  learningObjectId: string;
  title: string;
  presentationId: string;
  deck: CanvasDeck;
}

/** The course's slide decks, in the course's order. */
async function courseDecks(sql: Sql, courseId: string): Promise<CourseDeck[]> {
  return sql<CourseDeck[]>`
    select lo.id as learning_object_id, lo.title, p.id as presentation_id, p.deck
    from learning_objects lo join course_modules m on m.id = lo.module_id
    join presentations p on p.id = (lo.content->>'presentationId')::uuid
    where m.course_id = ${courseId} and lo.type = 'presentation' and lo.trashed_at is null and m.trashed_at is null and p.kind = 'canvas' and p.deck is not null and p.trashed_at is null
    order by m.position, lo.position
  `;
}

const saveDeck = (sql: Sql, id: string, deck: CanvasDeck) =>
  sql`update presentations set deck = ${sql.json(deck as unknown as postgres.JSONValue)}, updated_at = now() where id = ${id}`;

const frames = (deck: CanvasDeck) =>
  deck.path
    .map((id) => deck.items.find((i) => i.id === id))
    .filter((i): i is Extract<DeckItem, { type: "frame" }> => i?.type === "frame");

const AUDIO_EXT: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/aac": "m4a",
};

/**
 * Reads the speaker notes of the course's slides aloud (concept: narration for a voice or an avatar),
 * a few slides per call: each becomes a sound on its slide that plays when the slide is reached. Slides
 * read before are left alone. The voice is the scope's narrator; its cost is recorded.
 */
export async function narrateCourse(
  deps: { sql: Sql; router: AiRouter; store: ObjectStore; config: ContentCredentialsConfig },
  input: {
    scope: string | null;
    tenantId: string;
    courseId: string;
    userId: string | null;
    language: string;
    limit?: number;
  },
): Promise<{ narrated: number; remaining: number }> {
  // A few slides per call: each takes seconds, and a request must end well before the proxy gives up.
  const limit = input.limit ?? 4;
  const speaker = await deps.router.speaker(input.scope, "speech.narration", (served) =>
    recordAudio(deps.sql, {
      tenantId: input.tenantId,
      userId: input.userId,
      feature: "course_narration",
      purpose: "speech.narration",
      platform: input.scope === null,
      served,
    }),
  );
  if (!speaker)
    throw new HttpError(
      409,
      "narration_not_connected",
      "no voice is set up for narration (AI → Course studio: narrator)",
    );
  let narrated = 0;
  let remaining = 0;
  for (const d of await courseDecks(deps.sql, input.courseId)) {
    const deck = d.deck;
    let changed = false;
    for (const f of frames(deck)) {
      if (!f.notes.trim() || deck.items.some((i) => i.id === `narration-${f.id}`)) continue;
      if (narrated >= limit) {
        remaining += 1;
        continue;
      }
      const spoken = await speaker.speak(f.notes, { language: input.language });
      const file = `${randomBytes(12).toString("base64url")}.${AUDIO_EXT[spoken.contentType.split(";")[0]!.trim()] ?? "mp3"}`;
      // Made by the AI: the stored file says so itself (ADR 0317).
      await deps.store.put(
        `${folder(input.tenantId, d.presentationId)}/img/${file}`,
        await markedSpeech(deps.config, spoken, "narration"),
      );
      const size = Math.max(24, Math.round(f.h * 0.06));
      deck.items.push({
        id: `narration-${f.id}`,
        type: "media",
        kind: "audio",
        file,
        ai: true,
        autoplay: true,
        loop: false,
        x: f.x + size / 2,
        y: f.y + f.h - size * 1.5,
        w: size,
        h: size,
        rotation: 0,
        parent: f.id,
      });
      narrated += 1;
      changed = true;
    }
    if (changed) await saveDeck(deps.sql, d.presentationId, deck);
  }
  return { narrated, remaining };
}

/** A freely licensed picture from Wikimedia Commons: its thumbnail, page, licence, author and description. */
export interface CommonsImage {
  url: string;
  page: string;
  license: string;
  artist: string;
  alt: string;
}

/** Licences a course may show with a credit: CC BY, CC BY-SA, CC0 and the public domain, never NC or ND. */
const FREE = /^(cc[ -]?by(-sa)?([ -]\d(\.\d)?)?|cc0|public domain|pd\b)/i;
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The free pictures on Wikimedia Commons for a search, best first. */
export async function findCommonsImages(base: string, query: string): Promise<CommonsImage[]> {
  const url = `${base}/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime&iiurlwidth=960`;
  const res = await outboundFetch(url, {
    headers: { "user-agent": FETCH_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Wikimedia Commons answered ${res.status}`);
  const body = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          index?: number;
          title?: string;
          imageinfo?: {
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            extmetadata?: Record<string, { value?: string }>;
          }[];
        }
      >;
    };
  };
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out: CommonsImage[] = [];
  for (const p of pages) {
    const image = commonsImage(p);
    if (image) out.push(image);
  }
  return out;
}

/** One search result of Commons, as the API answers it. */
interface CommonsPage {
  index?: number;
  title?: string;
  imageinfo?: {
    thumburl?: string;
    descriptionurl?: string;
    mime?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
}

/** A search result as a picture a course may show; null when it is no picture or not freely licensed. */
function commonsImage(p: CommonsPage): CommonsImage | null {
  const info = p.imageinfo?.[0];
  const meta = info?.extmetadata ?? {};
  const license = plain(meta.LicenseShortName?.value ?? "");
  // Drawings (SVG) come as PNG thumbnails.
  if (!info?.thumburl || !info.descriptionurl || !/^image\/(jpeg|png|svg\+xml)$/.test(info.mime ?? "")) return null;
  if (!FREE.test(license) || /\b(nc|nd)\b/i.test(license)) return null;
  const name = (p.title ?? "").replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
  return {
    url: info.thumburl,
    page: info.descriptionurl,
    license,
    artist: plain(meta.Artist?.value ?? "").slice(0, 120) || "Wikimedia Commons",
    alt: (plain(meta.ImageDescription?.value ?? "") || name).slice(0, 200),
  };
}

/**
 * What to search Commons for, most specific first: the lesson's title, then each word of the course's
 * title, then the lesson's longer words. Commons names its files briefly and mostly in English, so a
 * whole title in another language seldom finds anything, its subject often does.
 */
export function pictureQueries(lesson: string, course: string): string[] {
  const words = (t: string, min: number) => t.split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length >= min);
  const lessonWords = words(lesson, 6).sort((a, b) => b.length - a.length);
  return [...new Set([lesson, ...words(course, 5), ...lessonWords])].slice(0, 6);
}

/**
 * The first free JPEG or PNG for the queries, in their order, that no other lesson took; `failed`: Commons
 * couldn't be reached for one of them.
 */
async function firstFreePicture(
  commonsUrl: string,
  queries: string[],
  used: Set<string>,
): Promise<{ found: CommonsImage | null; bytes: Buffer | null; failed: boolean }> {
  let found: CommonsImage | null = null;
  let bytes: Buffer | null = null;
  let failed = false;
  for (const query of queries) {
    const pictures = await findCommonsImages(commonsUrl, query).catch(() => {
      failed = true;
      return [] as CommonsImage[];
    });
    for (const p of pictures.filter((x) => !used.has(x.page))) {
      bytes = await download(p.url, commonsUrl);
      const type = bytes ? imageTypeOf(bytes) : undefined;
      if (type && (type.ext === "jpg" || type.ext === "png")) {
        found = p;
        break;
      }
      bytes = null;
    }
    if (found) break;
  }
  return { found, bytes, failed };
}

/**
 * A free picture on each lesson's title slide (ADR 0164), found by the lesson's title on Wikimedia
 * Commons, copied into the deck (learners' browsers never ask Wikimedia), with its alt text and a
 * credit line (author, licence, Wikimedia Commons). A few slides per call; slides with a picture
 * already, or for which nothing free was found before, are left alone.
 */
export async function illustrateCourse(
  deps: { sql: Sql; store: ObjectStore; commonsUrl: string },
  input: { tenantId: string; courseId: string; limit?: number },
): Promise<{ added: number; remaining: number }> {
  const limit = input.limit ?? 3;
  let added = 0;
  let remaining = 0;
  let tried = 0;
  const [course] = await deps.sql<{ title: string }[]>`select title from courses where id = ${input.courseId}`;
  // A picture once per course: the next lesson takes the next free one.
  const used = new Set<string>();
  for (const d of await courseDecks(deps.sql, input.courseId)) {
    const deck = d.deck;
    const title = frames(deck)[0];
    if (!title || deck.items.some((i) => i.id === `picture-${title.id}` || i.id === `picture-none-${title.id}`))
      continue;
    if (tried >= limit) {
      remaining += 1;
      continue;
    }
    tried += 1;
    const { found, bytes, failed } = await firstFreePicture(
      deps.commonsUrl,
      pictureQueries(d.title.replace(/^[^:]*:\s*/, ""), course?.title ?? ""),
      used,
    );
    const kind = bytes ? imageTypeOf(bytes) : undefined;
    if (!found || !bytes || !kind || (kind.ext !== "jpg" && kind.ext !== "png")) {
      // Commons couldn't be reached: the next call tries again.
      if (failed) continue;
      // Nothing free for this lesson: an empty mark, so the next call doesn't ask again.
      deck.items.push({
        id: `picture-none-${title.id}`,
        type: "text",
        text: "",
        fontSize: 12,
        color: "#64748b",
        align: "left",
        x: title.x,
        y: title.y,
        w: 1,
        h: 1,
        rotation: 0,
        parent: title.id,
      });
      await saveDeck(deps.sql, d.presentationId, deck);
      continue;
    }
    used.add(found.page);
    const image = `${randomBytes(12).toString("base64url")}.${kind.ext}`;
    await deps.store.put(`${folder(input.tenantId, d.presentationId)}/img/${image}`, bytes);
    const box = { x: title.x + title.w * 0.6, y: title.y + title.h * 0.18, w: title.w * 0.36, h: title.h * 0.58 };
    deck.items.push({
      id: `picture-${title.id}`,
      type: "image",
      image,
      alt: found.alt,
      ...box,
      rotation: 0,
      parent: title.id,
    });
    deck.items.push({
      id: `picture-credit-${title.id}`,
      type: "text",
      text: `${found.artist}, ${found.license}, Wikimedia Commons`,
      fontSize: Math.max(10, Math.round(title.h * 0.022)),
      color: "#64748b",
      align: "left",
      x: box.x,
      y: box.y + box.h + title.h * 0.01,
      w: box.w,
      h: title.h * 0.06,
      rotation: 0,
      parent: title.id,
    });
    await saveDeck(deps.sql, d.presentationId, deck);
    added += 1;
  }
  return { added, remaining };
}

/** A picture's bytes, from Wikimedia's own hosts (or the address the platform set for Commons), at most 5 MB. */
async function download(url: string, base: string): Promise<Buffer | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== new URL(base).origin && !/(^|\.)wikimedia\.org$/.test(u.hostname)) return null;
  const res = await outboundFetch(u, {
    headers: { "user-agent": FETCH_AGENT },
    signal: AbortSignal.timeout(20_000),
  }).catch(debugIgnored("commons.media-fetch", "a picture that can't be fetched is left out", null));
  if (!res?.ok) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  return bytes.length <= 5 * 1024 * 1024 ? bytes : null;
}

/**
 * An avatar video per lesson for an organisation with HeyGen or Synthesia (ADR 0164): the lesson's
 * speaker notes are its scenes, one per slide, in the course's language. The jobs run in the AI
 * avatars' worker as any Studio job; the videos appear in the Studio's library.
 */
export async function courseVideos(
  sql: Sql,
  input: {
    tenantId: string;
    userId: string;
    courseId: string;
    provider: "heygen" | "synthesia";
    avatarId: string;
    voiceId?: string;
    language: string;
    test?: boolean;
  },
): Promise<{ jobs: number }> {
  const decks = await courseDecks(sql, input.courseId);
  return withTenant(sql, { tenantId: input.tenantId }, async (tx) => {
    if (!(await integrationRow(tx, input.provider)))
      throw new HttpError(409, "not_connected", `connect ${input.provider} under Administration → Integrations first`);
    let jobs = 0;
    for (const d of decks) {
      const scenes = frames(d.deck)
        .filter((f) => f.notes.trim())
        .slice(0, 50)
        .map((f) => ({
          avatarId: input.avatarId,
          ...(input.voiceId ? { voiceId: input.voiceId } : {}),
          script: f.notes.trim().slice(0, 5000),
        }));
      if (!scenes.length) continue;
      const request = CreateAvatarJobRequest.parse({
        kind: "video",
        provider: input.provider,
        title: d.title.slice(0, 200),
        language: input.language,
        scenes,
        test: input.test ?? false,
      });
      await tx`
        insert into avatar_jobs (tenant_id, provider, kind, title, request, created_by)
        values (${input.tenantId}, ${input.provider}, 'video', ${request.title}, ${tx.json(request as unknown as postgres.JSONValue)}, ${input.userId})
      `;
      jobs += 1;
    }
    return { jobs };
  });
}
