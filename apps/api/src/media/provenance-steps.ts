/**
 * Steps of the marking in provenance.ts: passing on files that come with Content Credentials, the reason a file
 * stayed unsigned, and what a derived file's manifest says of its original. Their own part to keep each marking
 * function short.
 */
import { headOf, inspectCredentials, inspectCredentialsFile, providerCredentials } from "./provenance-inspect.js";
import { C2PA_TYPES } from "./provenance-library.js";
import { PARENT } from "./provenance-manifest.js";
import { record } from "./provenance-state.js";
import { takeIn } from "./provenance-take-in.js";
import {
  AI_MEDIA_KINDS,
  TRAINED_ALGORITHMIC_MEDIA,
  type AiMediaInfo,
  type ContentCredentialsConfig,
  type Credentials,
  type CredentialsSeen,
  type DerivedAction,
  type FileMarked,
  type ManifestParts,
  type UploadMarked,
} from "./provenance-types.js";
import { mediaType } from "./provenance-xmp.js";
import { warnIgnored } from "../logging/ignored.js";

/** What is known of a file before it is marked: what it is, and the Content Credentials it came with. */
interface Found {
  info: AiMediaInfo;
  type: string | null;
  bytes: number;
  seen: CredentialsSeen;
}

/**
 * A file on disk that comes with Content Credentials: taken in under the portal's own manifest where that is
 * switched on and it is AI-made (`declaredAi`, or as its credentials say), else passed on as it is.
 */
export async function passOnFile(
  config: ContentCredentialsConfig,
  file: { path: string; out: string },
  declaredAi: boolean,
  found: Found,
): Promise<FileMarked> {
  const { info, type, bytes, seen } = found;
  const ai = declaredAi || seen.ai;
  // Switched on (ADR 0385): taken in as the parent of the portal's own manifest.
  const taken =
    ai && type && C2PA_TYPES.has(type)
      ? await takeIn(config, { path: file.path, out: file.out }, type, AI_MEDIA_KINDS[info.kind])
      : null;
  if (taken) {
    record(config, { info, mediaType: type, bytes, came: seen, outcome: "ours", reason: null });
    return { signed: file.out, credentials: "ours", came: seen, ai: true };
  }
  const credentials: Credentials = providerCredentials(seen);
  if (ai) record(config, { info, mediaType: type, bytes, came: seen, outcome: credentials, reason: null });
  return { signed: null, credentials, came: seen, ai };
}

/** An upload that comes with Content Credentials: as `passOnFile`, in memory. */
export async function passOnUpload(
  config: ContentCredentialsConfig,
  data: Buffer,
  declaredAi: boolean,
  found: Found,
): Promise<UploadMarked> {
  const { info, type, seen } = found;
  const ai = declaredAi || seen.ai;
  // Switched on (ADR 0385): taken in as the parent of the portal's own manifest.
  const taken = ai && type && C2PA_TYPES.has(type) ? await takeIn(config, data, type, AI_MEDIA_KINDS.upload) : null;
  if (taken && Buffer.isBuffer(taken)) {
    record(config, { info, mediaType: type, bytes: data.length, came: seen, outcome: "ours", reason: null });
    return { data: taken, marks: { xmp: false, c2pa: true }, credentials: "ours", came: seen, ai: true };
  }
  const credentials: Credentials = providerCredentials(seen);
  if (ai) record(config, { info, mediaType: type, bytes: data.length, came: seen, outcome: credentials, reason: null });
  return { data, marks: { xmp: false, c2pa: credentials === "provider" }, credentials, came: seen, ai };
}

/** The Content Credentials of a derived file's original, where it is at hand and readable. */
export async function originCredentials(
  config: ContentCredentialsConfig,
  original: Buffer | { path: string } | null,
): Promise<CredentialsSeen | null> {
  return !original
    ? null
    : Buffer.isBuffer(original)
      ? await inspectCredentials(config, original).catch(
          warnIgnored(
            "media.c2pa-inspect",
            "a file's content credentials couldn't be read: it counts as having none",
            null,
          ),
        )
      : await inspectCredentialsFile(config, original.path).catch(
          warnIgnored(
            "media.c2pa-inspect",
            "a file's content credentials couldn't be read: it counts as having none",
            null,
          ),
        );
}

/** The media type of a derived file's original, where it is at hand. */
export async function originalTypeOf(original: Buffer | { path: string } | null): Promise<string | null> {
  return !original ? null : Buffer.isBuffer(original) ? mediaType(original) : mediaType(await headOf(original.path));
}

/** What a derived file's manifest says: opened from its original (`asParent`), or made by a model. */
export function derivedParts(
  from: { original: Buffer | { path: string } | null; action: DerivedAction },
  asParent: boolean,
  originalType: string | null,
  carries: boolean,
): ManifestParts {
  return asParent
    ? // The original with its manifest is the parent; the portal opened it and changed its form.
      // The action that made this file names the original too, where C2PA 2.4 allows it (transcoded, repackaged; ADR 0417).
      {
        title: AI_MEDIA_KINDS.derived,
        actions: [
          { action: "c2pa.opened", parameters: { ingredientIds: [PARENT] } },
          {
            action: from.action,
            ...(from.action === "c2pa.transcoded" || from.action === "c2pa.repackaged"
              ? { parameters: { ingredientIds: [PARENT] } }
              : {}),
          },
        ],
        parent: from.original!,
        parentType: originalType!,
        parentAi: !carries,
      }
    : // No manifest to carry: made by a model, and the portal says so.
      {
        title: AI_MEDIA_KINDS.derived,
        actions: [{ action: "c2pa.created", digitalSourceType: TRAINED_ALGORITHMIC_MEDIA }],
      };
}
