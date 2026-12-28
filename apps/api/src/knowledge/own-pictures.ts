import { createHash, randomBytes } from "node:crypto";
import type { Keyring } from "../crypto/keyring.js";
import { open, seal } from "../crypto/kms.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { keepLessonPicture, lessonPictureKey, recordLessonPicture } from "../media/lesson-picture-files.js";
import type { PictureNote } from "./pictures.js";

/**
 * Pictures of an organisation's own material (ADR 0409). A document its uploader declared own or
 * licensed for keeping (ADR 0400) keeps the pictures that were described in it: redrawn PNGs
 * (ADR 0394), sealed in the object store with a key of their own, which the organisation's key seals.
 * Their passage names them (`[picture:<id>]`), so the course factory can show them in its courses
 * (`![…](knowledge-picture:<id>)`); when a course is made, each becomes a lesson picture under the
 * portal's own address. A new version of the document replaces them, deleting it deletes them.
 */
import { ignoreDeleteFailure, warnIgnored } from "../logging/ignored.js";

const F_KEY = "knowledge_document_pictures.data_key";
/** Origins whose pictures stay with the document. */
export const KEEPS_PICTURES = ["own", "licensed_permanent"];
/** How a passage names a kept picture, and how a course shows it. */
export const PICTURE_MARK = (id: string) => `[picture:${id}]`;
export const PICTURE_REF = /!\[([^\]\n]*)\]\(knowledge-picture:([0-9a-f-]{36})\)/g;

interface Deps {
  sql: Sql;
  keyring: Keyring;
  store: ObjectStore;
}

const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
const aad = (tenantId: string, id: string) => `knowledge-picture:${tenantId}:${id}`;

/**
 * What keeps a document's pictures while it is read, or null when its origin keeps none. The
 * pictures of its earlier version go first.
 */
export async function pictureKeeper(
  deps: Deps,
  tenantId: string,
  documentId: string,
): Promise<((png: Buffer, note: PictureNote, seq: number) => Promise<string | null>) | null> {
  const [doc] = await withTenant(
    deps.sql,
    { tenantId },
    (tx) => tx<{ origin: string | null }[]>`select origin from knowledge_documents where id = ${documentId}`,
  );
  await dropPictures(deps, tenantId, documentId);
  if (!doc?.origin || !KEEPS_PICTURES.includes(doc.origin)) return null;
  return async (png, note, seq) => {
    const id = crypto.randomUUID();
    const key = randomBytes(32);
    const storageKey = `knowledge-pictures/${tenantId}/${documentId}/${id}`;
    await deps.store.put(storageKey, seal(key, png, aad(tenantId, id)));
    const { width, height } = pngSize(png);
    await withTenant(deps.sql, { tenantId }, async (tx) => {
      const sealedKey = await deps.keyring.encrypt(tx, tenantId, F_KEY, key.toString("base64"));
      await tx`
        insert into knowledge_document_pictures (id, tenant_id, document_id, seq, kind, alt, sha256, width, height, storage_key, data_key)
        values (${id}, ${tenantId}, ${documentId}, ${seq}, ${note.kind}, ${note.description.slice(0, 500)}, ${createHash("sha256").update(png).digest("hex")}, ${width}, ${height}, ${storageKey}, ${sealedKey})
      `;
    });
    return id;
  };
}

/** Deletes a document's kept pictures (a new version, the document going). */
export async function dropPictures(deps: Deps, tenantId: string, documentId: string): Promise<void> {
  const gone = await withTenant(
    deps.sql,
    { tenantId },
    (tx) => tx<{ storageKey: string }[]>`
    delete from knowledge_document_pictures where document_id = ${documentId} returning storage_key
  `,
  );
  for (const g of gone) await deps.store.deletePrefix(g.storageKey).catch(ignoreDeleteFailure);
}

/**
 * A kept picture as PNG bytes, only the organisation's own and only while its document is ready and
 * still declared own or licensed for keeping; null otherwise.
 */
