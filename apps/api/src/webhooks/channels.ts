import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import type { Tx } from "../db/client.js";

/** What a channel message shows: names are read when it is sent, never stored in the event. */
export interface ChannelNames {
  organisation: string;
  team: string | null;
  course: string | null;
}

interface Message {
  title: string;
  text: string;
  button: string;
  link: string;
  /**
   * A moment the text names at `{at}` (ADR 0535 addendum Z6): Teams and Slack show it in each reader's own zone;
   * `fallback` is the organisation's time with its zone's name, for clients that can't.
   */
  at?: { iso: string; fallback: string };
}

/** Where a message names a moment: Teams and Slack put it in each reader's zone. */
const AT = "{at}";

type Data = Record<string, unknown>;
interface Envelope {
  type: string;
  data: Data;
}

const T: Record<
  TextLocale,
  {
    required: (team: string) => string;
    optional: (team: string) => string;
    requirementText: (course: string, days: number, people: number, recur: number | null) => string;
    overviewTitle: (team: string) => string;
    overviewText: (v: { overdue: number; dueSoon: number; expiring: number; people: number }) => string;
    published: (course: string) => string;
    publishedText: (org: string) => string;
    scheduled: (title: string) => string;
    changed: (title: string) => string;
    cancelled: (title: string) => string;
    when: (start: string, minutes: number) => string;
    openCourse: string;
    openOverview: string;
    openSession: string;
    test: string;
    testText: (org: string) => string;
  }
