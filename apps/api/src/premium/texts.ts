import { textLocale, type Locale, type TextLocale } from "@academy/contracts";
import { addDays, endOfLocalDay, localDay } from "../time/calendar.js";
import { now } from "../time/clock.js";

/**
 * The words consumer law wants at the pay button and in the confirmations (ADR 0092): what Premium
 * is, its price per period incl. VAT, the trial's end, the term and how to cancel. Kept here, by
 * language, because Stripe's page and the emails are written by the server.
 */
type L = Locale;
/**
 * Dates and moments of a person's own contract, in the zone kept with it (ADR 0535, stage 2): the zone they made it
 * in. A moment names its zone.
 */
export const day = (d: Date, locale: L, zone: string) =>
  d.toLocaleDateString(locale, { dateStyle: "long", timeZone: zone });
export const moment = (d: Date, locale: L, zone: string) =>
  `${d.toLocaleString(locale, { dateStyle: "long", timeStyle: "short", timeZone: zone })} (${zone})`;
export const money = (cents: number, currency: string, locale: L) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

const PER: Record<TextLocale, { month: string; year: string }> = {
  en: { month: "per month", year: "per year" },
  de: { month: "pro Monat", year: "pro Jahr" },
  fr: { month: "par mois", year: "par an" },
  es: { month: "al mes", year: "al año" },
  it: { month: "al mese", year: "all'anno" },
  et: { month: "kuus", year: "aastas" },
};
export const pricePer = (locale: L, cents: number, currency: string, interval: "month" | "year") =>
  `${money(cents, currency, locale)} ${PER[textLocale(locale)][interval]}`;

export interface Plan {
  interval: "month" | "year";
  amountCents: number;
  currency: string;
  thenMonthCents: number | null;
  trialEnd: Date | null;
  /** The person's zone: the trial ends at the end of a day there. */
  zone: string;
}

