// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/premium";
import type { Widen } from "../../types";

export default {
  title: "Pro",
  subtitle:
    "Academy è gratuita, IA compresa. Pro aggiunge funzioni per studiare in modo più organizzato e personale, a fronte di un canone mensile o annuale.",
  what: "Pro per studenti",
  activeBadge: "Pro attivo",
  freeBadge: "Free",
  features: {
    planner: "Planner personale con obiettivi, piano settimanale e promemoria",
    ownDocuments: "I Suoi documenti nel compagno di apprendimento IA",
    flashcards: "Flashcard con ripetizione dilazionata",
    insights: "Statistiche personali di apprendimento in tutte le Sue organizzazioni",
    lab: "Laboratorio: pagine web con anteprima in tempo reale e i Suoi programmi, conservati con le versioni",
  },
  notEligible: "Lei impara con un’organizzazione: è questa a decidere quali di queste funzioni riceve.",
  manual: "Il team della piattaforma Le ha dato Pro.",
  manualUntil: "Il team della piattaforma Le ha assegnato Pro fino al {date}.",
  yourPlan: "Il Suo Pro: {price} {interval}",
  per: {
    month: "al mese",
    year: "all’anno",
  },
  plans: {
    month: "Mensile",
    year: "Annuale",
  },
  trialUntil: "Prova gratuita fino al {date}. Se non disdice prima, l’abbonamento inizia e viene addebitato.",
  renews: "Si rinnova il {date}.",
  pastDue: "L’ultimo pagamento non è riuscito. Stripe riprova; aggiorni la Sua carta nel portale perché Pro continui.",
  endsOn: "Piano annullato: il piano Pro termina il {date}. Non verranno effettuati ulteriori addebiti.",
  ended: "Il Suo abbonamento è terminato.",
  resume: "Mantieni la versione Pro",
  cancel: "Disdici",
  cancelConfirm:
    "Annullare l’abbonamento Pro? Resterà attivo fino al {date}, poi terminerà; non verranno addebitati altri importi.",
  portal: "Fatture e metodo di pagamento",
  cancelRule:
    "Mensile: disdicibile in qualsiasi momento fino all’ultimo giorno prima del rinnovo, con effetto alla fine del mese pagato. Annuale: dura un anno, poi continua ogni mese ed è disdicibile ogni mese. Dopo un rinnovo il nuovo mese è dovuto.",
  unavailable: "Pro non si può ancora prenotare. Riprovi più tardi.",
  choose: "Scelga il Suo piano",
  trial: "Provi gratis per {days} giorni. Poi {price} {interval}, a meno che non disdica durante la prova.",
  noTrial: "Ha già usufruito della prova gratuita: l’abbonamento inizia subito.",
  accept:
    "Accetto le <terms>condizioni di Pro</terms> e so che l’abbonamento si rinnova automaticamente finché non lo disdico.",
  startTrial: "Inizia la prova gratuita",
  buy: "Prenota Pro",
  stripe: "Paga sulla pagina sicura di Stripe; l’Academy non vede mai la Sua carta.",
  yearThen: "Dura fino al {date}, poi continua ogni mese a {price}, disdicibile ogni mese. Può disdire fino al {date}.",
  yearNote: "Primo anno fisso, poi mensile a {price}, disdicibile ogni mese.",
  terminate: {
    cancelTitle: "Disdici i contratti qui",
    withdrawTitle: "Recedi dal contratto qui",
    kinds: {
      cancel: "Disdetta",
      withdraw: "Recesso",
    },
    cancelIntro:
      "Disdica il Suo abbonamento Pro. Subito dopo vedrà una pagina di conferma, e Le confermiamo la ricezione via e-mail.",
    withdrawIntro:
      "Entro 14 giorni dalla prenotazione può recedere dal contratto Pro senza indicarne i motivi. Pro termina subito e Le rimborsiamo quanto ha pagato.",
    contract: "Contratto",
    account: "Il tuo account",
    ticket: "Hai dubbi o non sai quale contratto hai?",
    openTicket: "Apri un ticket",
    contractLabel: "Di quale contratto si tratta?",
    contracts: {
      premium: "Academy Pro",
      organisation:
        "Un acquisto presso un'organizzazione: un corso, un abbonamento a un corso, una sessione dal vivo o mentoring",
      academy: "Un corso su richiesta o un pacchetto di punti di Academy",
    },
    reference: "Di quale contratto si tratta esattamente (facoltativo)",
    referenceHint:
      "L'organizzazione, il corso o il numero d'ordine. Inoltriamo la Sua dichiarazione al venditore del contratto.",
    cancelIntroOther:
      "Disdica un contratto. Subito dopo vedrà una pagina di conferma, e Le confermiamo la ricezione via e-mail.",
    withdrawIntroOther:
      "Entro 14 giorni dalla conclusione del contratto di norma può recedere senza indicarne i motivi. Per i contenuti digitali che ha accettato di ricevere subito, il diritto di recesso può essersi estinto. Inoltriamo la Sua dichiarazione al venditore del contratto.",
    type: "Tipo di disdetta",
    ordinary: "Disdetta ordinaria",
    extraordinary: "Disdetta per giusta causa (straordinaria)",
    when: "La disdetta ordinaria ha effetto alla prima data possibile: la fine del periodo pagato.",
    reasonRequired: "Motivo della disdetta straordinaria",
    reasonOptional: "Motivo (facoltativo)",
    next: "Continua",
    check: "Controlli la Sua dichiarazione",
    what: "Dichiarazione",
    who: "Nome ed email",
    whenLabel: "Decorrenza",
    next_possible: "alla prima data possibile",
    confirmCancel: "Disdici ora",
    confirmWithdraw: "Conferma il recesso",
    back: "Indietro",
    other: "Può anche disdire o recedere via email a {email}.",
    withdrawalInfo: "Diritto di recesso e modulo tipo",
    received: "Ricevuta il",
    endsOn: "Il periodo Pro termina il",
    endedOn: "L’abbonamento Pro è scaduto il",
    refund: "Rimborso",
    done: {
      cancelled: "Abbiamo ricevuto la Sua disdetta",
      withdrawn: "Abbiamo ricevuto il Suo recesso",
      already_ended: "Abbiamo ricevuto la Sua dichiarazione: il Suo abbonamento è già terminato",
      not_found: "Abbiamo ricevuto la Sua dichiarazione",
      late_withdrawal: "Abbiamo ricevuto il Suo recesso",
      received: "La tua richiesta è stata ricevuta",
    },
    review: "Il nostro team la esaminerà e Le risponderà via email.",
    mailed:
      "Abbiamo inviato questa conferma all’indirizzo email del Suo account. Può anche salvare o stampare questa pagina.",
    receivedHint:
      "Se l'indirizzo appartiene a un account presso di noi, Le abbiamo inviato lì la conferma; indica chi gestisce la Sua dichiarazione. Può anche salvare o stampare questa pagina come prova.",
    notFoundHint:
      "Non abbiamo trovato alcun contratto Pro attivo per questo indirizzo. Se ne ha uno, scriva a {email}. Può salvare o stampare questa pagina come prova.",
    print: "Salva o stampa",
  },
  aiFree:
    "Il compagno di apprendimento IA, le domande di esercitazione e la traduzione dei messaggi della comunità sono gratuiti per tutti, fino a {count} richieste di IA al giorno.",
  reworking:
    "Pro è in fase di revisione: funzioni per imparare in modo più organizzato e personale, come un planner, i Suoi documenti nel compagno, flashcard e statistiche personali. La avviseremo all’avvio.",
} satisfies Widen<typeof en>;