> = {
  en: {
    required: (t) => `${t}: new required training`,
    optional: (t) => `${t}: new recommended training`,
    requirementText: (c, d, p, r) =>
      `“${c}”, to complete within ${d} days. ${p} ${p === 1 ? "person" : "people"} in the team.${r ? ` Repeated every ${r} months.` : ""}`,
    overviewTitle: (t) => `${t}: required trainings this week`,
    overviewText: (v) =>
      `${v.overdue} overdue · ${v.dueSoon} due within 14 days · ${v.expiring} ending within 30 days (${v.people} people in the team).`,
    published: (c) => `New course: ${c}`,
    publishedText: (o) => `Now available at ${o}.`,
    scheduled: (t) => `Session scheduled: ${t}`,
    changed: (t) => `Session changed: ${t}`,
    cancelled: (t) => `Session cancelled: ${t}`,
    when: (s, m) => `${s}, ${m} minutes.`,
    openCourse: "Open course",
    openOverview: "Open overview",
    openSession: "Open session",
    test: "Test message",
    testText: (o) => `The channel is connected to ${o}.`,
  },
  de: {
    required: (t) => `${t}: neue Pflichtschulung`,
    optional: (t) => `${t}: neue empfohlene Schulung`,
    requirementText: (c, d, p, r) =>
      `„${c}“, zu erledigen innerhalb von ${d} Tagen. ${p} ${p === 1 ? "Person" : "Personen"} im Team.${r ? ` Wiederholung alle ${r} Monate.` : ""}`,
    overviewTitle: (t) => `${t}: Pflichtschulungen diese Woche`,
    overviewText: (v) =>
      `${v.overdue} überfällig · ${v.dueSoon} fällig in 14 Tagen · ${v.expiring} enden in 30 Tagen (${v.people} Personen im Team).`,
    published: (c) => `Neuer Kurs: ${c}`,
    publishedText: (o) => `Jetzt verfügbar bei ${o}.`,
    scheduled: (t) => `Termin angesetzt: ${t}`,
    changed: (t) => `Termin geändert: ${t}`,
    cancelled: (t) => `Termin abgesagt: ${t}`,
    when: (s, m) => `${s}, ${m} Minuten.`,
    openCourse: "Kurs öffnen",
    openOverview: "Übersicht öffnen",
    openSession: "Termin öffnen",
    test: "Testnachricht",
    testText: (o) => `Der Kanal ist mit ${o} verbunden.`,
  },
  fr: {
    required: (t) => `${t} : nouvelle formation obligatoire`,
    optional: (t) => `${t} : nouvelle formation recommandée`,
    requirementText: (c, d, p, r) =>
      `« ${c} », à suivre dans les ${d} jours. ${p} ${p === 1 ? "personne" : "personnes"} dans l'équipe.${r ? ` À renouveler tous les ${r} mois.` : ""}`,
    overviewTitle: (t) => `${t} : formations obligatoires cette semaine`,
    overviewText: (v) =>
      `${v.overdue} en retard · ${v.dueSoon} à échéance sous 14 jours · ${v.expiring} expirent sous 30 jours (${v.people} personnes dans l'équipe).`,
    published: (c) => `Nouveau cours : ${c}`,
    publishedText: (o) => `Disponible dès maintenant chez ${o}.`,
    scheduled: (t) => `Session planifiée : ${t}`,
    changed: (t) => `Session modifiée : ${t}`,
    cancelled: (t) => `Session annulée : ${t}`,
    when: (s, m) => `${s}, ${m} minutes.`,
    openCourse: "Ouvrir le cours",
    openOverview: "Ouvrir l'aperçu",
    openSession: "Ouvrir la session",
    test: "Message de test",
    testText: (o) => `Le canal est connecté à ${o}.`,
  },
  es: {
    required: (t) => `${t}: nueva formación obligatoria`,
    optional: (t) => `${t}: nueva formación recomendada`,
    requirementText: (c, d, p, r) =>
      `«${c}», a completar en ${d} días. ${p} ${p === 1 ? "persona" : "personas"} en el equipo.${r ? ` Se repite cada ${r} meses.` : ""}`,
    overviewTitle: (t) => `${t}: formaciones obligatorias esta semana`,
    overviewText: (v) =>
      `${v.overdue} vencidas · ${v.dueSoon} vencen en 14 días · ${v.expiring} terminan en 30 días (${v.people} personas en el equipo).`,
    published: (c) => `Curso nuevo: ${c}`,
    publishedText: (o) => `Ya disponible en ${o}.`,
    scheduled: (t) => `Sesión programada: ${t}`,
    changed: (t) => `Sesión modificada: ${t}`,
    cancelled: (t) => `Sesión cancelada: ${t}`,
    when: (s, m) => `${s}, ${m} minutos.`,
    openCourse: "Abrir el curso",
    openOverview: "Abrir el resumen",
    openSession: "Abrir la sesión",
    test: "Mensaje de prueba",
    testText: (o) => `El canal está conectado con ${o}.`,
  },
  it: {
    required: (t) => `${t}: nuova formazione obbligatoria`,
    optional: (t) => `${t}: nuova formazione consigliata`,
    requirementText: (c, d, p, r) =>
      `«${c}», da completare entro ${d} giorni. ${p} ${p === 1 ? "persona" : "persone"} nel team.${r ? ` Si ripete ogni ${r} mesi.` : ""}`,
    overviewTitle: (t) => `${t}: formazioni obbligatorie questa settimana`,
    overviewText: (v) =>
      `${v.overdue} scadute · ${v.dueSoon} in scadenza entro 14 giorni · ${v.expiring} terminano entro 30 giorni (${v.people} persone nel team).`,
    published: (c) => `Nuovo corso: ${c}`,
    publishedText: (o) => `Ora disponibile presso ${o}.`,
    scheduled: (t) => `Sessione programmata: ${t}`,
    changed: (t) => `Sessione modificata: ${t}`,
    cancelled: (t) => `Sessione annullata: ${t}`,
    when: (s, m) => `${s}, ${m} minuti.`,
    openCourse: "Apri il corso",
    openOverview: "Apri la panoramica",
    openSession: "Apri la sessione",
    test: "Messaggio di prova",
    testText: (o) => `Il canale è collegato a ${o}.`,
  },
  et: {
    required: (t) => `${t}: uus kohustuslik koolitus`,
    optional: (t) => `${t}: uus soovitatav koolitus`,
    requirementText: (c, d, p, r) =>
      `„${c}“, läbida ${d} päeva jooksul. Meeskonnas on ${p} ${p === 1 ? "inimene" : "inimest"}.${r ? ` Korratakse iga ${r} kuu järel.` : ""}`,
    overviewTitle: (t) => `${t}: kohustuslikud koolitused sel nädalal`,
    overviewText: (v) =>
      `${v.overdue} tähtaja ületanud · ${v.dueSoon} tähtajaga 14 päeva jooksul · ${v.expiring} aegub 30 päeva jooksul (meeskonnas ${v.people} inimest).`,
    published: (c) => `Uus kursus: ${c}`,
    publishedText: (o) => `Nüüd saadaval organisatsioonis ${o}.`,
    scheduled: (t) => `Otsetund planeeritud: ${t}`,
    changed: (t) => `Otsetund muudetud: ${t}`,
    cancelled: (t) => `Otsetund tühistatud: ${t}`,
    when: (s, m) => `${s}, ${m} minutit.`,
    openCourse: "Ava kursus",
    openOverview: "Ava ülevaade",
    openSession: "Ava otsetund",
    test: "Testsõnum",
    testText: (o) => `Kanal on ühendatud organisatsiooniga ${o}.`,
  },
};

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The names a channel message needs, read in the organisation's transaction. */
export async function channelNames(tx: Tx, tenantId: string, data: Data): Promise<ChannelNames> {
  const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
  const teamId = str(data.teamId);
  const courseId = str(data.courseId);
  const [team] = teamId ? await tx<{ name: string }[]>`select name from teams where id = ${teamId}` : [];
  const [course] = courseId ? await tx<{ title: string }[]>`select title from courses where id = ${courseId}` : [];
  return { organisation: org?.name ?? "", team: team?.name ?? null, course: course?.title ?? null };
}