const W = {
  en: {
    what: "Academy Pro: a personal learning planner, your own documents in the AI learning companion, flashcards with spaced repetition, personal learning insights and the lab for web pages and your own programs.",
    trial: (d: string) => `Free until ${d}; if you cancel before then, you pay nothing.`,
    month: (p: string) =>
      `Then ${p} per month incl. VAT, paid monthly in advance. It runs until you cancel and can be cancelled at any time to the end of the current month.`,
    year: (p: string, m: string) =>
      `${p} for the first year incl. VAT, paid in advance; this first year is fixed. After it, Pro continues monthly at ${m} incl. VAT until you cancel, cancellable at any time to the end of the current month.`,
    binding: "With the button below you take out a subscription that costs money.",
    labels: {
      plan: "Plan",
      trial: "Free trial until",
      terms: "Terms",
      withdrawal: "Right of withdrawal",
      cancel: "Cancel contracts here",
      withdraw: "Withdraw from contract here",
      declaration: "Declaration",
      contract: "Contract",
      name: "Name",
      email: "Email",
      reference: "Which contract",
      reason: "Reason",
      receipt: "This email confirms that we received your declaration.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation: "A purchase from an organisation (course, course subscription, live date, mentoring)",
      academy: "A course on request or a point pack from Academy",
    },
    passedOn: (o: string) => `We passed it on to ${o}, who sold you this contract; they handle it and answer you.`,
    platform: "Our team handles it and answers you.",
    noContract: "We found no contract matching it for this address; our team checks your declaration and answers you.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Your course subscription “${t}” with ${o} is cancelled${u ? ` and ends on ${u}` : ""}; nothing more is charged after that.`,
    kinds: { cancel: "Cancellation (ordinary)", extraordinary: "Cancellation for good cause", withdraw: "Withdrawal" },
  },
  de: {
    what: "Academy Pro: persönlicher Lernplaner, eigene Unterlagen im KI-Lernbegleiter, Karteikarten mit Wiederholung in Abständen, persönliche Lernauswertung und das Labor für Webseiten und eigene Programme.",
    trial: (d: string) => `Kostenlos bis ${d}; kündigen Sie vorher, zahlen Sie nichts.`,
    month: (p: string) =>
      `Danach ${p} pro Monat inkl. MwSt., monatlich im Voraus. Das Abo läuft auf unbestimmte Zeit und ist jederzeit zum Ende des laufenden Monats kündbar.`,
    year: (p: string, m: string) =>
      `${p} für das erste Jahr inkl. MwSt., im Voraus; dieses erste Jahr ist fest. Danach läuft Pro monatlich für ${m} inkl. MwSt. weiter, bis Sie kündigen, jederzeit zum Ende des laufenden Monats kündbar.`,
    binding: "Mit dem Button unten schließen Sie ein kostenpflichtiges Abo ab.",
    labels: {
      plan: "Tarif",
      trial: "Kostenlose Testphase bis",
      terms: "Bedingungen",
      withdrawal: "Widerrufsbelehrung",
      cancel: "Verträge hier kündigen",
      withdraw: "Vertrag hier widerrufen",
      declaration: "Erklärung",
      contract: "Vertrag",
      name: "Name",
      email: "E-Mail",
      reference: "Welcher Vertrag",
      reason: "Grund",
      receipt: "Diese E-Mail bestätigt den Eingang Ihrer Erklärung.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation: "Kauf bei einer Organisation (Kurs, Kursabo, Live-Termin, Mentoring)",
      academy: "Kurs auf Anfrage oder Punktepaket der Academy",
    },
    passedOn: (o: string) =>
      `Wir haben sie an ${o} weitergegeben, wo Sie diesen Vertrag geschlossen haben; dort wird sie bearbeitet, und Sie bekommen von dort Antwort.`,
    platform: "Unser Team bearbeitet sie und meldet sich bei Ihnen.",
    noContract:
      "Zu dieser Adresse haben wir keinen passenden Vertrag gefunden; unser Team prüft Ihre Erklärung und meldet sich bei Ihnen.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Ihr Kursabo „${t}“ bei ${o} ist gekündigt${u ? ` und endet am ${u}` : ""}; danach wird nichts mehr abgebucht.`,
    kinds: { cancel: "Ordentliche Kündigung", extraordinary: "Außerordentliche Kündigung", withdraw: "Widerruf" },
  },
  fr: {
    what: "Academy Pro : un planificateur d'apprentissage personnel, vos propres documents dans le compagnon d'apprentissage IA, des fiches avec répétition espacée, une analyse personnelle de votre apprentissage et le laboratoire pour des pages web et vos propres programmes.",
    trial: (d: string) => `Gratuit jusqu'au ${d} ; si vous résiliez avant, vous ne payez rien.`,
    month: (p: string) =>
      `Ensuite ${p} par mois TVA incluse, payable mensuellement d'avance. L'abonnement est à durée indéterminée et résiliable à tout moment pour la fin du mois en cours.`,
    year: (p: string, m: string) =>
      `${p} pour la première année TVA incluse, payable d'avance ; cette première année est ferme. Ensuite Pro continue chaque mois à ${m} TVA incluse jusqu'à résiliation, résiliable à tout moment pour la fin du mois en cours.`,
    binding: "Avec le bouton ci-dessous, vous souscrivez un abonnement payant.",
    labels: {
      plan: "Formule",
      trial: "Essai gratuit jusqu'au",
      terms: "Conditions",
      withdrawal: "Droit de rétractation",
      cancel: "Résilier les contrats ici",
      withdraw: "Se rétracter du contrat ici",
      declaration: "Déclaration",
      contract: "Contrat",
      name: "Nom",
      email: "E-mail",
      reference: "Contrat concerné",
      reason: "Motif",
      receipt: "Cet e-mail confirme la réception de votre déclaration.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation: "Un achat auprès d'une organisation (cours, abonnement à un cours, séance en direct, mentorat)",
      academy: "Un cours sur demande ou un pack de points d'Academy",
    },
    passedOn: (o: string) =>
      `Nous l'avons transmise à ${o}, auprès de qui vous avez conclu ce contrat ; elle y est traitée et vous recevrez la réponse de là.`,
    platform: "Notre équipe la traite et vous répond.",
    noContract:
      "Nous n'avons trouvé aucun contrat correspondant pour cette adresse ; notre équipe vérifie votre déclaration et vous répond.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Votre abonnement au cours « ${t} » auprès de ${o} est résilié${u ? ` et prend fin le ${u}` : ""} ; plus rien n'est prélevé ensuite.`,
    kinds: { cancel: "Résiliation ordinaire", extraordinary: "Résiliation pour motif grave", withdraw: "Rétractation" },
  },
  es: {
    what: "Academy Pro: un planificador de aprendizaje personal, sus propios documentos en el compañero de aprendizaje con IA, tarjetas de memoria con repetición espaciada, un análisis personal de su aprendizaje y el laboratorio para páginas web y sus propios programas.",
    trial: (d: string) => `Gratis hasta el ${d}; si cancela antes, no paga nada.`,
    month: (p: string) =>
      `Después ${p} al mes con IVA incluido, por adelantado cada mes. La suscripción es indefinida y se puede cancelar en cualquier momento para el final del mes en curso.`,
    year: (p: string, m: string) =>
      `${p} el primer año con IVA incluido, por adelantado; este primer año es fijo. Después Pro continúa mensualmente por ${m} con IVA incluido hasta que cancele, cancelable en cualquier momento para el final del mes en curso.`,
    binding: "Con el botón de abajo contrata una suscripción de pago.",
    labels: {
      plan: "Plan",
      trial: "Prueba gratuita hasta",
      terms: "Condiciones",
      withdrawal: "Derecho de desistimiento",
      cancel: "Cancelar contratos aquí",
      withdraw: "Desistir del contrato aquí",
      declaration: "Declaración",
      contract: "Contrato",
      name: "Nombre",
      email: "Correo",
      reference: "Contrato al que se refiere",
      reason: "Motivo",
      receipt: "Este correo confirma la recepción de su declaración.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation: "Una compra a una organización (curso, suscripción a un curso, sesión en directo, mentoría)",
      academy: "Un curso a petición o un paquete de puntos de Academy",
    },
    passedOn: (o: string) =>
      `La hemos remitido a ${o}, con quien celebró este contrato; allí la tramitan y le responden.`,
    platform: "Nuestro equipo la tramita y le responde.",
    noContract:
      "No hemos encontrado ningún contrato correspondiente para esta dirección; nuestro equipo revisa su declaración y le responde.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Su suscripción al curso «${t}» con ${o} está cancelada${u ? ` y termina el ${u}` : ""}; después no se cobra nada más.`,
    kinds: {
      cancel: "Cancelación ordinaria",
      extraordinary: "Cancelación por causa justificada",
      withdraw: "Desistimiento",
    },
  },
  it: {
    what: "Academy Pro: un pianificatore di studio personale, i Suoi documenti nel compagno di apprendimento IA, flashcard con ripetizione dilazionata, un'analisi personale dell'apprendimento e il laboratorio per pagine web e programmi propri.",
    trial: (d: string) => `Gratis fino al ${d}; se disdice prima, non paga nulla.`,
    month: (p: string) =>
      `Poi ${p} al mese IVA inclusa, anticipati ogni mese. L'abbonamento è a tempo indeterminato ed è disdicibile in qualsiasi momento per la fine del mese in corso.`,
    year: (p: string, m: string) =>
      `${p} per il primo anno IVA inclusa, anticipati; il primo anno è fisso. Poi Pro continua ogni mese a ${m} IVA inclusa finché non disdice, disdicibile in qualsiasi momento per la fine del mese in corso.`,
    binding: "Con il pulsante qui sotto sottoscrive un abbonamento a pagamento.",
    labels: {
      plan: "Piano",
      trial: "Prova gratuita fino al",
      terms: "Condizioni",
      withdrawal: "Diritto di recesso",
      cancel: "Disdici i contratti qui",
      withdraw: "Recedi dal contratto qui",
      declaration: "Dichiarazione",
      contract: "Contratto",
      name: "Nome",
      email: "E-mail",
      reference: "Contratto interessato",
      reason: "Motivo",
      receipt: "Questa e-mail conferma la ricezione della Sua dichiarazione.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation:
        "Un acquisto presso un'organizzazione (corso, abbonamento a un corso, sessione dal vivo, mentoring)",
      academy: "Un corso su richiesta o un pacchetto di punti di Academy",
    },
    passedOn: (o: string) =>
      `L'abbiamo inoltrata a ${o}, presso cui ha concluso questo contratto; lì viene gestita e riceverà risposta da lì.`,
    platform: "Il nostro team la gestisce e Le risponde.",
    noContract:
      "Non abbiamo trovato alcun contratto corrispondente per questo indirizzo; il nostro team verifica la Sua dichiarazione e Le risponde.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Il Suo abbonamento al corso «${t}» presso ${o} è disdetto${u ? ` e termina il ${u}` : ""}; dopo non viene addebitato più nulla.`,
    kinds: { cancel: "Disdetta ordinaria", extraordinary: "Disdetta per giusta causa", withdraw: "Recesso" },
  },
  et: {
    what: "Academy Pro: isiklik õppeplaneerija, teie enda dokumendid AI-õppekaaslases, vahedega kordamisega mälukaardid, isiklik õppeanalüüs ja labor veebilehtede ja oma programmide jaoks.",
    trial: (d: string) => `Tasuta kuni ${d}; kui lõpetate tellimuse enne seda, ei maksa te midagi.`,
    month: (p: string) =>
      `Seejärel ${p} kuus koos käibemaksuga, tasutakse iga kuu ette. Tellimus kehtib, kuni te selle lõpetate, ja selle saab igal ajal lõpetada jooksva kuu lõpuks.`,
    year: (p: string, m: string) =>
      `${p} esimese aasta eest koos käibemaksuga, tasutakse ette; esimene aasta on fikseeritud. Seejärel jätkub Pro igakuiselt hinnaga ${m} koos käibemaksuga, kuni te selle lõpetate; lõpetada saab igal ajal jooksva kuu lõpuks.`,
    binding: "Alloleva nupuga sõlmite tasulise tellimuse.",
    labels: {
      plan: "Pakett",
      trial: "Tasuta prooviperiood kuni",
      terms: "Tingimused",
      withdrawal: "Taganemisõigus",
      cancel: "Lõpeta lepingud siin",
      withdraw: "Tagane lepingust siin",
      declaration: "Avaldus",
      contract: "Leping",
      name: "Nimi",
      email: "E-post",
      reference: "Milline leping",
      reason: "Põhjus",
      receipt: "See e-kiri kinnitab, et oleme teie avalduse kätte saanud.",
    },
    contracts: {
      premium: "Academy Pro",
      organisation: "Ost organisatsioonilt (kursus, kursuse tellimus, otsetund, mentorlus)",
      academy: "Tellimuskursus või punktipakett Academylt",
    },
    passedOn: (o: string) =>
      `Edastasime selle: ${o}. Selle lepingu sõlmisite seal; avaldust menetletakse seal ja vastus tuleb sealt.`,
    platform: "Meie meeskond menetleb selle ja vastab teile.",
    noContract:
      "Sellele aadressile vastavat lepingut me ei leidnud; meie meeskond kontrollib teie avaldust ja vastab teile.",
    subscriptionCancelled: (t: string, o: string, u: string) =>
      `Teie kursuse tellimus „${t}“ (${o}) on lõpetatud${u ? ` ja lõpeb ${u}` : ""}; pärast seda tasu enam ei võeta.`,
    kinds: {
      cancel: "Lepingu korraline lõpetamine",
      extraordinary: "Lepingu erakorraline lõpetamine mõjuval põhjusel",
      withdraw: "Lepingust taganemine",
    },
  },
} satisfies Record<TextLocale, unknown>;

