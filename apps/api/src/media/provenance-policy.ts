/** The supported output formats and file-specific reasons for refusing unsigned media. */
import { ContentCredentialsUnavailable } from "./content-credentials-error.js";
import { C2PA_TYPES } from "./provenance-library.js";
import { signerResult } from "./provenance-signer.js";
import { record, type LineFacts } from "./provenance-state.js";
import type { ContentCredentialsConfig } from "./provenance-types.js";

/** The file format cannot carry a signature created by this installation. */
export const UNSUPPORTED_FORMAT = "this kind of file can not be signed";
/** The existing credentials of this file could not be inspected. */
export const UNCHECKED_FILE = "the C2PA library isn't here to read the file";

/** Checks the output format before production passes on, marks or returns the file. */
export function requireSupportedFormat(
  config: ContentCredentialsConfig,
  file: Pick<LineFacts, "info" | "mediaType" | "bytes">,
): void {
  if (config.contentCredentials.mode !== "production" || (file.mediaType && C2PA_TYPES.has(file.mediaType))) return;
  record(config, { ...file, came: null, outcome: "refused", reason: UNSUPPORTED_FORMAT });
  throw new ContentCredentialsUnavailable(UNSUPPORTED_FORMAT);
}

/** Selects a signer for this file, or explains which step prevented signing it. */
export async function fileSigner(config: ContentCredentialsConfig, type: string | null, readable = true) {
  if (!type || !C2PA_TYPES.has(type)) return { signing: null, reason: UNSUPPORTED_FORMAT };
  if (!readable) return { signing: null, reason: UNCHECKED_FILE };
  const result = await signerResult(config);
  return "reason" in result ? { signing: null, reason: result.reason } : { signing: result, reason: null };
}
