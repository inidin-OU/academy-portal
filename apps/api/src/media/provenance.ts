/**
 * Machine-readable marks on media the AI made (Art. 50 (2) AI Act; ADR 0290, ADR 0295), on top of
 * the visible AI marks the pages show:
 * - the IPTC digital source type "trainedAlgorithmicMedia" in the file's XMP (JPEG, PNG), which
 *   image tools, search engines and social networks read;
 * - Content Credentials (C2PA), signed with the platform's certificate, where the native library and
 *   a certificate are set up (JPEG, PNG, MP4, MP3, WAV).
 * A file that comes with Content Credentials of its own (a provider's) is read with the C2PA library
 * and passed on unchanged: nothing here signs over, replaces or removes another signer's manifest.
 * Production rejects unsupported formats and required signatures that could not be added. In test mode,
 * the file keeps the available marks and `credentials` says what it carries.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ContentCredentialsUnavailable } from "./content-credentials-error.js";
import { contentCredentialsProduct, generatorName } from "./names.js";
import { markAiMedia } from "./provenance-ai-media.js";
import { headOf, inspectCredentials, inspectCredentialsFile } from "./provenance-inspect.js";
import { C2PA_READ } from "./provenance-library.js";
import { PARENT, signManifest, signManifestFile } from "./provenance-manifest.js";
import { SIGNER_MAX_BYTES } from "./provenance-remote.js";
import { fileSigner, requireSupportedFormat } from "./provenance-policy.js";
import { derivedParts, originalTypeOf, originCredentials, passOnFile, passOnUpload } from "./provenance-steps.js";
import { record } from "./provenance-state.js";
import {
  AI_MEDIA_KINDS,
  TRAINED_ALGORITHMIC_MEDIA,
  type AiMediaInfo,
  type ContentCredentialsConfig,
  type DerivedAction,
  type FileMarked,
  type ManifestParts,
  type Marked,
  type UploadMarked,
} from "./provenance-types.js";
import { mayCarryC2pa, mediaType } from "./provenance-xmp.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";

// The parts' exports, under the names callers import from this module.
export { markAiMedia, markHere } from "./provenance-ai-media.js";
export { inspectCredentials, inspectCredentialsFile } from "./provenance-inspect.js";
export { SIGNER_MAX_BYTES } from "./provenance-remote.js";
export {
  contentCredentialsKeyProtection,
  contentCredentialsKeySource,
  contentCredentialsOn,
  timeStampsNote,
} from "./provenance-signer.js";
export {
  contentCredentialsError,
  recordContentCredentials,
  resetContentCredentials,
  timeStampsMissedCount,
} from "./provenance-state.js";
export {
  AI_MEDIA_KINDS,
  C2PA_SPEC_VERSION,
  CONTENT_CREDENTIALS_PRODUCT_VERSION,
  CREDENTIALS,
  TRAINED_ALGORITHMIC_MEDIA,
} from "./provenance-types.js";
export type {
  AiMediaInfo,
  AiMediaKind,
  ContentCredentialsConfig,
  ContentCredentialsLine,
  Credentials,
  CredentialsSeen,
  DerivedAction,
  FileMarked,
  Marked,
  UploadMarked,
} from "./provenance-types.js";
export { mediaType, withXmp, xmpPacket } from "./provenance-xmp.js";

// The names that go into a file (ADR 0500): the generator's, and the product's.
export { contentCredentialsProduct, generatorName };

export { ContentCredentialsUnavailable };

/**
 * A download the AI made (a provider's video), marked on the way into the library: read into memory up
 * to SIGNER_MAX_BYTES and marked there; a larger one is kept in a file of its own, read and signed
 * where it lies (ADR 0320), and streamed on from there. The file goes when the stream ends.
 */
