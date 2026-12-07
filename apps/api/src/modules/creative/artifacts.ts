/** Creative artifact routes: drafts and canvases, their sharing, and the versions kept of them. */
import {
  boardAssetOf,
  CreativeMermaidContent,
  CreativeProtocolContent,
  emptyCreativeBoard,
  emptyCreativeMermaid,
  RenameCreativeVersion,
  SaveCreativeVersion,
  type CreativeBoardScene,
} from "@academy/contracts";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import {
  CreateCreativeArtifact,
  ShareCreativeArtifact,
  UpdateCreativeArtifact,
  type CreativeVersion,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { creativeActor, creativeEvent, requireCreativeMember, withCreative } from "./access.js";
import { trashCreativeDraft } from "../../trash/trash.js";
import {
  artifactAssets,
  artifactDetail,
  artifactJson,
  checkArtifactRevision,
  loadArtifact,
  requireArtifactEditor,
  requireArtifactOwner,
  requireCreativeAuthor,
  type ArtifactRow,
} from "./artifact-access.js";

const SpaceId = z.object({ id: z.uuid() });
const ArtifactId = SpaceId.extend({ artifactId: z.uuid() });
const VersionId = ArtifactId.extend({ versionId: z.uuid() });
const Revision = z.object({ revision: z.number().int().positive() });
const AvailableCreate = CreateCreativeArtifact.extend({
  kind: z.enum(["document", "file", "link", "whiteboard", "mermaid", "protocol", "canvas"]),
});
const Content = {
  document: z.object({ text: z.string().max(1_000_000) }).strict(),
  file: z.object({}).strict(),
  link: z
    .object({
      url: z
        .url()
        .max(4000)
        .refine((s) => ["http:", "https:"].includes(new URL(s).protocol)),
    })
    .strict(),
  mermaid: CreativeMermaidContent,
  protocol: CreativeProtocolContent,
};
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical((value as Record<string, unknown>)[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
};
type VersionRow = Omit<CreativeVersion, "createdAt"> & { createdAt: Date };
const versionJson = (v: VersionRow): CreativeVersion => ({ ...v, createdAt: v.createdAt.toISOString() });

/** Ids of the room's work embedded in a document with a canvas. */
function embeds(doc: unknown): string[] {
  const out = new Set<string>();
  const walk = (n: unknown, depth: number) => {
    if (!n || typeof n !== "object" || depth > 30) return;
    const node = n as { type?: string; attrs?: { artifactId?: unknown }; content?: unknown[] };
    if (node.type === "creativeEmbed" && typeof node.attrs?.artifactId === "string") out.add(node.attrs.artifactId);
    if (Array.isArray(node.content)) for (const c of node.content) walk(c, depth + 1);
  };
  walk(doc, 0);
  return [...out];
}
/** A fixed version of a draft as it stands (or the same one again for an unchanged retry). */
/**
 * The parts of a canvas a submission is made of (ADR 0111): the chosen elements, what lies on a
 * chosen sheet, the labels of chosen shapes, and only the files these show.
 */
function partOf(
  scene: CreativeBoardScene,
  chosen: string[],
): { content: Record<string, unknown>; assets: Set<string> } {
  const live = scene.elements.filter((e) => !e.isDeleted),
    ids = new Set(chosen);
  for (const e of live)
    if (e.type === "frame" && ids.has(e.id)) for (const c of live) if (c.frameId === e.id) ids.add(c.id);
  for (const e of live) if (typeof e.containerId === "string" && ids.has(e.containerId)) ids.add(e.id);
  const elements = live.filter((e) => ids.has(e.id));
  if (!elements.length)
    throw new HttpError(400, "creative_selection_empty", "none of the chosen parts is on this canvas");
  const fileIds = new Set(
    elements.flatMap((e) => (e.type === "image" && typeof e.fileId === "string" ? [e.fileId] : [])),
  );
  const files = Object.fromEntries(Object.entries(scene.files).filter(([key]) => fileIds.has(key)));
  const assets = new Set<string>();
  for (const e of elements) {
    const asset = (e.customData as { assetId?: unknown } | undefined)?.assetId;
    if (typeof asset === "string") assets.add(asset);
  }
  for (const f of Object.values(files)) {
    const asset = boardAssetOf(f);
    if (asset) assets.add(asset);
  }
  return { content: { ...scene, elements, files }, assets };
}
async function snapshot(
  tx: Tx,
  id: string,
  a: ArtifactRow,
  part?: { elementIds: string[]; title?: string },
): Promise<{ version: CreativeVersion; created: boolean }> {
  const [pending] = await tx`select id from creative_assets where artifact_id=${a.id} and state='pending' limit 1`;
  if (pending) throw new HttpError(409, "creative_upload_pending", "wait for uploads before saving a version");
  let manifest = (await artifactAssets(tx, a.id)).map(
    ({ createdAt: _createdAt, artifactId: _artifactId, ...asset }) => asset,
  );
  let content = a.content,
    title = a.title;
  if (part) {
    if (a.kind !== "whiteboard") throw new HttpError(400, "invalid_body", "only a canvas can be saved in parts");
    const picked = partOf(a.content as unknown as CreativeBoardScene, part.elementIds);
    content = picked.content;
    manifest = manifest.filter((f) => picked.assets.has(f.id));
    title = part.title ?? a.title;
  }
  const sha256 = createHash("sha256")
    .update(canonical({ title, kind: a.kind, content, manifest }))
    .digest("hex");
  const [prior] = await tx<
    VersionRow[]
  >`select id,artifact_id,number,revision,title,label,kind,sha256,created_at from creative_versions where artifact_id=${a.id} and revision=${a.revision} and sha256=${sha256}`;
  if (prior) return { version: versionJson(prior), created: false };
  const [number] = await tx<
    { next: number }[]
  >`select coalesce(max(number),0)+1 as next from creative_versions where artifact_id=${a.id}`;
  if (number!.next > 200) throw new HttpError(409, "creative_limit", "at most 200 saved versions per draft");
  const [version] = await tx<VersionRow[]>`
    insert into creative_versions(artifact_id,number,revision,title,kind,content,manifest,sha256,created_by)
    values(${a.id},${number!.next},${a.revision},${title},${a.kind},${tx.json(content as postgres.JSONValue)},${tx.json(manifest)},${sha256},creative_current_member_id(${id}))
    returning id,artifact_id,number,revision,title,label,kind,sha256,created_at
  `;
  return { version: versionJson(version!), created: true };
}
/** What the artifact route parts share: built once per registration in creativeArtifactRoutes. */
type ArtifactRoutes = { app: FastifyInstance; sql: Sql; authed: ReturnType<typeof authedOptions> };

/** Signed-in accounts only, and no draft is cached on the way. */
const authedOptions = (app: FastifyInstance) => ({
  preHandler: [
    app.authenticateAccount,
    async (_req: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "private, no-store");
    },
  ],
});

/** Registers the artifact routes of a space; the parts below share the options built here. */
export async function creativeArtifactRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const authed = authedOptions(app);
  const ctx: ArtifactRoutes = { app, sql, authed };
  registerArtifactRoutes(ctx);
  registerArtifactChangeRoutes(ctx);
  registerVersionRoutes(ctx);
}

