/** Names and references the mail texts use: purposes, support actions, ticket and exception references. */
import { textLocale, type Locale, type StatementAction, type TextLocale } from "@academy/contracts";
import { noticeLines } from "../../notices/texts.js";

/** The purposes of a restriction (ADR 0297), as "rights_exception" names them (`topic`). */
const PURPOSE_NAMES: Record<TextLocale, Record<string, string>> = {
  en: {
    ai: "AI processing",
    evaluation: "evaluating your learning",
    reminders: "reminders and notifications",
    coursework: "processing your course work",
    communications: "your messages",
  },
  de: {
    ai: "KI-Verarbeitung",
    evaluation: "Auswertung Ihres Lernens",
    reminders: "Erinnerungen und Benachrichtigungen",
    coursework: "Verarbeitung Ihrer Kursarbeiten",
    communications: "Ihre Nachrichten",
  },
  fr: {
    ai: "le traitement par IA",
    evaluation: "l'évaluation de votre apprentissage",
    reminders: "les rappels et notifications",
    coursework: "le traitement de vos travaux de cours",
    communications: "vos messages",
  },
  es: {
    ai: "el tratamiento por IA",
    evaluation: "la evaluación de su aprendizaje",
    reminders: "los recordatorios y notificaciones",
    coursework: "el tratamiento de sus trabajos del curso",
    communications: "sus mensajes",
  },
  it: {
    ai: "il trattamento tramite IA",
    evaluation: "la valutazione del Suo apprendimento",
    reminders: "i promemoria e le notifiche",
    coursework: "il trattamento dei Suoi lavori del corso",
    communications: "i Suoi messaggi",
  },
  et: {
    ai: "tehisintellekti töötlus",
    evaluation: "teie õppimise hindamine",
    reminders: "meeldetuletused ja teavitused",
    coursework: "teie kursusetööde töötlemine",
    communications: "teie sõnumid",
  },
};
export const purposeName = (l: TextLocale, k?: string) => PURPOSE_NAMES[l][k ?? ""] ?? k ?? "";

/** What the platform's support did (ADR 0305), as "support_action" names it (`topic`): what follows "our support team". */
const SUPPORT_ACTIONS: Record<TextLocale, Record<string, string>> = {
  en: {
    two_factor_reset: "reset your second sign-in step",
    sign_in_unlocked: "lifted your sign-in lockout",
    signed_out: "signed you out everywhere",
    membership_removed: "removed your membership",
  },
  de: {
    two_factor_reset: "Ihren zweiten Anmeldeschritt zurückgesetzt",
    sign_in_unlocked: "Ihre Anmeldesperre aufgehoben",
    signed_out: "Sie überall abgemeldet",
    membership_removed: "Ihre Mitgliedschaft entfernt",
  },
  fr: {
    two_factor_reset: "réinitialisé votre seconde étape de connexion",
    sign_in_unlocked: "levé votre blocage de connexion",
    signed_out: "fermé toutes vos sessions",
    membership_removed: "supprimé votre adhésion",
  },
  es: {
    two_factor_reset: "restablecido su segundo paso de inicio de sesión",
    sign_in_unlocked: "levantado su bloqueo de inicio de sesión",
    signed_out: "cerrado todas sus sesiones",
    membership_removed: "eliminado su membresía",
  },
  it: {
    two_factor_reset: "reimpostato il Suo secondo passaggio di accesso",
    sign_in_unlocked: "rimosso il Suo blocco dell'accesso",
    signed_out: "chiuso tutte le Sue sessioni",
    membership_removed: "rimosso la Sua iscrizione",
  },
  et: {
    two_factor_reset: "lähtestas teie teise sisselogimissammu",
    sign_in_unlocked: "eemaldas teie sisselogimise lukustuse",
    signed_out: "logis teid kõikjal välja",
    membership_removed: "eemaldas teie liikmesuse",
  },
};
export const supportActionName = (l: TextLocale, k?: string) => SUPPORT_ACTIONS[l][k ?? ""] ?? k ?? "";
/** What a measure did (ADR 0332), as "statement_of_reasons" names it (`inviter`): what follows "<who> has". */
export const statementActionName = (l: TextLocale, k?: string) =>
  noticeLines(l).actions[k as StatementAction] ?? k ?? "";
