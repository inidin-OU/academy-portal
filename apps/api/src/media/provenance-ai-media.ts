/**
 * Marking a file the AI made, in memory: the label, then Content Credentials over it, through the signer's
 * container where there is one; a file with credentials of its own is passed on as it came.
 */
import { ContentCredentialsUnavailable } from "./content-credentials-error.js";
import { generatorName } from "./names.js";
import { inspectCredentials, providerCredentials } from "./provenance-inspect.js";
import { C2PA_TYPES } from "./provenance-library.js";
import { signC2pa } from "./provenance-manifest.js";
import { markRemote } from "./provenance-remote.js";
import { fileSigner, requireSupportedFormat, UNCHECKED_FILE, UNSUPPORTED_FORMAT } from "./provenance-policy.js";
import { record } from "./provenance-state.js";
import { takeIn } from "./provenance-take-in.js";
import {
  AI_MEDIA_KINDS,
  type AiMediaInfo,
  type ContentCredentialsConfig,
  type Credentials,
  type Marked,
} from "./provenance-types.js";
import { mayCarryC2pa, mediaType, withXmp } from "./provenance-xmp.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Marks a file the AI made: the XMP label, then Content Credentials over the labelled file. A file
 * with Content Credentials of its own stays byte for byte what the provider sent (the label would
 * break its signature; its manifest already says what made it). With a signer socket, the signer in
 * its container does this; when it can't be reached, the file gets the label here.
 */
export async function markAiMedia(config: ContentCredentialsConfig, data: Buffer, info: AiMediaInfo): Promise<Marked> {
  const type = mediaType(data);
  requireSupportedFormat(config, { info, mediaType: type, bytes: data.length });
  const socket = config.contentCredentials.socket;
  const { reason, ...marked }: Marked & { reason?: string } = socket
    ? ((await markRemote(socket, data, info)) ??
      (await markLocally(
        { contentCredentials: { ...config.contentCredentials, socket: null, cert: null, key: null, stored: null } },
        data,
        info,
      )))
    : await markLocally(config, data, info);
  const unsigned = marked.credentials === "none" || marked.credentials === "unchecked";
  const why = unsigned
    ? (reason ??
      (!type || !C2PA_TYPES.has(type)
        ? UNSUPPORTED_FORMAT
        : marked.credentials === "unchecked"
          ? UNCHECKED_FILE
          : "the remote signer returned an unsigned file"))
    : null;
  // In production nothing the AI made leaves without Content Credentials (ADR 0303): no signature, no file.
  const refused = unsigned && (config.contentCredentials.mode ?? "test") === "production";
  record(config, {
    info,
    mediaType: type,
    bytes: data.length,
    came: marked.came ?? null,
    outcome: refused ? "refused" : marked.credentials,
    reason: why,
  });
  if (refused) throw new ContentCredentialsUnavailable(why!);
  return marked;
}

/** Marks in this process: the label, and Content Credentials where the library and a certificate are set up. */
export async function markHere(config: ContentCredentialsConfig, data: Buffer, info: AiMediaInfo): Promise<Marked> {
  const { reason: _reason, ...marked } = await markLocally(config, data, info);
  return marked;
}

/** Produces the local marks together with the reason for this file's unsigned result. */
async function markLocally(
  config: ContentCredentialsConfig,
  data: Buffer,
  info: AiMediaInfo,
): Promise<Marked & { reason?: string }> {
  const type = mediaType(data);
  const signable = !!type && C2PA_TYPES.has(type);
  const seen = await inspectCredentials(config, data).catch(
    warnIgnored("media.c2pa-inspect", "a file's content credentials couldn't be read: it counts as having none", null),
  );
  if (seen && seen.state !== "none") {
    // Switched on (ADR 0385): taken in as the parent of the portal's own manifest, its manifest kept inside.
    const taken = signable && type ? await takeIn(config, data, type, AI_MEDIA_KINDS[info.kind]) : null;
    if (taken && Buffer.isBuffer(taken))
      return { data: taken, marks: { xmp: false, c2pa: true }, credentials: "ours", came: seen };
    // Someone else's Content Credentials: passed on as they came.
    const credentials: Credentials = providerCredentials(seen);
    if (credentials !== "provider")
      console.warn(
        `Content Credentials of ${generatorName(info.generator)} (${info.kind}): ${credentials}${seen.signer ? `, signed by ${generatorName(seen.signer)}` : ""}${seen.ai ? "" : ", no AI source type"}`,
      );
    return { data, marks: { xmp: false, c2pa: credentials === "provider" }, credentials, came: seen };
  }
  // Not read (no library here) and possibly signed: left alone rather than broken.
  if (!seen && mayCarryC2pa(data))
    return {
      data,
      marks: { xmp: false, c2pa: false },
      credentials: "unchecked",
      came: null,
      reason: signable ? UNCHECKED_FILE : UNSUPPORTED_FORMAT,
    };
  const labelled = withXmp(data, info);
  const base = labelled ?? data;
  const { signing: s, reason } = await fileSigner(config, type);
  if (!s || !type)
    return {
      data: base,
      marks: { xmp: !!labelled, c2pa: false },
      credentials: "none",
      came: seen,
      reason: reason ?? UNSUPPORTED_FORMAT,
    };
  try {
    return {
      data: await signC2pa(s, base, type, info),
      marks: { xmp: !!labelled, c2pa: true },
      credentials: "ours",
      came: seen,
    };
  } catch (err) {
    console.warn(`Content Credentials not added: ${(err as Error).message}`);
    return {
      data: base,
      marks: { xmp: !!labelled, c2pa: false },
      credentials: "none",
      came: seen,
      reason: (err as Error).message,
    };
  }
}