/** A space's drafts and canvases: listing, creating and reading one. */
function registerArtifactRoutes({ app, sql, authed }: ArtifactRoutes) {
  app.get("/v1/creative/spaces/:id/artifacts", authed, async (req) => {
    const { id } = SpaceId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await requireCreativeMember(tx, id);
      const rows = await tx<ArtifactRow[]>`
        select a.*,creative_member_name(a.owner_id) as owner_name,
          coalesce(a.owner_id=creative_current_member_id(a.space_id),false) as mine,
          creative_artifact_permission(a,true) as editable
        from creative_artifacts a where space_id=${id} order by updated_at desc,id limit 200
      `;
      return { artifacts: rows.map(artifactJson) };
    });
  });
  app.post("/v1/creative/spaces/:id/artifacts", authed, async (req, reply) => {
    const { id } = SpaceId.parse(req.params);
    const body = parseBody(AvailableCreate, req.body);
    const actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      const { space, memberId } = await requireCreativeAuthor(tx, id);
      await tx`select pg_advisory_xact_lock(hashtextextended(${id},124))`;
      const [quota] = await tx<{ count: number }[]>`select creative_draft_count(${id}) as count`;
      if (quota!.count >= 100) throw new HttpError(409, "creative_limit", "at most 100 drafts per person in one space");
      if (body.projectId) {
        const [p] = await tx<
          { archived: boolean }[]
        >`select archived from creative_projects where id=${body.projectId} and space_id=${id}`;
        if (!p) throw notFound("creative project");
        if (p.archived) throw new HttpError(409, "archived", "this project is archived");
      }
      const content =
        body.kind === "document"
          ? { text: "" }
          : body.kind === "link"
            ? { url: "" }
            : body.kind === "whiteboard"
              ? emptyCreativeBoard()
              : body.kind === "mermaid"
                ? emptyCreativeMermaid()
                : body.kind === "protocol"
                  ? { entries: [] }
                  : body.kind === "canvas"
                    ? { doc: { type: "doc", content: [] }, text: "" }
                    : {};
      const [created] = await tx<{ id: string }[]>`
        insert into creative_artifacts(space_id,owner_id,kind,title,content,project_id)
        values(${id},${memberId},${body.kind},${body.title},${tx.json(content as postgres.JSONValue)},${body.projectId}) returning id
      `;
      await creativeEvent(tx, actor, space, "artifact.created", created!.id);
      return artifactDetail(tx, await loadArtifact(tx, id, created!.id));
    });
    return reply.status(201).send(result);
  });
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId", authed, async (req) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => artifactDetail(tx, await loadArtifact(tx, id, artifactId)));
  });
}