export async function markAiStream(
  config: ContentCredentialsConfig,
  body: Readable,
  info: AiMediaInfo,
): Promise<Readable> {
  const parts: Buffer[] = [];
  let size = 0;
  const it = body[Symbol.asyncIterator]();
  for (;;) {
    const next = await it.next();
    if (next.done) break;
    const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value as Uint8Array);
    parts.push(chunk);
    size += chunk.length;
    if (size > SIGNER_MAX_BYTES) {
      const dir = await mkdtemp(join(tmpdir(), "c2pa-large-"));
      const gone = () =>
        void rm(dir, { recursive: true, force: true }).catch(
          debugIgnored("files.temp-remove", "a temporary folder that can't be removed is left to the system's cleanup"),
        );
      try {
        const path = join(dir, "in");
        await pipeline(
          Readable.from(
            (async function* () {
              yield* parts;
              for (;;) {
                const more = await it.next();
                if (more.done) return;
                yield more.value as Buffer;
              }
            })(),
          ),
          createWriteStream(path),
        );
        parts.length = 0;
        const marked = await markAiFile(config, path, join(dir, "out"), info);
        const out = createReadStream(marked.signed ?? path);
        out.once("close", gone);
        return out;
      } catch (err) {
        gone();
        throw err;
      }
    }
  }
  return Readable.from([(await markAiMedia(config, Buffer.concat(parts), info)).data]);
}

// ── Files where they lie: read and signed from the disk, whatever their size (ADR 0320) ──

/**
 * One way for every file on disk. Content Credentials it comes with stay; else, where it is
 * AI-made (`ai`), it is signed into `out` with the manifest `parts` gives. The same rules as in
 * memory apply to the format and any required signature.
 */
async function markPath(
  config: ContentCredentialsConfig,
  path: string,
  out: string,
  plan: { info: AiMediaInfo; ai: boolean; parts: (type: string) => ManifestParts | Promise<ManifestParts> },
): Promise<FileMarked> {
  const bytes = (await stat(path)).size;
  const type = mediaType(await headOf(path));
  requireSupportedFormat(config, { info: plan.info, mediaType: type, bytes });
  const production = (config.contentCredentials.mode ?? "test") === "production";
  const seen = await inspectCredentialsFile(config, path).catch(
    warnIgnored("media.c2pa-inspect", "a file's content credentials couldn't be read: it counts as having none", null),
  );
  if (seen && seen.state !== "none")
    return passOnFile(config, { path, out }, plan.ai, { info: plan.info, type, bytes, seen });
  if (!plan.ai) return { signed: null, credentials: "none", came: seen, ai: false };
  const { signing: s, reason } = await fileSigner(config, type, !!seen);
  let why = reason ?? "the file could not be signed";
  if (s && type) {
    try {
      await signManifestFile(s, path, out, type, await plan.parts(type));
      record(config, { info: plan.info, mediaType: type, bytes, came: seen, outcome: "ours", reason: null });
      return { signed: out, credentials: "ours", came: seen, ai: true };
    } catch (err) {
      why = (err as Error).message;
      await rm(out, { force: true }).catch(
        debugIgnored("files.temp-remove", "a temporary file that can't be removed is left to the system's cleanup"),
      );
      console.warn(`Content Credentials not added to a file on disk (${plan.info.kind}): ${why}`);
    }
  }
  record(config, {
    info: plan.info,
    mediaType: type,
    bytes,
    came: seen,
    outcome: production ? "refused" : "none",
    reason: why,
  });
  if (production) throw new ContentCredentialsUnavailable(why);
  return { signed: null, credentials: "none", came: seen, ai: true };
}

/** A file a model made on the portal's request, on disk: as `markAiMedia`, without reading it whole. */
export const markAiFile = (
  config: ContentCredentialsConfig,
  path: string,
  out: string,
  info: AiMediaInfo,
): Promise<FileMarked> => {
  const agent = generatorName(info.generator);
  return markPath(config, path, out, {
    info,
    ai: true,
    parts: () => ({
      title: AI_MEDIA_KINDS[info.kind],
      actions: [
        {
          action: "c2pa.created",
          digitalSourceType: TRAINED_ALGORITHMIC_MEDIA,
          ...(agent ? { softwareAgent: { name: agent } } : {}),
        },
      ],
    }),
  });
};

