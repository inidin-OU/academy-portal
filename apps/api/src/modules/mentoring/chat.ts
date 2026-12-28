/** A mentoring workspace's chat and files, for its two members only. */
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  MENTORING_FILE_MAX_BYTES,
  MENTORING_FILE_TYPES,
  SendMentoringMessageRequest,
  topics,
  type Locale,
  type MentoringEvent,
  type MentoringFile,
  type MentoringMessage,
  type MentoringMessagePage,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { requireUnrestricted } from "../../policy/person-rights.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { activeOnly, member } from "./access.js";
import { trashInOrganisation } from "../../trash/trash.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const PageQuery = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
/** Chat messages are personal: encrypted under the tenant's key. */
export const F_MESSAGE = "mentoring_messages.body";

interface FileRow {
  aiGenerated?: boolean;
  id: string;
  name: string;
  sizeBytes: string | number;
  uploadedBy: string | null;
  createdAt: Date;
}
const toFile = (f: FileRow): MentoringFile => ({
  id: f.id,
  name: f.name,
  sizeBytes: Number(f.sizeBytes),
  uploadedBy: f.uploadedBy,
  createdAt: f.createdAt.toISOString(),
  ...(f.aiGenerated ? { aiGenerated: true } : {}),
});

interface MessageRow {
  id: string;
  authorId: string | null;
  body: string;
  createdAt: Date;
  deletedAt: Date | null;
  fileId: string | null;
  fileName: string | null;
  fileSize: string | number | null;
  fileBy: string | null;
  fileAt: Date | null;
}

const MESSAGE_SELECT = (tx: Tx) => tx`
  select m.id, m.author_id, m.body, m.created_at, m.deleted_at,
         f.id as file_id, f.name as file_name, f.size_bytes as file_size, f.uploaded_by as file_by, f.created_at as file_at
  from mentoring_messages m left join mentoring_files f on f.id = m.file_id
`;

/** The services the mentoring chat and file routes use. */
interface MentoringChatDeps {
  sql: Sql;
  hub: RealtimeHub;
  keyring: Keyring;
  mailer: Mailer;
  store: ObjectStore;
  webUrl: string;
  config: ContentCredentialsConfig;
}

/** Accepts raw upload bodies and builds what the chat and file route groups share, once per registration. */
function mentoringChatContext(
  app: FastifyInstance,
  { sql, hub, keyring, mailer, store, webUrl, config }: MentoringChatDeps,
) {
  // Uploads stream straight to the object store.
  app.addContentTypeParser(
    "application/octet-stream",
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
  const authed = { preHandler: [app.authenticate] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const push = (tenantId: string, userIds: string[], event: MentoringEvent) =>
    Promise.all(userIds.map((u) => hub.publish(topics.user(tenantId, u), event).catch(ignorePublishFailure)));

  const toMessage = async (tx: Tx, tenantId: string, m: MessageRow): Promise<MentoringMessage> => {
    const deleted = m.deletedAt !== null;
    const body = deleted || !m.body ? "" : await keyring.decryptOr(tx, tenantId, F_MESSAGE, m.body, "");
    const file = m.fileId
      ? toFile({ id: m.fileId, name: m.fileName!, sizeBytes: m.fileSize!, uploadedBy: m.fileBy, createdAt: m.fileAt! })
      : null;
    return {
      id: m.id,
      authorId: m.authorId,
      body,
      file,
      fileRemoved: !deleted && !file && !body,
      deleted,
      createdAt: m.createdAt.toISOString(),
    };
  };

  const markRead = (tx: Tx, tenantId: string, workspaceId: string, userId: string) => tx`
    insert into mentoring_reads (workspace_id, tenant_id, user_id, last_read_at) values (${workspaceId}, ${tenantId}, ${userId}, now())
    on conflict (workspace_id, user_id) do update set last_read_at = now()
  `;

  return { sql, keyring, mailer, store, webUrl, config, authed, scoped, push, toMessage, markRead };
}

type MentoringChatContext = ReturnType<typeof mentoringChatContext>;

/** The chat's messages: reading a page of them and writing one. */
function registerMessageRoutes(app: FastifyInstance, shared: MentoringChatContext): void {
  const { sql, keyring, mailer, webUrl, authed, scoped, push, toMessage, markRead } = shared;
  // ── Chat ────────────────────────────────────────────────────────────────────

  app.get("/v1/mentoring/workspaces/:id/messages", authed, async (req): Promise<MentoringMessagePage> => {
    const { id } = IdParams.parse(req.params);
    const { before, limit } = PageQuery.parse(req.query);
    const user = req.user;
    return withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      const rows = await tx<MessageRow[]>`
        ${MESSAGE_SELECT(tx)}
        where m.workspace_id = ${id} ${before ? tx`and m.created_at < ${before}` : tx``}
        order by m.created_at desc limit ${limit + 1}
      `;
      const page = rows.slice(0, limit).reverse();
      return { messages: await Promise.all(page.map((m) => toMessage(tx, user.tid, m))), hasMore: rows.length > limit };
    });
  });

  app.post("/v1/mentoring/workspaces/:id/messages", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    // Their own messages: not while they restrict communications (ADR 0297).
    await requireUnrestricted(sql, req.user, "communications");
    const body = parseBody(SendMentoringMessageRequest, req.body);
    const user = req.user;
    const { message, w, mail } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      if (body.fileId) {
        const [f] = await tx`select 1 from mentoring_files where id = ${body.fileId} and workspace_id = ${id}`;
        if (!f) throw notFound("file");
      }
      const sealed = body.body ? await keyring.encrypt(tx, user.tid, F_MESSAGE, body.body) : "";
      const [m] = await tx<{ id: string }[]>`
        insert into mentoring_messages (tenant_id, workspace_id, author_id, body, file_id)
        values (${user.tid}, ${id}, ${user.sub}, ${sealed}, ${body.fileId ?? null})
        returning id
      `;
      await markRead(tx, user.tid, id, user.sub);
      await tx`update mentoring_workspaces set updated_at = now() where id = ${id}`;
      // One email per unread stretch: only if the other person read everything since the last one.
      const mail = await tx<{ email: string; name: string; locale: Locale | null; organisation: string }[]>`
        insert into mentoring_reads (workspace_id, tenant_id, user_id, notified_at) values (${id}, ${user.tid}, ${w.other}, now())
        on conflict (workspace_id, user_id) do update set notified_at = now()
          where mentoring_reads.notified_at is null
             or (mentoring_reads.last_read_at is not null and mentoring_reads.last_read_at >= mentoring_reads.notified_at)
        -- No email about a message to someone who restricts communications (ADR 0297).
        returning (select u.email from users u where u.id = ${w.other} and u.erased_at is null and not person_restricts(u.id, 'communications')) as email,
                  (select u.name from users u where u.id = ${w.other}) as name,
                  (select u.locale from users u where u.id = ${w.other}) as locale,
                  (select t.name from tenants t where t.id = ${user.tid}) as organisation
      `;
      const [row] = await tx<MessageRow[]>`${MESSAGE_SELECT(tx)} where m.id = ${m!.id}`;
      return { message: await toMessage(tx, user.tid, row!), w, mail };
    });
    await push(user.tid, [w.mentorId, w.menteeId], { kind: "mentoring.message", workspaceId: id, message });
    for (const u of mail.filter((m) => m.email)) {
      try {
        // The email says who wrote, never what.
        await mailer.send(
          renderMail("message", u.locale, u.email, {
            name: u.name,
            organisation: u.organisation,
            link: `${webUrl}/mentoring/${id}?tab=chat`,
            inviter: user.name,
            topic: "Mentoring",
          }),
        );
      } catch (err) {
        req.log.warn({ err }, "mentoring email failed");
      }
    }
    return reply.status(201).send({ message });
  });
}

