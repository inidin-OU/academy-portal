/**
 * Taking a file that came with Content Credentials in as the parent of a manifest of the portal's own (ADR 0385),
 * where that is switched on; shared by the marking of AI-made files, uploads and files on disk.
 */
import { PARENT, signManifest, signManifestFile } from "./provenance-manifest.js";
import { signer } from "./provenance-signer.js";
import type { ContentCredentialsConfig, ManifestParts } from "./provenance-types.js";

/**
 * A file with Content Credentials taken in rather than passed on, where that is switched on (ADR
 * 0385): the portal opens it as the parent of a manifest of its own, which keeps the file's
 * manifests inside, so the first signer stays in the history. Null when switched off, or when it
 * can't be signed: the file is then passed on as it came.
 */
export async function takeIn(
  config: ContentCredentialsConfig,
  data: Buffer | { path: string; out: string },
  type: string,
  title: string,
): Promise<Buffer | string | null> {
  if (!config.contentCredentials.ingestSigned) return null;
  const s = await signer(config);
  if (!s) return null;
  const parts: ManifestParts = {
    title,
    actions: [{ action: "c2pa.opened", parameters: { ingredientIds: [PARENT] } }],
    parent: Buffer.isBuffer(data) ? data : { path: data.path },
  };
  try {
    if (Buffer.isBuffer(data)) return await signManifest(s, data, type, parts);
    await signManifestFile(s, data.path, data.out, type, parts);
    return data.out;
  } catch (err) {
    console.warn(
      `Content Credentials: a signed file could not be taken in, passed on as it came: ${(err as Error).message}`,
    );
    return null;
  }
}
