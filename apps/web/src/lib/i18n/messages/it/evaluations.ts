// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/evaluations";
import type { Widen } from "../../types";

export default {
  title: "Valutazione dei corsi",
  answer: "Rispondi",
  questionCount: "{count, plural, other {# domande} one {# domanda}}",
  noForms: "Non ci sono ancora questionari.",
  noRounds: "Non ci sono ancora cicli.",
  noResults:
    "Apri i risultati di un ciclo chiuso nella sezione «Cicli» oppure confronta i cicli di un unico questionario qui sopra.",
  closed: "Chiuso",
  answersCount: "{count, plural, other {# risposte} one {# risposta}}",
  intro: "Dia un riscontro dopo la formazione. I formatori usano i questionari per migliorare corsi e sessioni.",
  mine: "I Suoi inviti",
  none: "Non ha questionari in attesa.",
  privacy:
    "Le risposte sono conservate senza collegamento al Suo account. I risultati compaiono solo dopo la chiusura della campagna e se hanno risposto almeno {count} persone. Le risposte inviate non possono essere modificate né individuate per eliminarle.",
  textHint: "Facoltativo. Non inserisca nomi o dettagli che permettano di identificare Lei o un’altra persona.",
  scaleHint: "1 = valutazione minima, 5 = valutazione massima.",
  choose: "Scegli…",
  submit: "Invia un riscontro anonimo",
  forms: "Questionari riutilizzabili",
  versionHint: "Le modifiche creano una nuova versione. Le campagne esistenti mantengono le domande originali.",
  version: "Versione {version}",
  revise: "Modifica una nuova versione",
  formTitle: "Titolo del questionario",
  question: "Domanda {index}",
  kind: "Tipo di risposta",
  scale: "Scala 1–5",
  text: "Testo libero",
  remove: "Rimuovi",
  add: "Aggiungi domanda",
  saveVersion: "Salva nuova versione",
  createForm: "Crea questionario",
  cancel: "Annulla",
  saved: "Salvato.",
  openRound: "Apri campagna di valutazione",
  roundHint:
    "Gli inviti appaiono nel portale dopo nuovi completamenti o presenze confermate. Quelli precedenti sono esclusi. Una risposta per persona e campagna. La soglia resta fissa.",
  target: "Destinazione",
  course: "Corso",
  session: "Sessione",
  minimum: "Numero minimo di risposte (almeno 5)",
  rounds: "Campagne di valutazione",
  open: "Aperta",
  results: "Risultati",
  closeWarning:
    "La chiusura è definitiva. Non saranno accettate altre risposte. Se la soglia non viene raggiunta, i risultati restano nascosti.",
  confirmClose: "Chiudi definitivamente",
  close: "Chiudi campagna",
  compare: "Confronta campagne",
  compareHint:
    "Confronti fino a 20 campagne chiuse recenti con la stessa versione del questionario. Le date di apertura e chiusura definiscono i periodi confrontati.",
  period: "Periodo",
  responses: "Risposte",
  insufficient: "Risposte insufficienti",
  ready: "Disponibile",
  textHidden: "Risposte non vuote insufficienti per mostrare questa domanda a testo libero.",
  truncated: "Sono mostrati solo i primi 200 commenti in ordine alfabetico.",
  pending:
    "{count, plural, one {# questionario attende il Suo riscontro} other {# questionari attendono il Suo riscontro}}",
} satisfies Widen<typeof en>;