/** An uploaded file on disk: as `markUploadedMedia`, without reading it whole. */
export const markUploadedFile = (
  config: ContentCredentialsConfig,
  path: string,
  out: string,
  upload: { declaredAi: boolean },
): Promise<FileMarked> =>
  markPath(config, path, out, {
    info: { generator: "uploaded", kind: "upload" },
    ai: upload.declaredAi,
    parts: () => ({
      title: AI_MEDIA_KINDS.upload,
      actions: [{ action: "c2pa.opened", parameters: { ingredientIds: [PARENT] } }],
      gathered: [
        {
          label: "c2pa.metadata",
          data: {
            "@context": { Iptc4xmpExt: "http://iptc.org/std/Iptc4xmpExt/2008-02-29/" },
            "Iptc4xmpExt:DigitalSourceType": TRAINED_ALGORITHMIC_MEDIA,
          },
        },
      ],
      parent: { path },
    }),
  });

/** How people changed a file the portal cut together: by hand, with tools that make nothing up. */
const HUMAN_EDITS = "http://cv.iptc.org/newscodes/digitalsourcetype/humanEdits";

/**
 * A file the portal made from AI-made ones, on disk (a cut of recordings). Opened from the first
 * recording as its parent and with the others placed into it, edited by the person who cut it (C2PA
 * 2.4 §18.15.2, ADR 0385). A recording with Content Credentials of its own keeps them inside; one
 * without says it is AI-made in its ingredient. Without `originals` (none at hand): made by a model.
 */
export const markDerivedFile = (
  config: ContentCredentialsConfig,
  path: string,
  out: string,
  originals: string[] = [],
): Promise<FileMarked> =>
  markPath(config, path, out, {
    info: { generator: "derived", kind: "derived" },
    ai: true,
    parts: async () => {
      if (!originals.length)
        return {
          title: AI_MEDIA_KINDS.derived,
          actions: [{ action: "c2pa.created", digitalSourceType: TRAINED_ALGORITHMIC_MEDIA }],
        };
      const described = await Promise.all(
        originals.map(async (p) => ({
          path: p,
          type: mediaType(await headOf(p)) ?? "video/mp4",
          signed:
            ((
              await inspectCredentialsFile(config, p).catch(
                warnIgnored(
                  "media.c2pa-inspect",
                  "a file's content credentials couldn't be read: it counts as having none",
                  null,
                ),
              )
            )?.state ?? "none") !== "none",
        })),
      );
      const [first, ...rest] = described;
      const components = rest.map((c, i) => ({
        label: `part${i + 1}`,
        asset: { path: c.path },
        type: c.type,
        ai: !c.signed,
      }));
      return {
        title: AI_MEDIA_KINDS.derived,
        actions: [
          { action: "c2pa.opened", parameters: { ingredientIds: [PARENT] } },
          ...components.map((c) => ({ action: "c2pa.placed", parameters: { ingredientIds: [c.label] } })),
          { action: "c2pa.edited", digitalSourceType: HUMAN_EDITS },
        ],
        parent: { path: first!.path },
        parentType: first!.type,
        parentAi: !first!.signed,
        components,
      };
    },
  });

// ── Files people upload, and files the portal makes from other files (ADR 0317) ──

/**
 * A file a person uploads. It is read like any other: Content Credentials it comes with stay as
 * they are, and tell whether it is AI-made also where the uploader didn't say. A file without any
 * that its uploader calls AI-made gets the portal's signature. The portal didn't make it and can't
 * know, so the manifest says only what is true: the portal opened this file (it is the parent), and
 * was told that a trained model made it (gathered metadata with the IPTC digital source type), not
 * a statement of the portal's own. The bytes of the content stay as they were uploaded.
 * A file nobody calls AI-made and that carries no credentials is passed on untouched, without a line.
 * Production accepts supported formats and requires a signature for files declared AI-made.
 */
