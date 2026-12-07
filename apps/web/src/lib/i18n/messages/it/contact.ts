// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/contact";
import type { Widen } from "../../types";

export default {
  links: {
    contact: "Contatti",
    dataRequest: "I Suoi dati",
  },
  form: {
    name: "Il Suo nome",
    email: "Indirizzo e-mail",
    optional: "facoltativo",
    website: "Sito web",
    sending: "Invio in corso…",
    rateLimit: "Troppi tentativi. Riprovi tra un’ora.",
    invalid: "Controlli i dati inseriti.",
    error: "Non ha funzionato. Riprovi tra un momento.",
    privacyNotice: "Usiamo i Suoi dati solo per risponderLe. Maggiori informazioni nella nostra {privacyLink}.",
    privacyLink: "informativa sulla privacy",
  },
  contact: {
    badge: "Contatti",
    title: "Ci scriva.",
    intro:
      "Ha domande su {product}, desidera una demo per la Sua organizzazione o altro? Leggiamo ogni messaggio e rispondiamo via e-mail.",
    topics: {
      general: "Domanda generale",
      organisations: "{product} per la mia organizzazione",
      press: "Stampa",
      other: "Altro",
    },
    message: "Il Suo messaggio",
    supportHint: "Ha effettuato l’accesso? In Aiuto può aprire un ticket di assistenza e seguirne le risposte.",
    privacyHint: "Si tratta dei dati che conserviamo su di Lei? Usi la {dataRequestLink}.",
    dataRequestLink: "richiesta dati",
    response: "Di solito rispondiamo entro due giorni lavorativi.",
    successTitle: "Grazie, abbiamo ricevuto il Suo messaggio.",
    success: "Le risponderemo via e-mail. A breve riceverà una conferma.",
    direct: "Può anche scriverci direttamente a {email}.",
  },
  dataRequest: {
    badge: "I Suoi dati",
    title: "Chieda quali dati conserviamo su di Lei.",
    intro:
      "Può sapere quali dati personali conserviamo su di Lei, riceverne una copia, farli rettificare o cancellare, limitarne l’uso o opporsi. Rispondiamo entro un mese.",
    kind: "Cosa desidera?",
    kinds: {
      access: "Sapere quali dati conservate su di me",
      portability: "Una copia dei miei dati in un formato leggibile da dispositivo automatico",
      correction: "Rettificare dati errati o incompleti",
      deletion: "Cancellare i miei dati",
      restriction: "Limitare l’uso dei miei dati",
      objection: "Oppormi all’uso dei miei dati",
      optOut: "Non vendere né condividere i miei dati",
      other: "Un’altra domanda sui miei dati",
    },
    details: "Dettagli {optional}",
    detailsHint: "Ad esempio il periodo, l’organizzazione o cosa va rettificato.",
    emailHint: "Usi l’indirizzo del Suo account o della nostra corrispondenza. Le invieremo lì un link di conferma.",
    submit: "Invia richiesta",
    successTitle: "Confermi la Sua richiesta.",
    success: "Abbiamo inviato un link a {email}. La richiesta vale non appena lo apre. Il link è valido sette giorni.",
    successHint: "Nessuna e-mail? Controlli la cartella spam. Se l’indirizzo è errato non arriva nulla.",
    confirming: "Conferma della richiesta in corso…",
    confirmedTitle: "Grazie, la Sua richiesta è confermata.",
    confirmed: "Rispondiamo entro un mese e Le inviamo ora una conferma via e-mail.",
    invalidLink: "Questo link non è valido o è scaduto. Invii di nuovo la richiesta.",
    newRequest: "Nuova richiesta",
    accountHint:
      "Ha un account? Acceda e faccia la richiesta in {accountLink}: senza e-mail di conferma, e lì può scaricare subito i Suoi dati.",
    accountLink: "Il mio account → I miei dati",
  },
  account: {
    title: "Richiesta sui Suoi dati",
    hint: "Chieda quali dati conserviamo su di Lei, oppure una copia, una rettifica o la cancellazione. Rispondiamo entro un mese via e-mail a {email}.",
    requestFor: "Richiesta per {name} ({email})",
    sent: "Abbiamo ricevuto la Sua richiesta (numero {id}). Rispondiamo entro un mese e Le abbiamo inviato una conferma via e-mail.",
    another: "Altra richiesta",
  },
  gpc: {
    detected:
      "Il Suo browser invia Global Privacy Control. Lo rispettiamo: lo consideriamo la Sua opposizione a qualsiasi vendita o condivisione dei Suoi dati personali.",
    always:
      "Non vendiamo dati personali, non li condividiamo a fini pubblicitari e non utilizziamo strumenti di tracciamento. Il Global Privacy Control viene rispettato su ogni pagina di {product}.",
  },
} satisfies Widen<typeof en>;