const TICKET_REFERENCE: Record<TextLocale, (n: number) => string> = {
  en: (n) => `Reference: support ticket #${n}.`,
  de: (n) => `Bezug: Support-Ticket #${n}.`,
  fr: (n) => `Référence : ticket de support n° ${n}.`,
  es: (n) => `Referencia: ticket de soporte n.º ${n}.`,
  it: (n) => `Riferimento: ticket di supporto n. ${n}.`,
  et: (n) => `Viide: tugipäring nr ${n}.`,
};
/** The line of a "support_action" email that names the ticket the support team worked on. */
export const supportTicketReference = (locale: Locale | null | undefined, n: number) =>
  TICKET_REFERENCE[textLocale(locale ?? "en")](n);
/** What support did, as "support_action_admins" names it (`topic`) for the organisation's administrators (ADR 0433). */
const SUPPORT_ADMIN_ACTIONS: Record<TextLocale, Record<string, string>> = {
  en: {
    two_factor_reset: "second sign-in step reset",
    sign_in_unlocked: "sign-in lockout lifted",
    signed_out: "signed out everywhere",
    membership_removed: "membership removed",
    access_link_emailed: "access link emailed to them",
    owner_set: "made global administrator",
  },
  de: {
    two_factor_reset: "zweiter Anmeldeschritt zurückgesetzt",
    sign_in_unlocked: "Anmeldesperre aufgehoben",
    signed_out: "überall abgemeldet",
    membership_removed: "Mitgliedschaft entfernt",
    access_link_emailed: "Zugangslink per E-Mail geschickt",
    owner_set: "zur globalen Administration gemacht",
  },
  fr: {
    two_factor_reset: "seconde étape de connexion réinitialisée",
    sign_in_unlocked: "blocage de connexion levé",
    signed_out: "toutes les sessions fermées",
    membership_removed: "adhésion supprimée",
    access_link_emailed: "lien d’accès envoyé par e-mail",
    owner_set: "nommé administrateur global",
  },
  es: {
    two_factor_reset: "segundo paso de inicio de sesión restablecido",
    sign_in_unlocked: "bloqueo de inicio de sesión levantado",
    signed_out: "todas las sesiones cerradas",
    membership_removed: "membresía eliminada",
    access_link_emailed: "enlace de acceso enviado por correo",
    owner_set: "nombrado administrador global",
  },
  it: {
    two_factor_reset: "secondo passaggio di accesso reimpostato",
    sign_in_unlocked: "blocco dell'accesso rimosso",
    signed_out: "tutte le sessioni chiuse",
    membership_removed: "iscrizione rimossa",
    access_link_emailed: "link di accesso inviato per email",
    owner_set: "nominato amministratore globale",
  },
  et: {
    two_factor_reset: "teine sisselogimissamm lähtestatud",
    sign_in_unlocked: "sisselogimise lukustus eemaldatud",
    signed_out: "kõikjal välja logitud",
    membership_removed: "liikmesus eemaldatud",
    access_link_emailed: "ligipääsulink e-postiga saadetud",
    owner_set: "määratud globaalseks administraatoriks",
  },
};
export const supportAdminActionName = (l: TextLocale, k?: string) => SUPPORT_ADMIN_ACTIONS[l][k ?? ""] ?? k ?? "";
const EXCEPTION_REFERENCE: Record<TextLocale, (note: string) => string> = {
  en: (note) =>
    `No administrator of your organisation could be reached. How support checked it was allowed to act: ${note}`,
  de: (note) =>
    `Keine Administration Ihrer Organisation war erreichbar. So hat der Support geprüft, dass er handeln durfte: ${note}`,
  fr: (note) =>
    `Aucun administrateur de votre organisation n’a pu être joint. Comment le support a vérifié qu’il pouvait agir : ${note}`,
  es: (note) =>
    `No se pudo contactar con ningún administrador de su organización. Cómo comprobó el soporte que podía actuar: ${note}`,
  it: (note) =>
    `Non è stato possibile raggiungere alcun amministratore della Sua organizzazione. Come il supporto ha verificato di poter agire: ${note}`,
  et: (note) =>
    `Teie organisatsiooni ühegi administraatoriga ei saadud ühendust. Kuidas tugi kontrollis, et tal on õigus tegutseda: ${note}`,
};
/** The line of a "support_action_admins" email when support acted without a ticket, because no administrator could be reached. */
export const supportExceptionReference = (locale: Locale | null | undefined, note: string) =>
  EXCEPTION_REFERENCE[textLocale(locale ?? "en")](note);