/** Changing a draft, deleting it, and its sharing. */
function registerArtifactChangeRoutes({ app, sql, authed }: ArtifactRoutes) {
  app.patch("/v1/creative/spaces/:id/artifacts/:artifactId", { ...authed, bodyLimit: 9 * 1024 * 1024 }, async (req) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const body = parseBody(UpdateCreativeArtifact, req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const a = await loadArtifact(tx, id, artifactId, true);
      checkArtifactRevision(a, body.revision);
      if (body.content !== undefined || body.title !== undefined) requireArtifactEditor(a);
      if (body.archived !== undefined) requireArtifactOwner(a);
      if (body.archived === false) await requireCreativeMember(tx, id, false, true);
      let content = a.content;
      if (body.content !== undefined) {
        const [sharedText] = await tx`select artifact_id from creative_text_states where artifact_id=${artifactId}`;
        if (sharedText) throw new HttpError(409, "creative_editor_required", "use the collaborative text editor");
        if (!(a.kind in Content))
          throw new HttpError(409, "creative_editor_required", "use the matching collaborative editor");
        content = parseBody(Content[a.kind as keyof typeof Content], body.content);
        // A work log shows photos of this draft only.
        if (a.kind === "protocol") {
          const ids = [...new Set((content as CreativeProtocolContent).entries.flatMap((e) => e.assetIds))];
          const known = ids.length
            ? await tx<
                { id: string }[]
              >`select id from creative_assets where artifact_id=${artifactId} and id in ${tx(ids)}`
            : [];
          if (known.length !== ids.length)
            throw new HttpError(400, "creative_protocol_photo", "a photo of this log is missing");
        }
      }
      await tx`update creative_artifacts set title=${body.title ?? a.title},content=${tx.json(content as postgres.JSONValue)},archived=${body.archived ?? a.archived} where id=${artifactId}`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "artifact.updated", artifactId);
      return artifactDetail(tx, await loadArtifact(tx, id, artifactId));
    });
  });
  app.delete("/v1/creative/spaces/:id/artifacts/:artifactId", authed, async (req, reply) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const { revision } = parseBody(Revision, req.body);
    const actor = await creativeActor(sql, req.user);
    const draft = await withCreative(sql, actor, async (tx) => {
      const a = await loadArtifact(tx, id, artifactId, true);
      requireArtifactOwner(a);
      checkArtifactRevision(a, revision);
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "artifact.deleted", artifactId);
      // A room's canvas is made again for its person, group or class: deleting one starts it afresh, as before.
      if (a.canvasRole) {
        await tx`delete from creative_artifacts where id=${artifactId}`;
        return null;
      }
      return a;
    });
    // A draft goes to the trash (ADR 0326): only its owner restores it, for 30 days. On the owner
    // connection, so an archived room's drafts go too; the revision guards against a change since.
    if (draft && !(await trashCreativeDraft(sql, { artifactId, revision: draft.revision, title: draft.title }))) {
      throw new HttpError(409, "creative_conflict", "this draft has changed; reload before saving");
    }
    return reply.status(204).send();
  });
  app.put("/v1/creative/spaces/:id/artifacts/:artifactId/sharing", authed, async (req) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const body = parseBody(ShareCreativeArtifact, req.body);
    if (new Set(body.members.map((m) => m.memberId)).size !== body.members.length)
      throw new HttpError(400, "invalid_body", "duplicate share recipient");
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      const a = await loadArtifact(tx, id, artifactId, true);
      requireArtifactOwner(a);
      checkArtifactRevision(a, body.revision);
      for (const share of body.members) {
        const [member] = await tx<
          { role: string }[]
        >`select role from creative_members where id=${share.memberId} and space_id=${id} and status='active'`;
        if (
          !member ||
          !["owner", "trainer", "student", "viewer"].includes(member.role) ||
          (member.role === "viewer" && share.role === "editor")
        )
          throw forbidden();
      }
      await tx`delete from creative_artifact_shares where artifact_id=${artifactId}`;
      for (const share of body.members)
        await tx`insert into creative_artifact_shares(artifact_id,member_id,role) values(${artifactId},${share.memberId},${share.role})`;
      await tx`update creative_artifacts set visibility=${body.visibility},space_role=${body.spaceRole} where id=${artifactId}`;
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "artifact.sharing", artifactId);
      return artifactDetail(tx, await loadArtifact(tx, id, artifactId));
    });
  });
}