export async function markUploadedMedia(
  config: ContentCredentialsConfig,
  data: Buffer,
  upload: { declaredAi: boolean },
): Promise<UploadMarked> {
  const type = mediaType(data);
  const info: AiMediaInfo = { generator: "uploaded", kind: "upload" };
  requireSupportedFormat(config, { info, mediaType: type, bytes: data.length });
  const production = (config.contentCredentials.mode ?? "test") === "production";
  const seen = await inspectCredentials(config, data).catch(
    warnIgnored("media.c2pa-inspect", "a file's content credentials couldn't be read: it counts as having none", null),
  );
  if (seen && seen.state !== "none")
    return passOnUpload(config, data, upload.declaredAi, { info, type, bytes: data.length, seen });
  if (!upload.declaredAi)
    return {
      data,
      marks: { xmp: false, c2pa: false },
      credentials: seen ? "none" : mayCarryC2pa(data) ? "unchecked" : "none",
      came: seen,
      ai: false,
    };
  const { signing: s, reason } = await fileSigner(config, type, !!seen);
  let why = reason ?? "the file could not be signed";
  if (s && type) {
    try {
      const signed = await signManifest(s, data, type, {
        title: AI_MEDIA_KINDS.upload,
        actions: [{ action: "c2pa.opened", parameters: { ingredientIds: [PARENT] } }],
        gathered: [
          {
            label: "c2pa.metadata",
            data: {
              "@context": { Iptc4xmpExt: "http://iptc.org/std/Iptc4xmpExt/2008-02-29/" },
              "Iptc4xmpExt:DigitalSourceType": TRAINED_ALGORITHMIC_MEDIA,
            },
          },
        ],
        parent: data,
      });
      record(config, { info, mediaType: type, bytes: data.length, came: seen, outcome: "ours", reason: null });
      return { data: signed, marks: { xmp: false, c2pa: true }, credentials: "ours", came: seen, ai: true };
    } catch (err) {
      why = (err as Error).message;
      console.warn(`Content Credentials not added to an upload: ${why}`);
    }
  }
  record(config, {
    info,
    mediaType: type,
    bytes: data.length,
    came: seen,
    outcome: production ? "refused" : "none",
    reason: why,
  });
  if (production) throw new ContentCredentialsUnavailable(why);
  return { data, marks: { xmp: false, c2pa: false }, credentials: "none", came: seen, ai: true };
}

/**
 * A file the portal made from another one (another format, another size): the original's Content
 * Credentials are lost in the making, so the new file gets the portal's, with the original as its
 * parent and its manifest inside, and the one thing the portal did. Whoever checks the new file
 * sees the whole history, back to what made the original. Only where the original carries Content
 * Credentials or is known to be AI-made (`ai`); any other file is passed on as it is. `original`
 * is null where it isn't at hand (a film too large to read): then `ai` alone decides.
 */
export async function markDerivedMedia(
  config: ContentCredentialsConfig,
  data: Buffer,
  from: { original: Buffer | { path: string } | null; action: DerivedAction; ai?: boolean },
): Promise<Marked> {
  const type = mediaType(data);
  const info: AiMediaInfo = { generator: "derived", kind: "derived" };
  requireSupportedFormat(config, { info, mediaType: type, bytes: data.length });
  const production = (config.contentCredentials.mode ?? "test") === "production";
  const original = from.original;
  const origin = await originCredentials(config, original);
  const carries = !!origin && origin.state !== "none";
  if (!carries && !from.ai) return { data, marks: { xmp: false, c2pa: false }, credentials: "none", came: origin };
  const originalType = await originalTypeOf(original);
  // The original is this file's parent wherever it is at hand and the library reads its format
  // (C2PA 2.4 §18.15.2, ADR 0385): with its manifest inside, or saying it is AI-made where it has none.
  const asParent = !!original && !!originalType && C2PA_READ.has(originalType);
  const { signing: s, reason } = await fileSigner(config, type);
  let why = reason ?? "the file could not be signed";
  if (s && type) {
    try {
      const signed = await signManifest(s, data, type, derivedParts(from, asParent, originalType, carries));
      record(config, { info, mediaType: type, bytes: data.length, came: origin, outcome: "ours", reason: null });
      return { data: signed, marks: { xmp: false, c2pa: true }, credentials: "ours", came: origin };
    } catch (err) {
      why = (err as Error).message;
      console.warn(`Content Credentials not added to a derived file: ${why}`);
    }
  }
  record(config, {
    info,
    mediaType: type,
    bytes: data.length,
    came: origin,
    outcome: production ? "refused" : "none",
    reason: why,
  });
  if (production) throw new ContentCredentialsUnavailable(why);
  return { data, marks: { xmp: false, c2pa: false }, credentials: "none", came: origin };
}
