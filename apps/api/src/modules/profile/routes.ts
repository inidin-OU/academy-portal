import { randomBytes } from "node:crypto";
import { scanUpload } from "../../security/upload-scan.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { UpdatePublicProfileRequest } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { contentTypeOf, imageTypeOf, readAll, type ImageExt } from "../../storage/images.js";
import { canList, publicProfileOf } from "./repo.js";
import { requireOwnSession, setConsent } from "../../compliance/consents.js";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** `avatars/<tenant>/<user>/<random>.<ext>`: the random part makes a photo's address unguessable. */
const AVATAR_PATH = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{16,})\.(jpg|png|webp)$/;

const newKey = (tenantId: string, userId: string, ext: string) =>
  `avatars/${tenantId}/${userId}/${randomBytes(12).toString("base64url")}.${ext}`;

/**
 * Profile photos and public trainer profiles. A photo's address is only handed to members of the
 * organisation unless its owner makes it public; making it private again moves it to a new address,
 * so links that were public stop working.
 */
export async function profileRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const authed = { preHandler: [app.authenticate] };
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }

  const settings = (tenantId: string, userId: string) =>
    withTenant(sql, { tenantId }, (tx) => publicProfileOf(tx, userId));

  /** Points the person at a new photo file (or none) and returns the old file's key. */
  async function setAvatar(tenantId: string, userId: string, key: string | null): Promise<string | null> {
    return withTenant(sql, { tenantId }, async (tx) => {
      const [old] = await tx<
        { avatarKey: string | null }[]
      >`select avatar_key from users where id = ${userId} for update`;
      await tx`update users set avatar_key = ${key} where id = ${userId}`;
      return old?.avatarKey ?? null;
    });
  }

  app.put("/v1/me/avatar", { ...authed, bodyLimit: MAX_AVATAR_BYTES + 1024 }, async (req) => {
    const { tid: tenantId, sub: userId } = req.user;
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_AVATAR_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the photo is larger than 2 MB");
      throw err;
    }
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    await scanUpload(bytes, "profile photo");
    const key = newKey(tenantId, userId, kind.ext);
    await store.put(key, bytes);
    const old = await setAvatar(tenantId, userId, key);
    if (old) await store.deletePrefix(old);
    return { publicProfile: await settings(tenantId, userId) };
  });

  app.delete("/v1/me/avatar", authed, async (req) => {
    const { tid: tenantId, sub: userId } = req.user;
    const old = await setAvatar(tenantId, userId, null);
    if (old) await store.deletePrefix(old);
    return { publicProfile: await settings(tenantId, userId) };
  });

  app.get("/v1/me/public-profile", authed, async (req) => ({
    publicProfile: await settings(req.user.tid, req.user.sub),
  }));

  app.patch("/v1/me/public-profile", authed, async (req) => {
    const body = parseBody(UpdatePublicProfileRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    if (body.listed && !canList(req.user))
      throw new HttpError(403, "forbidden", "only trainers can be listed publicly");
    // A public photo and the trainer listing are consents (ADR 0293): given only by the person in
    // their own session, to the text they were shown; withdrawn as easily, also by an assistant.
    if (body.avatarPublic || body.listed) requireOwnSession(req.user);
    const current = await settings(tenantId, userId);
    const membership = { tenantId, userId, roles: req.user.roles };
    if (body.avatarPublic !== undefined && body.avatarPublic !== current.avatarPublic) {
      await setConsent({ sql, store }, membership, "photo_public", body.avatarPublic, {
        version: body.avatarPublicVersion,
        locale: body.locale,
        via: "account",
      });
    }
    if (body.listed !== undefined && body.listed !== current.listed) {
      await setConsent({ sql, store }, membership, "trainer_listing", body.listed, {
        version: body.listedVersion,
        locale: body.locale,
        via: "account",
      });
    }
    if (body.headline !== undefined || body.bio !== undefined) {
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`
        insert into trainer_profiles (user_id, tenant_id, headline, bio)
        values (${userId}, ${tenantId}, ${body.headline ?? ""}, ${body.bio ?? ""})
        on conflict (user_id) do update set
          headline = case when ${body.headline !== undefined} then excluded.headline else trainer_profiles.headline end,
          bio = case when ${body.bio !== undefined} then excluded.bio else trainer_profiles.bio end,
          updated_at = now()
      `,
      );
    }
    return { publicProfile: await settings(tenantId, userId) };
  });

  /** Serves profile photos, signed in only (ADR 0337). The address changes whenever the photo (or its visibility) does. */
  app.get("/v1/avatars/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const m = AVATAR_PATH.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`avatars/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", contentTypeOf(m[4] as ImageExt))
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(stream);
  });
}
