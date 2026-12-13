/**
 * Slide designs: the one a person's decks get, and the routes to choose, make, change and delete designs and to
 * store and serve their logos.
 */
import { randomBytes } from "node:crypto";
import { scanUpload } from "../../security/upload-scan.js";
import { trashInOrganisation } from "../../trash/trash.js";
import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  academyDesign,
  academyDesignIds,
  DEFAULT_SLIDE_DESIGN,
  isAcademyDesign,
  SaveSlideDesignRequest,
  SetSlideDesignRequest,
  SlideDesign,
  type CanvasDeck,
  type SlideDesignChoices,
} from "@academy/contracts";
import { can, requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { contentTypeOf, imageTypeOf, readAll, type ImageExt } from "../../storage/images.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";

const IdParams = z.object({ id: z.uuid() });
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_PATH = /^([0-9a-f-]{36})\/([A-Za-z0-9_-]{16,})\.(jpg|png|webp)$/;
const MAX_DESIGNS = 50;

/**
 * AI marks stay on their slides: a saved deck that drops the mark of a slide the AI made or
 * changed gets it back (the editor never removes one; this keeps other clients honest too).
 */
export function keepAiMarks(before: CanvasDeck | null, next: CanvasDeck): CanvasDeck {
  const marks = new Map(
    before?.items.flatMap((i) => (i.type === "frame" && i.ai ? [[i.id, i.ai] as const] : [])) ?? [],
  );
  // Pictures, sounds and films a model made (ADR 0317): the mark belongs to the file, wherever in the deck it is used.
  const files = new Set(
    before?.items.flatMap((i) =>
      i.type === "image" && i.ai ? [i.image] : i.type === "media" && i.ai && i.file ? [i.file] : [],
    ) ?? [],
  );
  if (!marks.size && !files.size) return next;
  return {
    ...next,
    items: next.items.map((i) =>
      i.type === "frame" && marks.has(i.id)
        ? { ...i, ai: marks.get(i.id) === "made" || i.ai === "made" ? "made" : "edited" }
        : i.type === "image" && files.has(i.image)
          ? { ...i, ai: true }
          : i.type === "media" && i.file && files.has(i.file)
            ? { ...i, ai: true }
            : i,
    ),
  };
}

/** The organisation's own designs, by name; their id is the row's. */
export async function ownDesigns(tx: Tx): Promise<SlideDesign[]> {
  const rows = await tx<
    { id: string; name: string; design: unknown }[]
  >`select id, name, design from slide_designs order by lower(name), created_at`;
  return rows.flatMap((r) => {
    const d = SlideDesign.safeParse({ ...(r.design as object), id: r.id, name: r.name });
    return d.success ? [d.data] : [];
  });
}

/** The person's and the organisation's chosen designs (null where none, or one no longer offered). */
async function defaults(tx: Tx, userId: string, own: SlideDesign[]) {
  const [row] = await tx<{ mine: string | null; organisation: string | null }[]>`
    select u.slide_design as mine, t.slide_design as organisation from users u join tenants t on t.id = u.tenant_id where u.id = ${userId}
  `;
  const valid = (d: string | null | undefined) => (d && (isAcademyDesign(d) || own.some((o) => o.id === d)) ? d : null);
  return { mine: valid(row?.mine), organisation: valid(row?.organisation) };
}

/** The design new presentations of this person get: theirs, else the organisation's, else the Academy's default. */
export async function designFor(tx: Tx, userId: string): Promise<SlideDesign> {
  const own = await ownDesigns(tx);
  const { mine, organisation } = await defaults(tx, userId, own);
  const id = mine ?? organisation ?? DEFAULT_SLIDE_DESIGN;
  return isAcademyDesign(id)
    ? academyDesign(id)
    : (own.find((d) => d.id === id) ?? academyDesign(DEFAULT_SLIDE_DESIGN));
}

/**
 * The designs to choose from (the Academy's and the organisation's own) and the defaults: a
 * person's own and the organisation's. Administrators make, change and delete the organisation's
 * designs and store their logos; logos are served to anyone, like organisation logos.
 */
export async function slideDesignRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const ctx = designContext(app, sql, store);
  app.addContentTypeParser(
    /^image\//,
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
  registerDesignChoices(app, ctx);
  registerOwnDesigns(app, ctx);
  registerDesignLogos(app, ctx);
}

/**
 * What the parts of the design routes share: the guards, the choices builder, the design check and what is stored
 * of a design. Built once per registration, before any route.
 */
function designContext(app: FastifyInstance, sql: Sql, store: ObjectStore) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  const choices = (tenantId: string, userId: string, canManage: boolean): Promise<SlideDesignChoices> =>
    withTenant(sql, { tenantId }, async (tx) => {
      const own = await ownDesigns(tx);
      const { mine, organisation } = await defaults(tx, userId, own);
      return {
        designs: [...academyDesignIds.map(academyDesign), ...own],
        current: mine ?? organisation ?? DEFAULT_SLIDE_DESIGN,
        mine,
        organisation,
        canManage,
      };
    });
  const check = async (tx: Tx, design: string | null) => {
    if (design === null || isAcademyDesign(design)) return;
    if (!z.uuid().safeParse(design).success || !(await tx`select 1 from slide_designs where id = ${design}`).length) {
      throw new HttpError(400, "invalid", "unknown slide design");
    }
  };
  /** What is stored of a design: everything but its id and name (they are columns); its logo only the Academy's or the organisation's own. */
  const stored = (tenantId: string, design: SaveSlideDesignRequest["design"]) => {
    if (design.logo && design.logo !== "academy" && !design.logo.startsWith(`/v1/slide-design-logos/${tenantId}/`)) {
      throw new HttpError(400, "invalid", "the logo must be one stored for this organisation");
    }
    // The page's picture (ADR 0590) is stored as logos are: only one of this organisation's.
    const picture = design.page?.backdrop?.kind === "picture" ? design.page.backdrop.url : null;
    if (picture && !picture.startsWith(`/v1/slide-design-logos/${tenantId}/`))
      throw new HttpError(400, "invalid", "the page picture must be one stored for this organisation");
    const { id: _id, name: _name, ...rest } = SlideDesign.parse(design);
    return rest;
  };
  return { sql, store, authoring, admins, choices, check, stored };
}

