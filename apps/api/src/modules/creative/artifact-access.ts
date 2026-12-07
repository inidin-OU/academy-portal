import type { CreativeArtifact, CreativeArtifactDetail, CreativeAsset } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { requireCreativeMember } from "./access.js";

export type ArtifactRow = Omit<CreativeArtifact, "createdAt" | "updatedAt"> & {
  content: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};
export const artifactJson = ({ content: _content, createdAt, updatedAt, ...a }: ArtifactRow): CreativeArtifact => ({
  ...a,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});
export async function loadArtifact(tx: Tx, spaceId: string, artifactId: string, lock = false): Promise<ArtifactRow> {
  // SELECT FOR UPDATE also applies UPDATE policies. Distinguish a visible read-only
  // draft from an unknown private ID before locking; the locked read rechecks RLS.
  if (lock) {
    const visible = await loadArtifact(tx, spaceId, artifactId);
    if (!visible.mine && !visible.editable) throw forbidden();
  }
  const [a] = await tx<ArtifactRow[]>`
    select a.*, creative_member_name(a.owner_id) as owner_name,
      coalesce(a.owner_id=creative_current_member_id(a.space_id),false) as mine,
      creative_artifact_permission(a,true) as editable
    from creative_artifacts a where a.id=${artifactId} and a.space_id=${spaceId}
    ${lock ? tx`for update of a` : tx``}
  `;
  if (!a) throw notFound("creative artifact");
  return a;
}
export function checkArtifactRevision(a: ArtifactRow, revision: number) {
  if (a.revision !== revision)
    throw new HttpError(409, "creative_conflict", "this draft has changed; reload before saving");
}
export function requireArtifactEditor(a: ArtifactRow) {
  if (!a.editable) throw forbidden();
}
export function requireArtifactOwner(a: ArtifactRow) {
  if (!a.mine) throw forbidden();
}
export async function requireCreativeAuthor(tx: Tx, spaceId: string) {
  const space = await requireCreativeMember(tx, spaceId, false, true);
  if (!["owner", "trainer", "student"].includes(space.role)) throw forbidden();
  const [member] = await tx<{ id: string }[]>`select creative_current_member_id(${spaceId}) as id`;
  if (!member?.id) throw forbidden();
  return { space, memberId: member.id };
}
export async function artifactAssets(tx: Tx, artifactId: string): Promise<CreativeAsset[]> {
  const assets = await tx<(Omit<CreativeAsset, "createdAt"> & { createdAt: Date })[]>`
    select id, artifact_id, filename, mime, bytes, sha256, created_at, ai_generated from creative_assets
    where artifact_id=${artifactId} and state='ready' order by created_at,id
  `;
  return assets.map(({ aiGenerated, ...a }) => ({
    ...a,
    createdAt: a.createdAt.toISOString(),
    ...(aiGenerated ? { aiGenerated: true } : {}),
  }));
}
export async function artifactDetail(tx: Tx, a: ArtifactRow): Promise<CreativeArtifactDetail> {
  const shares = a.mine
    ? await tx<{ memberId: string; role: "viewer" | "editor" }[]>`
    select member_id,role from creative_artifact_shares where artifact_id=${a.id} order by member_id
  `
    : [];
  return { artifact: artifactJson(a), content: a.content, assets: await artifactAssets(tx, a.id), shares };
}
