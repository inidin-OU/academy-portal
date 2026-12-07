import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { audit } from "../compliance/audit.js";
import { platformAudit } from "../auth/platform.js";
import { COMPANY_TIME_ZONE } from "../time/zones.js";

/**
 * Changes of the marketplace's terms take effect 15 days after the organisations were told (ADR
 * 0331; P2B Art. 3(2), Terms for Organisations Annex C and § 14). The admin console writes a change
 * into marketplace_term_changes instead of changing the settings; this sweep, every few minutes,
 * mails the global administrators of every organisation it affects, sets the day it takes effect
 * (15 days after the mail) and applies it on that day. A change the console withdraws after the mail
 * is mailed as withdrawn. Orders keep the terms they were sold on (orders.commission_bps etc.).
 */

export const TERMS_NOTICE_DAYS = 15;
const DAY = 86_400_000;

/** The terms a change may touch, by the console's names, with their columns in platform_marketplace. */
export const TERM_COLUMNS = {
  saleModel: "sale_model",
  commissionBps: "commission_bps",
  commissionFixedCents: "commission_fixed_cents",
  providerFeesBy: "stripe_fees_by",
  holdDays: "hold_days",
  payoutInterval: "payout_interval",
  refundCommission: "refund_commission",
  disputeCostsBy: "dispute_costs_by",
} as const;
export type TermKey = keyof typeof TERM_COLUMNS;
/** What an organisation's exception may set (organisation_payments has the same column names). */
export const EXCEPTION_TERMS: readonly TermKey[] = ["saleModel", "commissionBps", "commissionFixedCents"];
type Terms = Partial<Record<TermKey, string | number | null>>;