export async function openPicture(
  deps: Deps,
  tenantId: string,
  id: string,
  /** For a topic of the course factory: only from sources it may read (ADR 0402), as its research does. */
  kitTopic?: { id: string; givenOnly: boolean },
): Promise<{ png: Buffer; alt: string } | null> {
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    const given = (topicId: string) =>
      tx`exists (select 1 from knowledge_source_kit_topics st where st.source_id = d.source_id and st.topic_id = ${topicId})`;
    const [p] = await tx<{ storageKey: string; dataKey: string; alt: string }[]>`
      select p.storage_key, p.data_key, p.alt from knowledge_document_pictures p join knowledge_documents d on d.id = p.document_id
      where p.id = ${id} and d.status = 'ready' and d.origin = any(${KEEPS_PICTURES}::text[])
        ${
          kitTopic
            ? kitTopic.givenOnly
              ? tx`and ${given(kitTopic.id)}`
              : tx`and (${given(kitTopic.id)} or not exists (select 1 from knowledge_source_kit_topics st where st.source_id = d.source_id))`
            : tx``
        }
    `;
    if (!p) return null;
    const body = await deps.store.get(p.storageKey);
    if (!body) return null;
    const parts: Buffer[] = [];
    for await (const chunk of body) parts.push(chunk as Buffer);
    const key = Buffer.from(await deps.keyring.decrypt(tx, tenantId, F_KEY, p.dataKey), "base64");
    return { png: open(key, Buffer.concat(parts), aad(tenantId, id)), alt: p.alt };
  });
}

/** Where a course's lesson pictures are kept and served (`/v1/lesson-pictures/…`): PNG, and JPEG since ADR 0562. */
export const LESSON_PICTURE_PATH = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{16})\.(png|jpg)$/;

/**
 * A lesson's text with the kept pictures it shows copied into the course: each becomes a lesson
 * picture under the portal's own address; one that isn't the organisation's own (gone, another
 * organisation's, not declared own) stays as its words only.
 */
export async function lessonPictures(
  /** `within`: the transaction that makes the course, where it isn't committed yet: the pictures' rows go in it. */
  deps: (Deps & { within?: Tx }) | null,
  tenantId: string,
  courseId: string,
  markdown: string,
  kitTopic?: { id: string; givenOnly: boolean },
): Promise<string> {
  const ids = new Set([...markdown.matchAll(PICTURE_REF)].map((m) => m[2] ?? ""));
  ids.delete("");
  if (!ids.size) return markdown;
  const done = new Map<string, string | null>();
  for (const id of ids) {
    const picture = deps
      ? await openPicture(deps, tenantId, id, kitTopic).catch(
          warnIgnored(
            "knowledge.own-picture",
            "a picture of own material couldn't be opened: the course shows its description",
            null,
          ),
        )
      : null;
    done.set(id, deps && picture ? await keepKnowledgePicture(deps, tenantId, courseId, picture.png) : null);
  }
  return markdown.replace(PICTURE_REF, (_all, alt: string, id: string) => {
    const url = done.get(id);
    return url ? `![${alt}](${url})` : alt ? `*${alt}*` : "";
  });
}

/** A picture of own material kept as the course's lesson picture, with its row (ADR 0562): answers its address. */
async function keepKnowledgePicture(
  deps: Deps & { within?: Tx },
  tenantId: string,
  courseId: string,
  png: Buffer,
): Promise<string> {
  const kept = { tenantId, courseId, source: "knowledge" as const, ai: false, uploadedBy: null };
  if (!deps.within)
    return (await keepLessonPicture(deps, { ...kept, picture: { data: png, ext: "png", ...pngSize(png) } })).url;
  const { storageKey, url } = lessonPictureKey(tenantId, courseId, "png");
  await deps.store.put(storageKey, png);
  await recordLessonPicture(deps.within, { ...kept, storageKey, bytes: png.length, ...pngSize(png) });
  return url;
}
