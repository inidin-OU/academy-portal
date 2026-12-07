import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import type { Mail } from "../../mail/mailer.js";
import type { SessionRecord } from "./repo.js";
import type { QueueRow } from "./waitlist.js";
import { startsAt } from "./mail.js";
const words: Record<
  TextLocale,
  {
    waiting: string;
    offered: string;
    expired: string;
    cancelled: string;
    detail: string;
    offerDetail: string;
    open: string;
  }
> = {
  de: {
    waiting: "Sie stehen auf der Warteliste",
    offered: "Ein Platz ist für Sie reserviert",
    expired: "Ihr Platzangebot ist abgelaufen",
    cancelled: "Ihre Wartelistenanmeldung ist beendet",
    detail:
      "Bei einem freien Platz rücken Sie automatisch nach. Kostenpflichtige Termine buchen und bezahlen Sie selbst.",
    offerDetail:
      "Bitte schließen Sie die Buchung bis zum angegebenen Zeitpunkt ab. Es wird keine Zahlung automatisch ausgelöst.",
    open: "Anmeldung verwalten",
  },
  en: {
    waiting: "You are on the waiting list",
    offered: "A place is reserved for you",
    expired: "Your place offer has expired",
    cancelled: "Your waiting list entry has ended",
    detail: "You move up automatically when a place becomes available. You book and pay for paid events yourself.",
    offerDetail: "Please complete your booking by the stated time. No payment is taken automatically.",
    open: "Manage registration",
  },
  fr: {
    waiting: "Vous êtes sur la liste d’attente",
    offered: "Une place vous est réservée",
    expired: "Votre offre de place a expiré",
    cancelled: "Votre inscription en liste d’attente est terminée",
    detail:
      "Vous avancez automatiquement lorsqu’une place se libère. Vous réservez et payez vous-même les événements payants.",
    offerDetail:
      "Veuillez terminer la réservation avant l’heure indiquée. Aucun paiement n’est déclenché automatiquement.",
    open: "Gérer l’inscription",
  },
  es: {
    waiting: "Está en la lista de espera",
    offered: "Tiene una plaza reservada",
    expired: "Su oferta de plaza ha caducado",
    cancelled: "Su inscripción en la lista de espera ha finalizado",
    detail: "Avanza automáticamente cuando queda una plaza libre. Usted reserva y paga los eventos de pago.",
    offerDetail: "Complete la reserva antes de la hora indicada. No se realiza ningún pago automáticamente.",
    open: "Gestionar inscripción",
  },
  it: {
    waiting: "È nella lista d’attesa",
    offered: "Un posto è riservato per Lei",
    expired: "La Sua offerta di posto è scaduta",
    cancelled: "La Sua iscrizione in lista d’attesa è terminata",
    detail: "Avanza automaticamente quando si libera un posto. Prenota e paga personalmente gli eventi a pagamento.",
    offerDetail: "Completi la prenotazione entro l’orario indicato. Nessun pagamento viene avviato automaticamente.",
    open: "Gestisci iscrizione",
  },
  et: {
    waiting: "Olete ootenimekirjas",
    offered: "Teile on koht reserveeritud",
    expired: "Teie kohapakkumine on aegunud",
    cancelled: "Teie registreerumine ootenimekirja on lõppenud",
    detail: "Koha vabanemisel liigute automaatselt edasi. Tasulised üritused broneerite ja maksate ise.",
    offerDetail: "Palun lõpetage broneerimine märgitud ajaks. Automaatselt makset ei võeta.",
    open: "Halda registreerumist",
  },
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function waitlistMail(
  person: { email: string; name: string; locale: Locale | null },
  s: SessionRecord,
  w: QueueRow,
  webUrl: string,
): Mail {
  const t = words[textLocale(person.locale ?? "en")],
    state = w.state === "promoted" ? "waiting" : w.state;
  const subject = t[state],
    when = startsAt(s.scheduledStart, person.locale, w.timeZone);
  const detail = state === "offered" ? t.offerDetail : state === "waiting" ? t.detail : "";
  const until = w.offeredUntil ? startsAt(w.offeredUntil, person.locale, w.timeZone) : "";
  const link = webUrl + "/live/waitlist";
  const text = [person.name, subject, s.title, when, detail, until, link].filter(Boolean).join("\n\n");
  return {
    to: person.email,
    brandingTenantId: s.tenantId,
    subject: subject + " · " + s.title,
    text,
    html:
      "<h1>" +
      esc(subject) +
      "</h1><p>" +
      esc(person.name) +
      "</p><p>" +
      esc(s.title) +
      "</p><p>" +
      esc(when) +
      "</p><p>" +
      esc(detail) +
      "</p><p>" +
      esc(until) +
      '</p><p><a href="' +
      esc(link) +
      '">' +
      esc(t.open) +
      "</a></p>",
  };
}
