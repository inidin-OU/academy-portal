/**
 * The organisation's set as a whole: the view, the choice for its people, the names, the text about the figure, and
 * removing the set. Its own part of the organisation mascot's routes.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { OrganisationMascot } from "@academy/contracts";
import { audit } from "../../compliance/audit.js";
import { HttpError } from "../../errors.js";
import { Persona } from "../own-set.js";
import { settleOrigin, TextOrigin } from "../texts.js";
import { changeLive } from "./changes.js";
import { noSet, setOrganisationMascot } from "./common.js";
import type { OrgMascotContext } from "./context.js";
import { Language } from "./request.js";

const Names = z
  .object({ name: z.string().trim().min(1).max(60), spokenName: z.string().trim().min(1).max(60) })
  .partial()
  .strict()
  .refine((n) => Object.values(n).every((v) => !/[<>\u0000-\u001f\u007f]/.test(v!)), "plain text, one line");
const Choice = z.object({ mascot: z.enum(["operator", "own", "neutral"]) }).strict();

/** The view, the choice, the names and the text about the figure, in the registrar's order. */
export function registerSet(app: FastifyInstance, ctx: OrgMascotContext): void {
  const { sql, readers, editors, notSingle, asOrganisation, edit } = ctx;

  app.get("/v1/admin/organisation/mascot", readers, async (req) => {
    await notSingle();
    return asOrganisation(req, async () => {});
  });

  /** The choice for its people: the operator's, its own, or the neutral figure. */
  app.put("/v1/admin/organisation/mascot/choice", readers, async (req) => {
    const { mascot } = Choice.parse(req.body);
    return asOrganisation(req, (tx) => setOrganisationMascot(tx, sql, req.user, mascot));
  });

  /** Name and spoken name; the first save starts the set, before any picture. */
  app.put("/v1/admin/organisation/mascot", editors, async (req) => {
    await notSingle();
    const body = Names.parse(req.body);
    return edit(req, true, async (tx) => {
      const tenantId = req.user.tid;
      const [r] = await tx<
        { name: string; spokenName: string }[]
      >`select name, spoken_name from tenant_mascot where tenant_id = ${tenantId} for update`;
      if (!r) {
        if (!body.name || !body.spokenName) throw noSet();
        await tx`insert into tenant_mascot (tenant_id, name, spoken_name, updated_by) values (${tenantId}, ${body.name}, ${body.spokenName}, ${req.user.sub})`;
        await audit(tx, {
          tenantId,
          actorId: req.user.sub,
          action: "organisation.mascot_names_saved",
          details: { changed: ["name", "spokenName"], name: body.name, spokenName: body.spokenName },
        });
        return;
      }
      const changed = (Object.keys(body) as (keyof typeof body)[]).filter((k) => body[k] !== r[k]);
      if (!changed.length) return;
      const name = body.name ?? r.name,
        spokenName = body.spokenName ?? r.spokenName;
      await tx`update tenant_mascot set name = ${name}, spoken_name = ${spokenName}, updated_by = ${req.user.sub}, updated_at = now() where tenant_id = ${tenantId}`;
      await audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: "organisation.mascot_names_saved",
        details: { changed, name, spokenName },
      });
    });
  });

  /** What the figure is, per language (plain text): what the learning assistant says about itself to the organisation's people. */
  app.put("/v1/admin/organisation/mascot/persona", { ...editors, bodyLimit: 256 * 1024 }, async (req) => {
    await notSingle();
    const parsed = z
      .object({ about: z.record(Language, z.string()), origin: TextOrigin.optional() })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, "mascot_persona_invalid", "send about: a text per language, and where each came from");
    const kept = Persona.safeParse({
      about: Object.fromEntries(Object.entries(parsed.data.about).filter(([, s]) => s.trim())),
    });
    if (!kept.success) {
      const issue = kept.error.issues[0]!;
      throw new HttpError(
        400,
        "mascot_persona_invalid",
        `${issue.path.slice(1).join(".") || "about"}: ${issue.message}`,
      );
    }
    const about = kept.data.about;
    const origin = settleOrigin(parsed.data.origin, parsed.data.about, about);
    return edit(req, true, async (tx) => {
      const version = await changeLive(tx, req, (m) => {
        const { persona: _old, ...rest } = m;
        return {
          manifest: Object.keys(about).length ? { ...rest, persona: { about, ...(origin ? { origin } : {}) } } : rest,
          fresh: [],
        };
      });
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.mascot_persona_saved",
        details: { version, languages: Object.keys(about).sort() },
      });
    });
  });
}

/** The whole set goes; an organisation that showed it shows the operator's again. */
export function registerSetRemoval(app: FastifyInstance, { editors, notSingle, edit }: OrgMascotContext): void {
  app.delete("/v1/admin/organisation/mascot", editors, async (req) => {
    await notSingle();
    return edit(req, false, async (tx) => {
      const tenantId = req.user.tid;
      const [gone] = await tx<
        { version: string | null }[]
      >`delete from tenant_mascot where tenant_id = ${tenantId} returning version`;
      if (!gone) return;
      const [t] = await tx<
        { mascot: OrganisationMascot }[]
      >`select mascot from tenants where id = ${tenantId} for update`;
      if (t?.mascot === "own") {
        await tx`update tenants set mascot = 'operator' where id = ${tenantId}`;
        await audit(tx, {
          tenantId,
          actorId: req.user.sub,
          action: "organisation.mascot_changed",
          details: { from: "own", to: "operator" },
        });
      }
      await audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: "organisation.mascot_removed",
        details: { version: gone.version },
      });
    });
  });
}