/** Taking a message back, marking the chat read, and the typing signal. */
function registerMessageStateRoutes(app: FastifyInstance, shared: MentoringChatContext): void {
  const { sql, authed, scoped, push, toMessage, markRead } = shared;
  /** Authors take back their own messages (the text goes; that a message was deleted stays). */
  app.delete("/v1/mentoring/workspaces/:id/messages/:messageId", authed, async (req, reply) => {
    const { id, messageId } = z.object({ id: z.uuid(), messageId: z.uuid() }).parse(req.params);
    const user = req.user;
    const { message, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      const [m] = await tx<
        { authorId: string | null }[]
      >`select author_id from mentoring_messages where id = ${messageId} and workspace_id = ${id}`;
      if (!m) throw notFound("message");
      if (m.authorId !== user.sub) throw forbidden();
      await tx`update mentoring_messages set body = '', file_id = null, deleted_at = now() where id = ${messageId}`;
      const [row] = await tx<MessageRow[]>`${MESSAGE_SELECT(tx)} where m.id = ${messageId}`;
      return { message: await toMessage(tx, user.tid, row!), w };
    });
    await push(user.tid, [w.mentorId, w.menteeId], { kind: "mentoring.message", workspaceId: id, message });
    return reply.status(204).send();
  });

  app.post("/v1/mentoring/workspaces/:id/read", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const w = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      await markRead(tx, user.tid, id, user.sub);
      return w;
    });
    await push(user.tid, [w.other], {
      kind: "mentoring.read",
      workspaceId: id,
      userId: user.sub,
      at: new Date().toISOString(),
    });
    return reply.status(204).send();
  });

  /** "… is typing": goes to the other person's open tabs, nothing is stored. */
  app.post("/v1/mentoring/workspaces/:id/typing", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const w = await withTenant(sql, scoped(user), (tx) => member(tx, user.sub, id));
    activeOnly(w);
    await push(user.tid, [w.other], { kind: "mentoring.typing", workspaceId: id, userId: user.sub });
    return reply.status(204).send();
  });
}

