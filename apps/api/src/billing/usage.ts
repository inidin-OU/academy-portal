import { textLocale, type Locale, type OrganisationUsage, type PlanQuotas, type TextLocale } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { periodIn } from "../time/customer.js";
import { effectivePlan, organisationUsage } from "./plans.js";

/**
 * Usage against the plan (ADR 0098): every few hours the month's figures are kept per organisation, in its own month,
 * and its administrators hear once per month and measure at 80 % and at 100 % of a quota. Nothing
 * stops at 100 %: monthly active learners are not blocked; the other quotas refuse only new files,
 * rooms, live participants and lab sessions; running lab sessions go on.
 */
type Metric = "activeLearners" | "mediaGb" | "knowledgeMb" | "liveHours" | "labPlaces" | "labStorageGb" | "factoryRuns";

export function measures(
  usage: OrganisationUsage,
  learners: number,
  q: PlanQuotas,
): { metric: Metric; used: number; limit: number }[] {
  return [
    { metric: "activeLearners", used: usage.activeLearners, limit: learners },
    { metric: "mediaGb", used: usage.mediaBytes / 1024 ** 3, limit: q.mediaGb },
    { metric: "knowledgeMb", used: usage.knowledgeBytes / 1024 ** 2, limit: q.knowledgeMb },
    { metric: "liveHours", used: usage.liveMinutes / 60, limit: q.liveHours },
    // The code lab (ADR 0201): the most places at once this month, session hours, stored lab work.
    { metric: "labPlaces", used: usage.labPeakPlaces, limit: q.labPlaces ?? 0 },
    { metric: "labStorageGb", used: usage.labBytes / 1024 ** 3, limit: q.labStorageGb ?? 0 },
    // The course factory (ADR 0413): runs the plan paid for this month; packs only start after them.
    { metric: "factoryRuns", used: usage.factoryRuns, limit: q.factoryRuns ?? 0 },
  ];
}

const LABELS: Record<TextLocale, Record<Metric, string>> = {
  en: {
    activeLearners: "monthly active learners",
    mediaGb: "media storage (GB)",
    knowledgeMb: "knowledge storage (MB)",
    liveHours: "live participant hours",
    labPlaces: "lab places at once",
    labStorageGb: "lab storage (GB)",
    factoryRuns: "course factory runs",
  },
  de: {
    activeLearners: "monatlich aktive Lernende",
    mediaGb: "Medienspeicher (GB)",
    knowledgeMb: "Wissensspeicher (MB)",
    liveHours: "Live-Teilnehmerstunden",
    labPlaces: "gleichzeitige Laborplätze",
    labStorageGb: "Laborspeicher (GB)",
    factoryRuns: "Kursläufe der Kursfabrik",
  },
  fr: {
    activeLearners: "apprenants actifs du mois",
    mediaGb: "stockage médias (Go)",
    knowledgeMb: "stockage des connaissances (Mo)",
    liveHours: "heures participant en direct",
    labPlaces: "places de labo simultanées",
    labStorageGb: "stockage du labo (Go)",
    factoryRuns: "créations de cours par la fabrique",
  },
  es: {
    activeLearners: "estudiantes activos del mes",
    mediaGb: "almacenamiento de medios (GB)",
    knowledgeMb: "almacenamiento de conocimiento (MB)",
    liveHours: "horas de participante en directo",
    labPlaces: "plazas de laboratorio a la vez",
    labStorageGb: "almacenamiento del laboratorio (GB)",
    factoryRuns: "cursos creados por la fábrica",
  },
  it: {
    activeLearners: "studenti attivi del mese",
    mediaGb: "spazio media (GB)",
    knowledgeMb: "spazio conoscenza (MB)",
    liveHours: "ore partecipante live",
    labPlaces: "posti di laboratorio contemporanei",
    labStorageGb: "spazio del laboratorio (GB)",
    factoryRuns: "corsi creati dalla fabbrica",
  },
  et: {
    activeLearners: "kuu jooksul aktiivsed õppijad",
    mediaGb: "meedia salvestusruum (GB)",
    knowledgeMb: "teadmiste salvestusruum (MB)",
    liveHours: "osalejatunnid otsetundides",
    labPlaces: "laborikohtade arv korraga",
    labStorageGb: "labori salvestusruum (GB)",
    factoryRuns: "kursusetehase käivitused",
  },
};

export async function sweepPlanUsage(
  deps: { sql: Sql; mailer: Mailer; webUrl: string },
  log: { error(obj: unknown, msg: string): void },
  only?: string[],
): Promise<void> {
  const { sql } = deps;
  const tenants = only
    ? await sql<
        { id: string; name: string; timeZone: string }[]
      >`select id, name, time_zone from tenants where id in ${sql(only)}`
    : await sql<{ id: string; name: string; timeZone: string }[]>`select id, name, time_zone from tenants`;
  for (const t of tenants) {
    try {
      // Each organisation's own plan month (ADR 0535, stage 2): it buys the plan.
      const period = periodIn(t.timeZone, "month");
      const month = period.key;
      const usage = await organisationUsage(sql, t.id, period);
      await sql`insert into organisation_usage (tenant_id, month, active_learners, media_bytes, knowledge_bytes, live_minutes, lab_minutes, lab_bytes, lab_peak_places)
        values (${t.id}, ${month}::date, ${usage.activeLearners}, ${usage.mediaBytes}, ${usage.knowledgeBytes}, ${usage.liveMinutes}, ${usage.labMinutes}, ${usage.labBytes}, ${usage.labPeakPlaces})
        on conflict (tenant_id, month) do update set active_learners = excluded.active_learners, media_bytes = excluded.media_bytes,
          knowledge_bytes = excluded.knowledge_bytes, live_minutes = excluded.live_minutes, lab_minutes = excluded.lab_minutes, lab_bytes = excluded.lab_bytes,
          lab_peak_places = greatest(organisation_usage.lab_peak_places, excluded.lab_peak_places), updated_at = now()`;
      const plan = await effectivePlan(sql, t.id);
      if (!plan.published) continue;
      for (const m of measures(usage, plan.learners, plan.quotas)) {
        if (m.limit <= 0) continue;
        const pct = (m.used / m.limit) * 100;
        const level = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
        if (!level) continue;
        const [fresh] =
          await sql`insert into organisation_usage_alerts (tenant_id, month, metric, level) values (${t.id}, ${month}::date, ${m.metric}, ${level})
          on conflict do nothing returning 1`;
        if (!fresh) continue;
        const admins = await sql<{ name: string; email: string; locale: Locale | null }[]>`
          select name, email, locale from users
          where tenant_id = ${t.id} and erased_at is null and roles_can(roles, 'manageOrg') and email not like '%.invalid'`;
        for (const a of admins) {
          const loc = a.locale ?? "en";
          const fmt = (n: number) => new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(n);
          await deps.mailer
            .send(
              renderMail("plan_usage", a.locale, a.email, {
                name: a.name,
                organisation: t.name,
                link: `${deps.webUrl}/admin/plan`,
                count: level,
                topic: (LABELS[textLocale(loc)] ?? LABELS.en)[m.metric],
                when: `${fmt(m.used)} / ${fmt(m.limit)}`,
                tenantId: t.id,
              }),
            )
            .catch((err) => log.error({ err, tenantId: t.id }, "plan usage mail failed"));
        }
      }
    } catch (err) {
      log.error({ err, tenantId: t.id }, "plan usage sweep failed");
    }
  }
}
