/**
 * The manifest the portal signs: its claim generator and release, its actions and gathered assertions, the parent and
 * placed ingredients, and the signing of a file in memory or on disk.
 */
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkoutCommit } from "../checkout-commit.js";
import { contentCredentialsProduct, generatorName } from "./names.js";
import {
  AI_MEDIA_KINDS,
  C2PA_SPEC_VERSION,
  CONTENT_CREDENTIALS_PRODUCT_VERSION,
  TRAINED_ALGORITHMIC_MEDIA,
  type AiMediaInfo,
  type Builder,
  type ManifestParts,
  type Signing,
} from "./provenance-types.js";
import { debugIgnored } from "../logging/ignored.js";

let release: string | null = null;
/** The running version for the manifest: the product version, then the commit the server runs from ("dev" where there is none). */
function runningRelease(): string {
  if (release) return release;
  const configured = /^[0-9a-f]{7,40}$/i.test(process.env.SOURCE_COMMIT ?? "")
    ? process.env.SOURCE_COMMIT!.toLowerCase()
    : null;
  let commit = configured;
  try {
    commit ??= checkoutCommit(dirname(fileURLToPath(import.meta.url)));
  } catch {
    commit = null;
  }
  return (release = `${CONTENT_CREDENTIALS_PRODUCT_VERSION}+${commit ? commit.slice(0, 12) : "dev"}`);
}

/** The label the parent ingredient goes by inside a manifest. */
export const PARENT = "parent";

/**
 * The ingredients of a manifest: the parent, and the parts placed into the file. The library copies
 * an ingredient's own manifests into the file and records how they validated (C2PA 2.4 §18.16.11);
 * one without a manifest that is known to be AI-made says so itself.
 */
async function addIngredients(builder: Builder, type: string, parts: ManifestParts): Promise<void> {
  if (parts.parent) {
    const json = JSON.stringify({
      ...JSON.parse(PARENT_JSON),
      ...(parts.parentAi ? { digital_source_type: TRAINED_ALGORITHMIC_MEDIA } : {}),
    });
    await builder.addIngredient(
      json,
      Buffer.isBuffer(parts.parent)
        ? { buffer: parts.parent, mimeType: parts.parentType ?? type }
        : { path: parts.parent.path, mimeType: parts.parentType ?? type },
    );
  }
  for (const c of parts.components ?? []) {
    const json = JSON.stringify({
      title: "Part",
      relationship: "componentOf",
      label: c.label,
      ...(c.ai ? { digital_source_type: TRAINED_ALGORITHMIC_MEDIA } : {}),
    });
    await builder.addIngredient(json, { path: c.asset.path, mimeType: c.type });
  }
}

/** Signs a file on disk into `out` (another path), without reading it whole (ADR 0320). */
export async function signManifestFile(
  s: Signing,
  path: string,
  out: string,
  type: string,
  parts: ManifestParts,
): Promise<void> {
  const builder = manifestBuilder(s, type, parts);
  await addIngredients(builder, type, parts);
  await s.sign(builder, { path, mimeType: type }, { path: out });
  if (
    !(
      await stat(out).catch(
        debugIgnored("media.c2pa-output", "a signed file that is missing is said by the error that follows", null),
      )
    )?.size
  )
    throw new Error("no signed output");
}

/** Signs a file in memory and answers the signed bytes. */
export async function signManifest(s: Signing, data: Buffer, type: string, parts: ManifestParts): Promise<Buffer> {
  const builder = manifestBuilder(s, type, parts);
  await addIngredients(builder, type, parts);
  const out: { buffer: Buffer | null } = { buffer: null };
  await s.sign(builder, { buffer: data, mimeType: type }, out);
  if (!out.buffer) throw new Error("no signed output");
  return out.buffer;
}

const PARENT_JSON = JSON.stringify({ title: "Original", relationship: "parentOf", label: PARENT });

/** The builder with the portal's manifest: who made it, what it says, and how ingredients are checked. */
function manifestBuilder(s: Signing, type: string, parts: ManifestParts): Builder {
  return s.lib.Builder.withJson(
    {
      claim_generator_info: [
        { name: contentCredentialsProduct(), version: runningRelease(), specVersion: C2PA_SPEC_VERSION },
      ],
      title: parts.title,
      format: type,
      assertions: [
        // What the portal itself did and says: a created assertion (the conformance rubric asks for the
        // actions there), with nothing left out.
        { label: "c2pa.actions.v2", data: { actions: parts.actions, allActionsIncluded: true }, created: true },
        ...(parts.gathered ?? []),
      ],
      // Compressed (Brotli, C2PA 11.2.4) where the library can for the format: pictures today. It halves
      // what the manifest adds to a file; a verifier reads either form (ADR 0362).
      // An ingredient's manifest is validated as it is taken in, against the C2PA trust lists for signers
      // and time-stamp authorities, so its recorded results say trusted where a verifier would (ADR 0417).
      // Nothing is fetched for it: no remote manifests, no OCSP.
    } as never,
    JSON.stringify({
      trust: s.trust,
      verify: { verify_trust: true, verify_timestamp_trust: true, ocsp_fetch: false, remote_manifest_fetch: false },
      builder: { thumbnail: { enabled: false } },
      core: { prefer_compress_manifests: s.compress },
    }),
  );
}

/** A file a model made on the portal's request: the portal says so itself. */
export function signC2pa(s: Signing, data: Buffer, type: string, info: AiMediaInfo): Promise<Buffer> {
  // A software agent needs a name (the conformance rubric checks it): without one it is left out.
  const agent = generatorName(info.generator);
  return signManifest(s, data, type, {
    title: AI_MEDIA_KINDS[info.kind],
    actions: [
      {
        action: "c2pa.created",
        digitalSourceType: TRAINED_ALGORITHMIC_MEDIA,
        ...(agent ? { softwareAgent: { name: agent } } : {}),
      },
    ],
  });
}
