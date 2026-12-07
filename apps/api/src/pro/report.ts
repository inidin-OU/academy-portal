import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import { premiumActive } from "../auth/premium.js";
import { siteNameOf } from "../auth/invitations.js";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { mailPortrait, withPortrait } from "../mail/mascot.js";
import { proInsights } from "./core.js";
import { purposesOfAccount } from "../policy/person-rights.js";
import { now } from "../time/clock.js";
import { personZoneSql } from "../time/person.js";

const LINES: Record<TextLocale, { days: string; streak: string; cards: string; goals: string; lessons: string }> = {
  en: {
    days: "Days with learning in the last 30 days",
    streak: "Days in a row",
    cards: "Flashcards reviewed (30 days)",
    goals: "Goals done / open",
    lessons: "Lessons completed",
  },
  de: {
    days: "Lerntage in den letzten 30 Tagen",
    streak: "Tage in Folge",
    cards: "Karteikarten wiederholt (30 Tage)",
    goals: "Ziele erreicht / offen",
    lessons: "Abgeschlossene Lektionen",
  },
  fr: {
    days: "Jours d'apprentissage sur 30 jours",
    streak: "Jours d'affilée",
    cards: "Fiches révisées (30 jours)",
    goals: "Objectifs atteints / ouverts",
    lessons: "Leçons terminées",
  },
  es: {
    days: "Días de estudio en los últimos 30 días",
    streak: "Días seguidos",
    cards: "Tarjetas repasadas (30 días)",
    goals: "Objetivos logrados / abiertos",
    lessons: "Lecciones completadas",
  },
  it: {
    days: "Giorni di studio negli ultimi 30 giorni",
    streak: "Giorni di fila",
    cards: "Flashcard ripassate (30 giorni)",
    goals: "Obiettivi raggiunti / aperti",
    lessons: "Lezioni completate",
  },
  et: {
    days: "Õppimispäevi viimase 30 päeva jooksul",
    streak: "Päevi järjest",
    cards: "Korratud õppekaardid (30 päeva)",
    goals: "Eesmärgid täidetud / avatud",
    lessons: "Lõpetatud õppetunnid",
  },
};

/** Once a month, for Pro learners who asked for it: their learning in a few lines (ADR 0100). */
export async function sendMonthlyReports(
  deps: { sql: Sql; mailer: Mailer; config: Config },
  log: { error(obj: unknown, msg: string): void },
  only?: string[],
): Promise<number> {
  const { sql } = deps;
  // Each person's month in their zone (ADR 0535, stage 2), as a calendar date, never a JavaScript Date (which meets the
  // date column in the session's zone). `last_sent_month` only grows: a change of zone moves the next report, never
  // sends one twice.
  const due = await sql<{ accountId: string; email: string; name: string; locale: Locale | null; month: string }[]>`
    select * from (
      select s.account_id, a.email, a.name, a.locale, s.last_sent_month,
        (date_trunc('month', ${now()}::timestamptz, ${personZoneSql(sql)}) at time zone ${personZoneSql(sql)})::date::text as month
      from pro_report_settings s join accounts a on a.id = s.account_id left join tenants t on t.id = a.tenant_id
      where s.monthly_email ${only ? sql`and s.account_id in ${sql(only)}` : sql``}
    ) r where r.last_sent_month is null or r.last_sent_month < r.month::date`;
  let sent = 0;
  for (const a of due) {
    try {
      if (!(await premiumActive(sql, a.accountId))) continue;
      // The report evaluates the month and is a notification from it: not while the person restricts
      // either (ADR 0293, 0297); the month is not claimed.
      const restricted = await purposesOfAccount(sql, a.accountId);
      if (restricted.includes("evaluation") || restricted.includes("reminders")) continue;
      // Claimed first: a report goes out once per month even if two nodes run this.
      const [claimed] =
        await sql`update pro_report_settings set last_sent_month = ${a.month}::date where account_id = ${a.accountId}
        and (last_sent_month is null or last_sent_month < ${a.month}::date) returning 1`;
      if (!claimed) continue;
      const i = await proInsights(sql, a.accountId),
        l = LINES[textLocale(a.locale ?? "en")] ?? LINES.en;
      const details = [
        `${l.days}: ${i.activeDays30}`,
        `${l.streak}: ${i.streak}`,
        `${l.cards}: ${i.cardsReviewed30}`,
        `${l.goals}: ${i.goalsDone} / ${i.goalsOpen}`,
        ...i.organisations.map((o) => `${l.lessons} (${o.name}): ${o.lessonsCompleted}`),
      ].join("\n");
      const mail = renderMail("pro_monthly", a.locale, a.email, {
        name: a.name || a.email,
        organisation: siteNameOf(deps.config),
        link: `${deps.config.webUrl}/insights`,
        details,
      });
      // Pro is the account's, so the face is the operator's (ADR 0373).
      await deps.mailer.send(
        withPortrait(
          "pro_monthly",
          mail,
          await mailPortrait(sql, { sub: a.accountId, tid: "", kind: "account" }, a.locale ?? "en"),
        ),
      );
      sent++;
    } catch (err) {
      log.error({ err, accountId: a.accountId }, "monthly learning report failed");
    }
  }
  return sent;
}