interface Change {
  id: string;
  tenantId: string | null;
  terms: Terms;
  previous: Terms;
  effectiveAt: Date | null;
}
type Deps = { sql: Sql; mailer: Mailer; config: Config };
type Log = { warn(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void };

const LABELS: Record<
  TextLocale,
  Record<TermKey, string> & { default: string; days: (n: number) => string; values: Record<string, string> }
> = {
  en: {
    saleModel: "Sale model",
    commissionBps: "Commission (share of the net price)",
    commissionFixedCents: "Commission (fixed amount per sale)",
    providerFeesBy: "Payment service fees borne by",
    holdDays: "Holding period",
    payoutInterval: "Payouts",
    refundCommission: "Commission on refunds",
    disputeCostsBy: "Costs of disputes borne by",
    default: "the platform's default",
    days: (n) => `${n} ${n === 1 ? "day" : "days"}`,
    values: {
      agency: "agency (you sell, the platform arranges the sale)",
      resale: "resale (the platform sells and buys from you)",
      platform: "the platform",
      organisation: "your organisation",
      weekly: "weekly",
      monthly: "monthly",
      proportional: "refunded in proportion",
      keep: "kept by the platform",
    },
  },
  de: {
    saleModel: "Verkaufsmodell",
    commissionBps: "Provision (Anteil am Nettopreis)",
    commissionFixedCents: "Provision (fester Betrag je Verkauf)",
    providerFeesBy: "Gebühren des Zahlungsdienstes trägt",
    holdDays: "Haltefrist",
    payoutInterval: "Auszahlungen",
    refundCommission: "Provision bei Erstattungen",
    disputeCostsBy: "Kosten von Rückbuchungen trägt",
    default: "die Voreinstellung der Plattform",
    days: (n) => `${n} ${n === 1 ? "Tag" : "Tage"}`,
    values: {
      agency: "Vermittlung (Sie verkaufen, die Plattform vermittelt)",
      resale: "Weiterverkauf (die Plattform verkauft und kauft bei Ihnen ein)",
      platform: "die Plattform",
      organisation: "Ihre Organisation",
      weekly: "wöchentlich",
      monthly: "monatlich",
      proportional: "anteilig erstattet",
      keep: "bleibt bei der Plattform",
    },
  },
  fr: {
    saleModel: "Modèle de vente",
    commissionBps: "Commission (part du prix net)",
    commissionFixedCents: "Commission (montant fixe par vente)",
    providerFeesBy: "Frais du service de paiement à la charge de",
    holdDays: "Délai de rétention",
    payoutInterval: "Versements",
    refundCommission: "Commission en cas de remboursement",
    disputeCostsBy: "Frais des litiges à la charge de",
    default: "le réglage par défaut de la plateforme",
    days: (n) => `${n} ${n === 1 ? "jour" : "jours"}`,
    values: {
      agency: "intermédiation (vous vendez, la plateforme organise la vente)",
      resale: "revente (la plateforme vend et vous achète)",
      platform: "la plateforme",
      organisation: "votre organisation",
      weekly: "hebdomadaires",
      monthly: "mensuels",
      proportional: "remboursée au prorata",
      keep: "conservée par la plateforme",
    },
  },
  es: {
    saleModel: "Modelo de venta",
    commissionBps: "Comisión (parte del precio neto)",
    commissionFixedCents: "Comisión (importe fijo por venta)",
    providerFeesBy: "Comisiones del servicio de pago a cargo de",
    holdDays: "Plazo de retención",
    payoutInterval: "Pagos",
    refundCommission: "Comisión en los reembolsos",
    disputeCostsBy: "Costes de las disputas a cargo de",
    default: "el ajuste predeterminado de la plataforma",
    days: (n) => `${n} ${n === 1 ? "día" : "días"}`,
    values: {
      agency: "intermediación (usted vende, la plataforma gestiona la venta)",
      resale: "reventa (la plataforma vende y le compra a usted)",
      platform: "la plataforma",
      organisation: "su organización",
      weekly: "semanales",
      monthly: "mensuales",
      proportional: "reembolsada proporcionalmente",
      keep: "la conserva la plataforma",
    },
  },
  it: {
    saleModel: "Modello di vendita",
    commissionBps: "Commissione (quota del prezzo netto)",
    commissionFixedCents: "Commissione (importo fisso per vendita)",
    providerFeesBy: "Commissioni del servizio di pagamento a carico di",
    holdDays: "Periodo di trattenuta",
    payoutInterval: "Pagamenti",
    refundCommission: "Commissione sui rimborsi",
    disputeCostsBy: "Costi delle contestazioni a carico di",
    default: "l'impostazione predefinita della piattaforma",
    days: (n) => `${n} ${n === 1 ? "giorno" : "giorni"}`,
    values: {
      agency: "intermediazione (Lei vende, la piattaforma organizza la vendita)",
      resale: "rivendita (la piattaforma vende e acquista da Lei)",
      platform: "la piattaforma",
      organisation: "la Sua organizzazione",
      weekly: "settimanali",
      monthly: "mensili",
      proportional: "rimborsata in proporzione",
      keep: "trattenuta dalla piattaforma",
    },
  },
  et: {
    saleModel: "Müügimudel",
    commissionBps: "Vahendustasu (osa netohinnast)",
    commissionFixedCents: "Vahendustasu (kindel summa müügi kohta)",
    providerFeesBy: "Makseteenuse tasud kannab",
    holdDays: "Kinnipidamise aeg",
    payoutInterval: "Väljamaksed",
    refundCommission: "Vahendustasu tagasimaksete korral",
    disputeCostsBy: "Vaidluste kulud kannab",
    default: "platvormi vaikeseadistus",
    days: (n) => `${n} ${n === 1 ? "päev" : "päeva"}`,
    values: {
      agency: "vahendus (teie müüte, platvorm korraldab müügi)",
      resale: "edasimüük (platvorm müüb ja ostab teilt)",
      platform: "platvorm",
      organisation: "teie organisatsioon",
      weekly: "iganädalased",
      monthly: "igakuised",
      proportional: "tagastatakse proportsionaalselt",
      keep: "jääb platvormile",
    },
  },
};

// zone: company – the platform announces its new terms: the day they take effect is the company's
const day = (d: Date, locale: Locale) =>
  d.toLocaleDateString(locale, { dateStyle: "long", timeZone: COMPANY_TIME_ZONE });

/** One term's value as the mail names it, in the reader's language. */
export function termValue(key: TermKey, value: string | number | null | undefined, locale: Locale): string {
  const l = LABELS[textLocale(locale)];
  if (value === null || value === undefined) return "–";
  if (key === "commissionBps")
    return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(Number(value) / 10000);
  if (key === "commissionFixedCents")
    return new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(Number(value) / 100);
  if (key === "holdDays") return l.days(Number(value));
  return l.values[String(value)] ?? String(value);
}

/** The change's lines: "<term>: <before> → <after>"; an exception's null is the platform's default again. */
export function changeLines(c: Pick<Change, "terms" | "previous">, defaults: Terms, locale: Locale): string[] {
  const l = LABELS[textLocale(locale)];
  const named = (k: TermKey, v: string | number | null | undefined) =>
    v === null || v === undefined ? `${l.default} (${termValue(k, defaults[k], locale)})` : termValue(k, v, locale);
  return (Object.keys(c.terms) as TermKey[])
    .filter((k) => k in TERM_COLUMNS)
    .map((k) => `${l[k]}: ${named(k, c.previous[k])} → ${named(k, c.terms[k])}`);
}

/** The platform's current defaults, by the console's names. */
async function defaultsOf(sql: Sql): Promise<Terms> {
  const [m] = await sql<Record<string, string | number | null>[]>`
    select sale_model, commission_bps, commission_fixed_cents, stripe_fees_by, hold_days, payout_interval, refund_commission, dispute_costs_by from platform_marketplace`;
  if (!m) return {};
  return {
    saleModel: m.saleModel ?? null,
    commissionBps: m.commissionBps ?? null,
    commissionFixedCents: m.commissionFixedCents ?? null,
    providerFeesBy: m.stripeFeesBy ?? null,
    holdDays: m.holdDays ?? null,
    payoutInterval: m.payoutInterval ?? null,
    refundCommission: m.refundCommission ?? null,
    disputeCostsBy: m.disputeCostsBy ?? null,
  };
}

/**
 * The organisations a change affects: its own one for an exception; for the platform's defaults every
 * organisation that may sell through the marketplace, unless its exception sets all that changes.
 */
export async function affectedOrganisations(
  sql: Sql,
  c: Pick<Change, "tenantId" | "terms">,
): Promise<{ id: string; name: string }[]> {
  if (c.tenantId) return sql<{ id: string; name: string }[]>`select id, name from tenants where id = ${c.tenantId}`;
  const rows = await sql<
    {
      id: string;
      name: string;
      saleModel: string | null;
      commissionBps: number | null;
      commissionFixedCents: number | null;
    }[]
  >`
    select t.id, t.name, p.sale_model, p.commission_bps, p.commission_fixed_cents
    from tenants t left join organisation_payments p on p.tenant_id = t.id cross join platform_marketplace m
    where coalesce(p.allow_marketplace, m.allow_marketplace) order by t.name`;
  const keys = Object.keys(c.terms) as TermKey[];
  return rows
    .filter((r) =>
      keys.some((k) => !EXCEPTION_TERMS.includes(k) || (r as unknown as Record<string, unknown>)[k] === null),
    )
    .map(({ id, name }) => ({ id, name }));
}

const globalAdminsOf = (sql: Sql, tenantId: string) => sql<{ email: string; name: string; locale: Locale | null }[]>`
  select email, name, locale from users where tenant_id = ${tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null
    and email not like '%.invalid'`;

/** Mails each affected organisation's global administrators; how many organisations, and whether any mail went out. */
async function mailOrganisations(
  deps: Deps,
  c: Change,
  kind: "marketplace_terms_changed" | "marketplace_terms_withdrawn",
  effective: Date,
  log: Log,
) {
  const { sql, mailer, config } = deps;
  const defaults = await defaultsOf(sql);
  const organisations = await affectedOrganisations(sql, c);
  let sent = 0,
    failed = 0;
  for (const o of organisations) {
    for (const a of await globalAdminsOf(sql, o.id)) {
      const locale = a.locale ?? "en";
      try {
        await mailer.send(
          renderMail(kind, locale, a.email, {
            tenantId: o.id,
            name: a.name,
            organisation: o.name,
            link: `${config.webUrl}/admin/sales#payments`,
            when: day(effective, locale),
            ...(kind === "marketplace_terms_changed" ? { details: changeLines(c, defaults, locale).join("\n") } : {}),
          }),
        );
        sent++;
      } catch (err) {
        failed++;
        log.warn({ err, change: c.id, tenantId: o.id }, "marketplace terms mail not sent");
      }
    }
  }
  return { organisations, sent, failed };
}

/**
 * One run: tells the organisations of new changes, applies those whose day has come, tells of the
 * withdrawn ones. A change whose every mail failed (the mail server down) waits for the next run;
 * single failures are logged and don't hold it up.
 */
export async function sweepTermChanges(
  deps: Deps,
  log: Log,
  now = new Date(),
): Promise<{ notified: number; applied: number; withdrawn: number }> {
  const { sql } = deps;
  let notified = 0,
    applied = 0,
    withdrawn = 0;

  const fresh = await sql<Change[]>`
    select id, tenant_id, terms, previous, effective_at from marketplace_term_changes
    where notified_at is null and cancelled_at is null order by requested_at limit 20`;
  for (const c of fresh) {
    const effective = new Date(now.getTime() + TERMS_NOTICE_DAYS * DAY);
    const { organisations, sent, failed } = await mailOrganisations(
      deps,
      c,
      "marketplace_terms_changed",
      effective,
      log,
    );
    if (sent === 0 && failed > 0) continue;
    const [done] =
      await sql`update marketplace_term_changes set notified_at = ${now}, effective_at = ${effective}, notified = ${organisations.length}
      where id = ${c.id} and notified_at is null and cancelled_at is null returning id`;
    if (!done) continue;
    notified++;
    for (const o of organisations) {
      await withTenant(sql, { tenantId: o.id }, (tx) =>
        audit(tx, {
          tenantId: o.id,
          actorId: null,
          action: "marketplace.terms_change_announced",
          target: `marketplace_term_change:${c.id}`,
          details: { terms: c.terms, effectiveAt: effective.toISOString() },
        }),
      );
    }
  }

  const due = await sql<Change[]>`
    select id, tenant_id, terms, previous, effective_at from marketplace_term_changes
    where applied_at is null and cancelled_at is null and effective_at <= ${now} order by effective_at limit 50`;
  for (const c of due) {
    const keys = (Object.keys(c.terms) as TermKey[]).filter((k) =>
      c.tenantId ? EXCEPTION_TERMS.includes(k) : k in TERM_COLUMNS,
    );
    const done = await sql.begin(async (tx) => {
      const [open] =
        await tx`select 1 from marketplace_term_changes where id = ${c.id} and applied_at is null and cancelled_at is null for update`;
      if (!open) return false;
      if (c.tenantId) {
        await tx`insert into organisation_payments (tenant_id) values (${c.tenantId}) on conflict (tenant_id) do nothing`;
        for (const k of keys)
          await tx`update organisation_payments set ${tx(TERM_COLUMNS[k])} = ${c.terms[k] ?? null}, exception_at = ${now} where tenant_id = ${c.tenantId}`;
      } else {
        for (const k of keys)
          await tx`update platform_marketplace set ${tx(TERM_COLUMNS[k])} = ${c.terms[k] ?? null}, updated_by = null, updated_at = ${now}`;
      }
      await tx`update marketplace_term_changes set applied_at = ${now} where id = ${c.id}`;
      return true;
    });
    if (!done) continue;
    applied++;
    if (c.tenantId) {
      await withTenant(sql, { tenantId: c.tenantId }, (tx) =>
        audit(tx, {
          tenantId: c.tenantId!,
          actorId: null,
          action: "marketplace.terms_change_applied",
          target: `marketplace_term_change:${c.id}`,
          details: { terms: c.terms },
        }),
      );
    } else {
      await platformAudit(sql, {
        actorId: null,
        action: "marketplace.terms_change_applied",
        target: `marketplace_term_change:${c.id}`,
        details: { terms: c.terms },
      });
    }
  }

  const cancelled = await sql<Change[]>`
    select id, tenant_id, terms, previous, effective_at from marketplace_term_changes
    where cancelled_at is not null and notified_at is not null and withdrawal_notified_at is null order by cancelled_at limit 20`;
  for (const c of cancelled) {
    const { sent, failed } = await mailOrganisations(deps, c, "marketplace_terms_withdrawn", c.effectiveAt ?? now, log);
    if (sent === 0 && failed > 0) continue;
    await sql`update marketplace_term_changes set withdrawal_notified_at = ${now} where id = ${c.id}`;
    withdrawn++;
  }
  return { notified, applied, withdrawn };
}