/** The versions kept of a draft: listing, keeping, naming and reading them. */
function registerVersionRoutes({ app, sql, authed }: ArtifactRoutes) {
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId/versions", authed, async (req) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await loadArtifact(tx, id, artifactId);
      const versions = await tx<
        VersionRow[]
      >`select id,artifact_id,number,revision,title,label,kind,sha256,created_at from creative_versions where artifact_id=${artifactId} order by number desc limit 200`;
      return { versions: versions.map(versionJson) };
    });
  });
  app.post("/v1/creative/spaces/:id/artifacts/:artifactId/versions", authed, async (req, reply) => {
    const { id, artifactId } = ArtifactId.parse(req.params);
    const { revision, elementIds, title, label } = parseBody(SaveCreativeVersion, req.body);
    const actor = await creativeActor(sql, req.user);
    const result = await withCreative(sql, actor, async (tx) => {
      const a = await loadArtifact(tx, id, artifactId, true);
      requireArtifactEditor(a);
      checkArtifactRevision(a, revision);
      const kept = await snapshot(tx, id, a, elementIds ? { elementIds, title } : undefined),
        created = kept.created;
      let version = kept.version;
      // A name given when keeping the state (ADR 0115); an unchanged canvas names the state it already has.
      if (label) {
        const [named] = await tx<VersionRow[]>`update creative_versions set label=${label} where id=${version.id}
          returning id,artifact_id,number,revision,title,label,kind,sha256,created_at`;
        if (named) version = versionJson(named);
      }
      // A document with a canvas keeps its embedded work with it (ADR 0088): what the author may edit is saved too.
      if (created && a.kind === "canvas")
        for (const embedId of embeds(a.content.doc).slice(0, 50)) {
          let embedVersion: string | null = null;
          try {
            const e = await loadArtifact(tx, id, embedId);
            if (e.editable && e.kind !== "canvas") {
              const locked = await loadArtifact(tx, id, embedId, true);
              embedVersion = (await snapshot(tx, id, locked)).version.id;
            }
          } catch (err) {
            if (!(err instanceof HttpError)) throw err;
          }
          await tx`insert into creative_version_embeds(version_id,artifact_id,embed_version_id) values(${version.id},${embedId},${embedVersion}) on conflict do nothing`;
        }
      const space = await requireCreativeMember(tx, id);
      if (created) await creativeEvent(tx, actor, space, "version.created", version.id);
      return { version };
    });
    return reply.status(201).send(result);
  });
  /** Names or renames a kept state; only the draft's owner may, and only its name changes (ADR 0115). */
  app.patch("/v1/creative/spaces/:id/artifacts/:artifactId/versions/:versionId", authed, async (req) => {
    const { id, artifactId, versionId } = VersionId.parse(req.params);
    const { label } = parseBody(RenameCreativeVersion, req.body);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await loadArtifact(tx, id, artifactId);
      const [v] = await tx<
        VersionRow[]
      >`update creative_versions set label=${label || null} where id=${versionId} and artifact_id=${artifactId}
        returning id,artifact_id,number,revision,title,label,kind,sha256,created_at`;
      if (!v) throw notFound("creative version");
      const space = await requireCreativeMember(tx, id);
      await creativeEvent(tx, actor, space, "version.renamed", versionId);
      return { version: versionJson(v) };
    });
  });
  app.get("/v1/creative/spaces/:id/artifacts/:artifactId/versions/:versionId", authed, async (req) => {
    const { id, artifactId, versionId } = VersionId.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    return withCreative(sql, actor, async (tx) => {
      await loadArtifact(tx, id, artifactId);
      const [v] = await tx<(VersionRow & { content: Record<string, unknown>; manifest: unknown[] })[]>`
        select id,artifact_id,number,revision,title,label,kind,sha256,created_at,content,manifest from creative_versions where id=${versionId} and artifact_id=${artifactId}
      `;
      if (!v) throw notFound("creative version");
      const { content, manifest, ...metadata } = v;
      const embeds = await tx<
        { artifactId: string; embedVersionId: string | null }[]
      >`select artifact_id,embed_version_id from creative_version_embeds where version_id=${versionId}`;
      return { version: versionJson(metadata), content, manifest, embeds };
    });
  });
}