/** The message for an event, or null when the event has none (it is then not sent to the channel). */
export function channelMessage(
  event: Envelope,
  names: ChannelNames,
  locale: Locale,
  webUrl: string,
  zone: string,
): Message | null {
  const t = T[textLocale(locale)] ?? T.en;
  const d = event.data;
  const course = names.course ?? str(d.title);
  const team = names.team ?? "";
  switch (event.type) {
    case "requirement.created":
      return {
        title: d.kind === "optional" ? t.optional(team) : t.required(team),
        text: t.requirementText(course, num(d.dueDays), num(d.people), d.recurMonths ? num(d.recurMonths) : null),
        button: t.openCourse,
        link: `${webUrl}/courses/${str(d.courseId)}`,
      };
    case "team.training_overview":
      return {
        title: t.overviewTitle(team),
        text: t.overviewText({
          overdue: num(d.overdue),
          dueSoon: num(d.dueSoon),
          expiring: num(d.expiring),
          people: num(d.people),
        }),
        button: t.openOverview,
        link: `${webUrl}/compliance`,
      };
    case "course.published":
      return {
        title: t.published(course),
        text: t.publishedText(names.organisation),
        button: t.openCourse,
        link: `${webUrl}/courses/${str(d.courseId)}`,
      };
    case "live_session.scheduled":
    case "live_session.changed":
    case "live_session.cancelled": {
      const title = str(d.title);
      const head =
        event.type === "live_session.scheduled"
          ? t.scheduled(title)
          : event.type === "live_session.changed"
            ? t.changed(title)
            : t.cancelled(title);
      const start = new Date(str(d.scheduledStart));
      const fallback = `${start.toLocaleString(locale, { dateStyle: "full", timeStyle: "short", timeZone: zone })} (${zone})`;
      return {
        title: head,
        text: t.when(AT, num(d.durationMinutes)),
        at: { iso: start.toISOString().replace(/\.\d{3}Z$/, "Z"), fallback },
        button: t.openSession,
        link: `${webUrl}/live/${str(d.sessionId)}`,
      };
    }
    case "webhook.test":
      return {
        title: t.test,
        text: t.testText(names.organisation),
        button: t.openOverview,
        link: `${webUrl}/admin/integrations#chat`,
      };
    default:
      return null;
  }
}

/** A Teams workflow ("When a Teams webhook request is received") takes an Adaptive Card as a message attachment. */
export function teamsBody(m: Message): unknown {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: m.title, weight: "Bolder", size: "Medium", wrap: true },
            // DATE() and TIME() show the moment in the reader's zone (Adaptive Cards).
            {
              type: "TextBlock",
              text: m.at ? m.text.replace(AT, `{{DATE(${m.at.iso}, LONG)}} {{TIME(${m.at.iso})}}`) : m.text,
              wrap: true,
            },
          ],
          actions: [{ type: "Action.OpenUrl", title: m.button, url: m.link }],
        },
      },
    ],
  };
}

/** Slack's incoming webhooks take Block Kit, with `text` as the notification's fallback. */
export function slackBody(m: Message): unknown {
  // Slack's mrkdwn treats these three as markup.
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // <!date^…> shows the moment in the reader's zone; the fallback names the organisation's.
  const at = (text: string, slack: boolean) =>
    m.at
      ? text.replace(
          AT,
          slack ? `<!date^${Date.parse(m.at.iso) / 1000}^{date_long} {time}|${esc(m.at.fallback)}>` : m.at.fallback,
        )
      : text;
  return {
    text: at(`${m.title}: ${m.text}`, false),
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: at(`*${esc(m.title)}*\n${esc(m.text)}`, true) } },
      { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: m.button }, url: m.link }] },
    ],
  };
}