/** The workspace's files, and uploading one. */
function registerFileListRoutes(app: FastifyInstance, shared: MentoringChatContext): void {
  const { sql, store, config, authed, scoped, push } = shared;
  // ── Files ───────────────────────────────────────────────────────────────────

  app.get("/v1/mentoring/workspaces/:id/files", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const files = await withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      const rows = await tx<FileRow[]>`
        select id, name, size_bytes, uploaded_by, created_at, ai_generated from mentoring_files where workspace_id = ${id} order by created_at desc
      `;
      return rows.map(toFile);
    });
    return { files };
  });

  /** Upload: the raw bytes as application/octet-stream, the name in `x-file-name` (URI-encoded). */
  app.post(
    "/v1/mentoring/workspaces/:id/files",
    { ...authed, bodyLimit: MENTORING_FILE_MAX_BYTES + 1024 },
    async (req, reply) => {
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      let name: string;
      try {
        name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
          .trim()
          .slice(0, 200);
      } catch {
        name = "";
      }
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
      if (!name || !ext || !MENTORING_FILE_TYPES[ext])
        throw new HttpError(415, "unsupported_file", "this kind of file can't be shared");
      if (!(req.body instanceof Readable))
        throw new HttpError(415, "unsupported_media_type", "send the file as application/octet-stream");
      const w = await withTenant(sql, scoped(user), (tx) => member(tx, user.sub, id));
      activeOnly(w);
      const fileId = randomUUID();
      const key = `mentoring-files/${user.tid}/${id}/${fileId}`;
      let bytes: number;
      try {
        ({ bytes } = await store.put(key, req.body, { maxBytes: MENTORING_FILE_MAX_BYTES }));
      } catch (err) {
        if (err instanceof TooLargeError) throw new HttpError(413, "file_too_large", "files may be at most 50 MB");
        throw err;
      }
      // Made by a model? What the uploader says, and what the file itself carries (ADR 0317).
      const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
      bytes = checked.bytes;
      const file = await withTenant(sql, scoped(user), async (tx) => {
        const [row] = await tx<FileRow[]>`
        insert into mentoring_files (id, tenant_id, workspace_id, uploaded_by, name, size_bytes, storage_key, ai_generated)
        values (${fileId}, ${user.tid}, ${id}, ${user.sub}, ${name}, ${bytes}, ${key}, ${checked.ai})
        returning id, name, size_bytes, uploaded_by, created_at, ai_generated
      `;
        return toFile(row!);
      });
      await push(user.tid, [w.mentorId, w.menteeId], { kind: "mentoring.files", workspaceId: id });
      return reply.status(201).send({ file });
    },
  );
}

/** Downloading a file of the workspace, and removing one. */
function registerFileRoutes(app: FastifyInstance, shared: MentoringChatContext): void {
  const { sql, store, authed, scoped, push } = shared;
  /** Download: signed-in members only (the page fetches it with the bearer token). */
  app.get("/v1/mentoring/workspaces/:id/files/:fileId", authed, async (req, reply) => {
    const { id, fileId } = z.object({ id: z.uuid(), fileId: z.uuid() }).parse(req.params);
    const user = req.user;
    const f = await withTenant(sql, scoped(user), async (tx) => {
      await member(tx, user.sub, id);
      const [row] = await tx<
        { name: string; storageKey: string }[]
      >`select name, storage_key from mentoring_files where id = ${fileId} and workspace_id = ${id}`;
      return row;
    });
    const stream = f && (await store.get(f.storageKey));
    if (!f || !stream) throw notFound("file");
    const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1]?.toLowerCase() ?? "";
    return reply
      .header("content-type", MENTORING_FILE_TYPES[ext] ?? "application/octet-stream")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(stream);
  });

  /** The one who shared a file, or the mentor, removes it (also from the chat message it came with). */
  app.delete("/v1/mentoring/workspaces/:id/files/:fileId", authed, async (req, reply) => {
    const { id, fileId } = z.object({ id: z.uuid(), fileId: z.uuid() }).parse(req.params);
    const user = req.user;
    const w = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      const [f] = await tx<{ name: string; uploadedBy: string | null }[]>`
        select name, uploaded_by from mentoring_files where id = ${fileId} and workspace_id = ${id}
      `;
      if (!f) throw notFound("file");
      if (f.uploadedBy !== user.sub && w.mentorId !== user.sub) throw forbidden();
      // To the trash (ADR 0326): the workspace is the two people's: whoever shared it and whoever deleted it restore it (30 days), never the administrators.
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "mentoring_file",
        itemId: fileId,
        title: f.name,
        ownerUserId: f.uploadedBy,
        deletedBy: user.sub,
        scope: "personal",
      });
      return w;
    });
    await push(user.tid, [w.mentorId, w.menteeId], { kind: "mentoring.files", workspaceId: id });
    return reply.status(204).send();
  });
}

/**
 * Chat (live when both are online, otherwise with an email per unread stretch) and files of a
 * mentoring workspace. Everything goes to the two members only.
 */
export async function mentoringChatRoutes(app: FastifyInstance, deps: MentoringChatDeps) {
  const shared = mentoringChatContext(app, deps);
  registerMessageRoutes(app, shared);
  registerMessageStateRoutes(app, shared);
  registerFileListRoutes(app, shared);
  registerFileRoutes(app, shared);
}