const words = (locale: L | null | undefined) => W[textLocale(locale ?? "de")] ?? W.de;

/** The price and term in one sentence or two (for the pay button and the confirmation). */
export function planText(locale: L, p: Plan): string {
  const w = words(locale);
  const price = money(p.amountCents, p.currency, locale);
  const terms =
    p.interval === "year"
      ? w.year(price, money(p.thenMonthCents ?? p.amountCents, p.currency, locale))
      : w.month(price);
  return [p.trialEnd ? w.trial(day(p.trialEnd, locale, p.zone)) : null, terms].filter(Boolean).join(" ");
}

/** Shown by Stripe right at its pay button (custom_text.submit, at most 1200 characters). */
export function checkoutNotice(locale: L, p: Plan, termsUrl: string, webUrl: string): string {
  const w = words(locale);
  return [
    w.what,
    planText(locale, p),
    w.binding,
    `[${w.labels.terms}](${termsUrl}) · [${w.labels.withdrawal}](${webUrl}/withdrawal)`,
  ]
    .join(" ")
    .slice(0, 1200);
}

/** The contract confirmation's lines: plan, trial, terms and the ways out. */
export function confirmationLines(locale: L, p: Plan, termsUrl: string, webUrl: string): string {
  const w = words(locale);
  return [
    `${w.labels.plan}: ${planText(locale, p)}`,
    `${w.labels.terms}: ${termsUrl}`,
    `${w.labels.withdrawal}: ${webUrl}/withdrawal`,
    `${w.labels.cancel}: ${webUrl}/cancel`,
    `${w.labels.withdraw}: ${webUrl}/cancel?type=withdrawal`,
  ].join("\n");
}

