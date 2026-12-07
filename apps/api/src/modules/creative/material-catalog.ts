/** The organisation's material catalog: its settings, its entries and taking things from the standard list. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ImportMaterials,
  MaterialCatalogSettings,
  MaterialEntryInput,
  can,
  inLanguage,
  textLocales,
  type KitItem,
  type MaterialCatalog,
  type MaterialCategory,
  type MaterialEntry,
  type StandardMaterialView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";

/**
 * The organisation's material catalog (ADR 0194): what its kits can hold. Administrators keep it
 * (or take things from the platform's standard list into it, ADR 0199) and decide whether trainers
 * may still type their own things; trainers read it when they fill a kit.
 */
const EntryId = z.object({ id: z.uuid() });
const ListQuery = z.object({ archived: z.enum(["0", "1"]).default("0") });
const LangQuery = z.object({ lang: z.enum(textLocales).default("en") });
const LIMIT = 1000;

const ENTRY = (tx: Tx) => tx`id, name, unit, unit_price_cents, note, category, link, picture, standard_id, archived`;
async function entries(tx: Tx, archived: boolean): Promise<MaterialEntry[]> {
  return tx<
    MaterialEntry[]
  >`select ${ENTRY(tx)} from material_catalog_entries where ${archived ? tx`true` : tx`not archived`} order by category, lower(name) limit ${LIMIT}`;
}
async function freeInput(tx: Tx): Promise<boolean> {
  const [s] = await tx<{ freeInput: boolean }[]>`select free_input from material_catalog_settings`;
  return s?.freeInput ?? true;
}
/** The standard list (ADR 0199) in one language, in its order; `taken` where the catalog has the thing or its name. */
async function standard(tx: Tx, lang: string): Promise<StandardMaterialView[]> {
  const rows = await tx<
    {
      id: string;
      category: MaterialCategory;
      names: Record<string, string>;
      units: Record<string, string>;
      unitPriceCents: number | null;
      link: string | null;
      picture: string | null;
    }[]
  >`
    select id, category, names, units, unit_price_cents, link, picture from material_standard_entries where not archived order by position, id`;
  const kept = await tx<
    { standardId: string | null; key: string }[]
  >`select standard_id, lower(btrim(name)) as key from material_catalog_entries`;
  const ids = new Set(kept.map((k) => k.standardId)),
    keys = new Set(kept.map((k) => k.key));
  return rows.map(({ names, units, ...r }) => {
    const name = inLanguage(names, lang);
    return { ...r, name, unit: inLanguage(units, lang), taken: ids.has(r.id) || keys.has(name.trim().toLowerCase()) };
  });
}
const taken = (e: unknown) =>
  (e as { code?: string }).code === "23505"
    ? new HttpError(409, "material_exists", "the catalog already has a thing of this name")
    : e;

/** With free input off, every line of a kit is a thing the catalog lists (while it lists any). */
export async function checkKitItems(tx: Tx, items: KitItem[]) {
  if (await freeInput(tx)) return;
  const names = [...new Set(items.map((i) => i.name.trim().toLowerCase()))];
  const known = await tx<
    { key: string }[]
  >`select lower(btrim(name)) as key from material_catalog_entries where not archived`;
  if (!known.length) return;
  const keys = new Set(known.map((k) => k.key));
  const missing = names.filter((n) => !keys.has(n));
  if (missing.length)
    throw new HttpError(
      400,
      "kit_item_not_in_catalog",
      `not in the organisation's material catalog: ${missing.slice(0, 5).join(", ")}`,
    );
}

/** Route options with the sign-in and the permission they check. */
type Guard = { preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>] };
/** What the catalog route parts share: built once per registration in materialCatalogRoutes. */
type CatalogRoutes = { app: FastifyInstance; sql: Sql; readers: Guard; admins: Guard };

/** Registers the material catalog routes; the parts below share the options built here. */
export async function materialCatalogRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const readers: Guard = { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] };
  const admins: Guard = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  const ctx: CatalogRoutes = { app, sql, readers, admins };
  registerCatalogRoutes(ctx);
  registerEntryRoutes(ctx);
  registerImportRoute(ctx);
}

