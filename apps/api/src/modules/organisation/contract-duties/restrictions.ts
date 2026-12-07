/**
 * Restrictions the platform's team imposes on an organisation: which are in force, the statement of reasons mailed
 * to its administrators (and kept with the others) and whether it may sell through the marketplace.
 */
import { textLocale, type RestrictionKind, type RestrictionView } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { renderMail } from "../../../mail/templates.js";
import { contractsLink, globalAdminsOf, type Deps } from "./common.js";
import { LABELS, RESTRICTIONS, day } from "./texts.js";

/** Restrictions not lifted, in force or announced. */
export async function restrictionsOf(tx: Tx): Promise<RestrictionView[]> {
  const rows = await tx<
    { id: string; kind: RestrictionKind; facts: string; rule: string; effectiveAt: Date; imposedAt: Date }[]
  >`
    select id, kind, facts, rule, effective_at, imposed_at from organisation_restrictions where lifted_at is null order by imposed_at desc`;
  return rows.map((r) => ({ ...r, effectiveAt: r.effectiveAt.toISOString(), imposedAt: r.imposedAt.toISOString() }));
}

/** A restriction of this kind in force now. */
export async function restricted(sql: Sql, tenantId: string, kind: RestrictionKind): Promise<boolean> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx`
    select 1 from organisation_restrictions where kind = ${kind} and lifted_at is null and effective_at <= now() limit 1`,
  );
  return row !== undefined;
}

/**
 * Mails the organisation's global administrators the statement of reasons for a restriction the
 * platform's team imposed in the console, or that it was lifted (platform job organisation_restriction_notice).
 */
export async function notifyRestriction(
  deps: Deps,
  id: string,
  event: "imposed" | "lifted",
): Promise<{ told: number }> {
  const { sql, mailer, config } = deps;
  const [r] = await sql<
    {
      tenantId: string;
      name: string;
      kind: RestrictionKind;
      facts: string;
      rule: string;
      effectiveAt: Date;
      liftedAt: Date | null;
      liftNote: string | null;
    }[]
  >`
    select r.tenant_id, t.name, r.kind, r.facts, r.rule, r.effective_at, r.lifted_at, r.lift_note
    from organisation_restrictions r join tenants t on t.id = r.tenant_id where r.id = ${id}`;
  if (!r) throw new HttpError(404, "not_found", "no such restriction");
  if (event === "lifted" && !r.liftedAt) throw new HttpError(409, "not_lifted", "the restriction is still in force");
  const admins = await globalAdminsOf(sql, r.tenantId);
  for (const a of admins) {
    const locale = a.locale ?? "en";
    const lang = textLocale(locale);
    const l = LABELS[lang];
    const details =
      event === "imposed"
        ? [
            `${l.facts}: ${r.facts}`,
            `${l.rule}: ${r.rule}`,
            ...(r.kind === "termination" ? [`${l.ends} ${day(r.effectiveAt, locale)}.`] : []),
          ]
        : r.liftNote
          ? [r.liftNote]
          : [];
    await mailer.send(
      renderMail(event === "imposed" ? "restriction_notice" : "restriction_lifted", locale, a.email, {
        tenantId: r.tenantId,
        name: a.name,
        organisation: r.name,
        topic: RESTRICTIONS[lang][r.kind],
        when: day(r.effectiveAt, locale),
        link: event === "imposed" ? `${config.webUrl}/help/tickets/new?category=complaint` : contractsLink(config),
        ...(details.length ? { details: details.join("\n") } : {}),
      }),
    );
  }
  await sql`update organisation_restrictions set ${event === "imposed" ? sql`notified_at` : sql`lift_notified_at`} = now() where id = ${id}`;
  if (event === "imposed") {
    // Kept with the other statements of reasons (ADR 0332); this mail above is its delivery (P2B Art. 4).
    const [kept] =
      await sql`select 1 from statements_of_reasons where item_kind = 'organisation_restriction' and item_id = ${id}`;
    if (!kept) {
      await sql`insert into statements_of_reasons (tenant_id, decided_by, action, item_kind, item_id, item_label, facts, ground, rule, until, sent_at, undeliverable)
        values (${r.tenantId}, 'platform', ${r.kind === "catalogue_hidden" ? "visibility_restricted" : "seller_restricted"}, 'organisation_restriction', ${id}, ${r.name.slice(0, 300)},
          ${r.facts.slice(0, 3000) || "—"}, 'terms', ${r.rule.slice(0, 500)}, ${r.kind === "termination" ? r.effectiveAt : null}, ${admins.length ? new Date() : null}, ${admins.length === 0})`;
    }
  }
  return { told: admins.length };
}

/** Why the organisation can't sell through the marketplace now, or null when it can (ADR 0260, 0267). */
export async function marketplaceBlock(
  sql: Sql,
  tenantId: string,
  termsAccepted: (sql: Sql, tenantId: string) => Promise<boolean>,
): Promise<"terms_required" | "marketplace_suspended" | null> {
  if (!(await termsAccepted(sql, tenantId))) return "terms_required";
  if (await restricted(sql, tenantId, "marketplace_suspended")) return "marketplace_suspended";
  return null;
}