/** The context every part of the design routes is given. */
type DesignContext = ReturnType<typeof designContext>;

/** The choices, and the person's and the organisation's default. */
function registerDesignChoices(app: FastifyInstance, ctx: DesignContext) {
  const { sql, authoring, admins, choices, check } = ctx;
  app.get("/v1/slide-designs", authoring, async (req) =>
    choices(req.user.tid, req.user.sub, can(req.user, "manageOrg")),
  );

  app.put("/v1/slide-designs/mine", authoring, async (req) => {
    const { design } = parseBody(SetSlideDesignRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await check(tx, design);
      await tx`update users set slide_design = ${design} where id = ${req.user.sub}`;
    });
    return choices(req.user.tid, req.user.sub, can(req.user, "manageOrg"));
  });

  app.put("/v1/slide-designs/organisation", admins, async (req) => {
    const { design } = parseBody(SetSlideDesignRequest, req.body);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await check(tx, design);
      await tx`update tenants set slide_design = ${design} where id = ${req.user.tid}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "slide_design.default_set",
        details: { design },
      });
    });
    return choices(req.user.tid, req.user.sub, true);
  });
}

/** The organisation's own designs: made, changed and deleted by administrators. */
function registerOwnDesigns(app: FastifyInstance, ctx: DesignContext) {
  const { sql, admins, choices, stored } = ctx;
  app.post("/v1/slide-designs", admins, async (req, reply) => {
    const { design } = parseBody(SaveSlideDesignRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const data = stored(tenantId, design);
    const id = await withTenant(sql, { tenantId }, async (tx) => {
      const [stock] = await tx<{ count: number }[]>`select count(*)::int as count from slide_designs`;
      if ((stock?.count ?? 0) >= MAX_DESIGNS)
        throw new HttpError(409, "too_many", `an organisation keeps at most ${MAX_DESIGNS} designs`);
      const [row] = await tx<{ id: string }[]>`
        insert into slide_designs (tenant_id, name, design, created_by) values (${tenantId}, ${design.name}, ${tx.json(data as never)}, ${userId}) returning id
      `;
      await audit(tx, {
        tenantId,
        actorId: userId,
        action: "slide_design.created",
        target: row!.id,
        details: { name: design.name },
      });
      return row!.id;
    });
    return reply.status(201).send({ id, choices: await choices(tenantId, userId, true) });
  });

  app.put("/v1/slide-designs/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { design } = parseBody(SaveSlideDesignRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const data = stored(tenantId, design);
    await withTenant(sql, { tenantId }, async (tx) => {
      const changed =
        await tx`update slide_designs set name = ${design.name}, design = ${tx.json(data as never)}, updated_at = now() where id = ${id} returning id`;
      if (!changed.length) throw notFound("slide design");
      await audit(tx, {
        tenantId,
        actorId: userId,
        action: "slide_design.changed",
        target: id,
        details: { name: design.name },
      });
    });
    return choices(tenantId, userId, true);
  });

  /** Deleting a design leaves the decks that have it as they are (they keep a copy) and its logo with them. */
  app.delete("/v1/slide-designs/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: userId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      const [gone] = await tx<
        { name: string; createdBy: string | null }[]
      >`select name, created_by from slide_designs where id = ${id}`;
      if (!gone) throw notFound("slide design");
      // To the trash (ADR 0325); the defaults that named it fall back now, a restore doesn't set them again.
      await trashInOrganisation(tx, {
        tenantId,
        kind: "slide_design",
        itemId: id,
        title: gone.name,
        ownerUserId: gone.createdBy,
        deletedBy: userId,
        scope: "organisation",
      });
      await tx`update tenants set slide_design = null where id = ${tenantId} and slide_design = ${id}`;
      // Courses keep their copy; the organisation's default for courses falls back too (ADR 0590).
      await tx`update tenants set course_design = null, course_design_locked = false where id = ${tenantId} and course_design = ${id}`;
      await tx`update users set slide_design = null where slide_design = ${id}`;
      await audit(tx, {
        tenantId,
        actorId: userId,
        action: "slide_design.deleted",
        target: id,
        details: { name: gone.name },
      });
    });
    return choices(tenantId, userId, true);
  });
}

/** The logos of designs: stored by administrators, served to anyone signed in. */
function registerDesignLogos(app: FastifyInstance, ctx: DesignContext) {
  const { store, admins } = ctx;
  /** Stores a logo for the organisation's designs; returns the address to put in a design. */
  app.post("/v1/slide-designs/logos", { ...admins, bodyLimit: MAX_LOGO_BYTES + 1024 }, async (req, reply) => {
    const tenantId = req.user.tid;
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_LOGO_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the logo is larger than 2 MB");
      throw err;
    }
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    await scanUpload(bytes, "slide design logo");
    const file = `${tenantId}/${randomBytes(12).toString("base64url")}.${kind.ext}`;
    await store.put(`slide-design-logos/${file}`, bytes);
    return reply.status(201).send({ logo: `/v1/slide-design-logos/${file}` });
  });

  /** Serves the logos of designs, signed in only (ADR 0337); a new logo gets a new address. */
  app.get("/v1/slide-design-logos/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const m = LOGO_PATH.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`slide-design-logos/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", contentTypeOf(m[3] as ImageExt))
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(stream);
  });
}