/** The catalog with its settings, and the platform's standard list. */
function registerCatalogRoutes({ app, sql, readers, admins }: CatalogRoutes) {
  app.get("/v1/material-catalog", readers, async (req): Promise<MaterialCatalog> => {
    const q = ListQuery.parse(req.query);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => ({
      freeInput: await freeInput(tx),
      entries: await entries(tx, q.archived === "1" && can(req.user, "manageOrg")),
    }));
  });

  app.put("/v1/material-catalog/settings", admins, async (req) => {
    const body = parseBody(MaterialCatalogSettings, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (!body.freeInput) {
        const [n] = await tx<
          { n: number }[]
        >`select count(*)::int as n from material_catalog_entries where not archived`;
        if (!n!.n)
          throw new HttpError(409, "material_catalog_empty", "add things to the catalog before turning free input off");
      }
      await tx`insert into material_catalog_settings (tenant_id, free_input) values (${user.tid}, ${body.freeInput})
        on conflict (tenant_id) do update set free_input = excluded.free_input, updated_at = now()`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "material_catalog.settings",
        target: `tenant:${user.tid}`,
        details: { freeInput: body.freeInput },
      });
      return { freeInput: body.freeInput };
    });
  });

  /** The platform's standard list in one language, each thing marked when the catalog has it already. */
  app.get("/v1/material-catalog/standard", readers, async (req) => {
    const { lang } = LangQuery.parse(req.query);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => ({ entries: await standard(tx, lang) }));
  });
}

/** The catalog's entries: adding, changing and archiving them. */
function registerEntryRoutes({ app, sql, admins }: CatalogRoutes) {
  app.post("/v1/material-catalog/entries", admins, async (req, reply) => {
    const body = parseBody(MaterialEntryInput, req.body);
    const user = req.user;
    const entry = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from material_catalog_entries`;
      if (n!.n >= LIMIT) throw new HttpError(409, "material_limit", `at most ${LIMIT} things per catalog`);
      const [e] = await tx<
        MaterialEntry[]
      >`insert into material_catalog_entries (tenant_id, name, unit, unit_price_cents, note, category, link, picture, created_by)
        values (${user.tid}, ${body.name}, ${body.unit}, ${body.unitPriceCents}, ${body.note}, ${body.category}, ${body.link}, ${body.picture}, ${user.sub}) returning ${ENTRY(tx)}`.catch(
        (err) => {
          throw taken(err);
        },
      );
      return e!;
    });
    return reply.status(201).send({ entry });
  });

  app.put("/v1/material-catalog/entries/:id", admins, async (req) => {
    const { id } = EntryId.parse(req.params);
    const body = parseBody(MaterialEntryInput, req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [e] = await tx<
        MaterialEntry[]
      >`update material_catalog_entries set name = ${body.name}, unit = ${body.unit}, unit_price_cents = ${body.unitPriceCents},
        note = ${body.note}, category = ${body.category}, link = ${body.link}, picture = ${body.picture}, updated_at = now() where id = ${id} returning ${ENTRY(tx)}`.catch(
        (err) => {
          throw taken(err);
        },
      );
      if (!e) throw notFound("material");
      return { entry: e };
    });
  });

  app.patch("/v1/material-catalog/entries/:id", admins, async (req) => {
    const { id } = EntryId.parse(req.params);
    const { archived } = parseBody(z.object({ archived: z.boolean() }), req.body);
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [e] = await tx<
        MaterialEntry[]
      >`update material_catalog_entries set archived = ${archived}, updated_at = now() where id = ${id} returning ${ENTRY(tx)}`;
      if (!e) throw notFound("material");
      return { entry: e };
    });
  });
}

/** Taking things from the standard list into the catalog. */
function registerImportRoute({ app, sql, admins }: CatalogRoutes) {
  /**
   * Takes things from the standard list into the catalog in one language: the chosen ones, or all
   * of some categories, or all of it. Names the catalog already has stay as they are.
   */
  app.post("/v1/material-catalog/import", admins, async (req) => {
    const body = parseBody(ImportMaterials, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from material_catalog_entries`;
      const list = (await standard(tx, body.lang))
        .filter(
          (m) =>
            (!body.categories || body.categories.includes(m.category)) &&
            (!body.ids || body.ids.includes(m.id)) &&
            m.name,
        )
        .slice(0, Math.max(0, LIMIT - n!.n));
      let added = 0;
      for (const m of list) {
        const rows =
          await tx`insert into material_catalog_entries (tenant_id, name, unit, unit_price_cents, category, link, picture, standard_id, created_by)
          values (${user.tid}, ${m.name}, ${m.unit}, ${m.unitPriceCents}, ${m.category}, ${m.link}, ${m.picture}, ${m.id}, ${user.sub})
          on conflict (tenant_id, lower(btrim(name))) do nothing returning id`;
        added += rows.length;
      }
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "material_catalog.imported",
        target: `tenant:${user.tid}`,
        details: { lang: body.lang, added },
      });
      return { added };
    });
  });
}