export type DeclaredContract = "premium" | "organisation" | "academy";

/** The declaration's kind in a word or two: ordinary or extraordinary cancellation, or withdrawal. */
export function kindWord(locale: L, kind: "cancel" | "withdraw", extraordinary: boolean): string {
  const w = words(locale);
  return kind === "withdraw" ? w.kinds.withdraw : extraordinary ? w.kinds.extraordinary : w.kinds.cancel;
}

/** What the person declared, for its confirmation of receipt (and the seller's ticket). */
export function declarationLines(
  locale: L,
  d: {
    kind: "cancel" | "withdraw";
    extraordinary: boolean;
    name: string;
    email: string;
    reason: string;
    receivedAt: Date;
    /** The zone the person declared it in. */
    zone: string;
    contract?: DeclaredContract;
    reference?: string;
  },
): string {
  const w = words(locale);
  return [
    `${w.labels.declaration}: ${kindWord(locale, d.kind, d.extraordinary)} · ${moment(d.receivedAt, locale, d.zone)}`,
    `${w.labels.contract}: ${w.contracts[d.contract ?? "premium"]}`,
    ...(d.reference ? [`${w.labels.reference}: ${d.reference}`] : []),
    `${w.labels.name}: ${d.name}`,
    `${w.labels.email}: ${d.email}`,
    ...(d.reason ? [`${w.labels.reason}: ${d.reason}`] : []),
    w.labels.receipt,
  ].join("\n");
}

/**
 * The sentence after "we received your declaration" for any contract but Pro (ADR 0277): who handles
 * it. `sellers` are the organisations it was passed on to; none means the platform's team.
 */
export function handlingSentence(locale: L, sellers: string[], found: boolean): string {
  const w = words(locale);
  if (sellers.length) return w.passedOn(sellers.join(", "));
  return found ? w.platform : w.noContract;
}

/** For the confirmation when a course subscription is cancelled in the portal (ADR 0277). */
export function subscriptionCancelledSentence(
  locale: L,
  title: string,
  organisation: string,
  until: Date | null,
  zone: string,
): string {
  return words(locale).subscriptionCancelled(title, organisation, until ? day(until, locale, zone) : "");
}

/**
 * The end of the calendar day `days + 1` after today in the person's zone (F7): the first charge lands after the
 * 14-day withdrawal period, which ends with a day of theirs. Seconds, as Stripe takes them: the last one of that day.
 */
export function trialEndFor(days: number, zone: string, at: Date = now()): number {
  return Math.floor(endOfLocalDay(zone, addDays(localDay(zone, at), days + 1)).getTime() / 1000) - 1;
}
