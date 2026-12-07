/**
 * Changes of an organisation's own set: applied to the live set or to a folder's draft, and made from an uploaded
 * picture or speech loop. The pictures are made here, a few at a time in this process.
 */
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { scanUpload } from "../../security/upload-scan.js";
import {
  decodeBase64,
  dropOtherVersions,
  emptySet,
  LIMITS,
  newVersion,
  slotEntry,
  slotPictures,
  speechLoop,
  storeVersion,
} from "../own-set.js";
import { noSet, type Change, type Row } from "./common.js";

/** Pictures being made at once in this process: the decoder is heavy, and each upload waits its turn. */
const AT_ONCE = 2;
const WAITING = 20;
let running = 0;
const queue: (() => void)[] = [];
async function oneOfFew<T>(run: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) {
    if (queue.length >= WAITING)
      throw new HttpError(503, "mascot_busy", "many pictures are being processed; try again in a minute");
    await new Promise<void>((resolve) => queue.push(resolve));
  } else running++;
  try {
    return await run();
  } finally {
    // The place goes straight to the next one waiting.
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

/** Applies a change to the live set as a new version, live at once; a draft stays as it is. */
export async function changeLive(tx: Tx, req: FastifyRequest, change: Change, rights = false): Promise<string> {
  const tenantId = req.user.tid;
  const [r] = await tx<
    Row[]
  >`select name, manifest, version from tenant_mascot where tenant_id = ${tenantId} for update`;
  if (!r) throw noSet();
  const next = change(structuredClone(r.manifest ?? emptySet()), r.name);
  const version = newVersion();
  const m = await storeVersion(tx, tenantId, {
    target: version,
    from: r.version,
    manifest: next.manifest,
    fresh: next.fresh,
  });
  await tx`update tenant_mascot set manifest = ${tx.json(m as never)}, version = ${version}, updated_by = ${req.user.sub}, updated_at = now() where tenant_id = ${tenantId}`;
  if (rights)
    await tx`update tenant_mascot set rights_by = ${req.user.sub}, rights_at = now() where tenant_id = ${tenantId}`;
  await dropOtherVersions(tx, tenantId);
  return version;
}

/** Applies a change to the draft of a folder being sent; nothing goes live. */
export async function changeDraft(tx: Tx, req: FastifyRequest, change: Change): Promise<void> {
  const tenantId = req.user.tid;
  const [r] = await tx<
    Row[]
  >`select name, pending_manifest, pending_version from tenant_mascot where tenant_id = ${tenantId} for update`;
  if (!r?.pendingManifest?.draft || !r.pendingVersion)
    throw new HttpError(409, "mascot_no_draft", "start the folder's upload first");
  const { draft, ...base } = r.pendingManifest;
  const next = change(base, r.name);
  const m = await storeVersion(tx, tenantId, {
    target: r.pendingVersion,
    from: r.pendingVersion,
    manifest: next.manifest,
    fresh: next.fresh,
  });
  const changed = {
    slots: [...new Set([...draft.slots, ...(next.slots ?? [])])],
    speech: [...new Set([...draft.speech, ...(next.speech ?? [])])],
  };
  await tx`update tenant_mascot set pending_manifest = ${tx.json({ ...m, draft: changed } as never)}, pending_rights_by = ${req.user.sub}, pending_rights_at = now(),
      updated_by = ${req.user.sub}, updated_at = now() where tenant_id = ${tenantId}`;
}

/** A slot's files from the picture sent, as a change; the picture is made outside the transaction. */
export async function slotChange(slot: string, bytes: unknown): Promise<Change> {
  // Scanned like every upload, before the picture is made from it (ADR 0407).
  if (Buffer.isBuffer(bytes) && bytes.length) await scanUpload(bytes, "mascot picture");
  const { files, names } = await oneOfFew(() => slotPictures(slot, bytes));
  return (m, name) => ({
    manifest: { ...m, stills: { ...m.stills, [slot]: slotEntry(m, slot, name, names) } },
    fresh: files,
    slots: [slot],
  });
}

const SpeechBody = z
  .object({ timing: z.unknown(), webm: z.string(), sprite: z.string(), rights: z.unknown() })
  .strict();

/** A speech loop's files from its prepared trio sent, as a change; the loop is made outside the transaction. */
export async function speechChange(variant: string, body: unknown): Promise<Change> {
  const parsed = SpeechBody.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "mascot_speech_invalid", "send timing, webm and sprite");
  const { timing, webm, sprite } = parsed.data;
  const video = decodeBase64(webm, "webm", LIMITS.webm),
    still = decodeBase64(sprite, "sprite", LIMITS.spriteUpload);
  // The WebM is kept as sent and played to every member: both scanned like every upload (ADR 0407).
  await scanUpload(video, "mascot speech video");
  await scanUpload(still, "mascot speech sprite");
  const loop = await oneOfFew(() => speechLoop(variant, timing, video, still));
  return (m) => {
    const at = m.speech.findIndex((v) => v.variant === variant);
    const speech = at < 0 ? [...m.speech, loop.entry] : m.speech.map((v, i) => (i === at ? loop.entry : v));
    return { manifest: { ...m, speech }, fresh: loop.files, speech: [variant] };
  };
}
