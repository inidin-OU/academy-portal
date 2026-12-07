// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/translate";
import type { Widen } from "../../types";

export default {
  pageSubtitle: "Traduca testi e documenti in altre lingue con DeepL.",
  title: "Traduci con DeepL",
  tabs: {
    text: "Testo",
    documents: "Documenti",
  },
  intro:
    "Incolli o scriva un testo e lo riceva in un’altra lingua. Vengono usati i caratteri DeepL della Sua organizzazione.",
  usage: "{used} di {limit} caratteri usati in questo periodo",
  source: "Da",
  detect: "Rileva lingua",
  target: "In",
  formality: "Registro",
  text: "Testo",
  result: "Traduzione",
  resultDetected: "Traduzione (da {language})",
  go: "Traduci",
  busy: "Traduzione…",
  markdown: "Mantieni il Markdown (codice, link)",
  count: "{count, plural, one {# carattere} other {# caratteri}}",
  notConnectedTitle: "DeepL non è ancora collegato",
  notConnected: "La Sua organizzazione non ha ancora collegato DeepL.",
  connect: "Collega DeepL",
  askAdmin: "Chiedi a un amministratore di collegare DeepL in Gestire → Integrazioni → IA.",
  formalities: {
    default: "Predefinito",
    more: "Formale (Lei)",
    less: "Informale (tu)",
  },
  lesson: {
    open: "Traduci…",
    title: "Traduci questa lezione con DeepL",
    mode: "Risultato",
    copy: "Come nuova lezione alla fine del modulo",
    replace: "Sostituisci il testo di questa lezione",
    hint: "Vengono tradotti testi, domande, opzioni di risposta e spiegazioni. Codice, test e risposte corrette restano invariati.",
    replaceConfirm:
      "Sostituire il testo di questa lezione con la traduzione? Le modifiche non salvate in questo modulo andranno perse.",
  },
  captions: {
    title: "Sottotitoli in altre lingue (DeepL)",
    noTranscript:
      "Questa registrazione non ha ancora una trascrizione. Aggiunga i sottotitoli o attenda l’elaborazione.",
    remove: "Rimuovi i sottotitoli in {language}",
    hint: "La trascrizione viene tradotta riga per riga e mantiene i tempi. Gli studenti scelgono la lingua nel player; è preselezionata per chi usa l’Academy in quella lingua.",
    go: "Traduci sottotitoli",
    again: "Traduci di nuovo",
    close: "Chiudi",
  },
  course: {
    title: "Traduci il corso",
    intro:
      "Crea una copia di questo corso in un’altra lingua come nuova bozza: titolo, descrizione, moduli, testi delle lezioni, domande dei quiz e spiegazioni. I video vengono copiati con i sottotitoli nella nuova lingua; le presentazioni vengono riutilizzate così come sono. La copia la rivede e la pubblica Lei.",
    go: "Copia in {language}",
    confirm:
      "Copiare l’intero corso in questa lingua con DeepL? Vengono usati i caratteri DeepL della Sua organizzazione.",
    open: "Apri la copia",
    statuses: {
      queued: "In attesa",
      running: "Traduzione in corso",
      done: "Pronto",
      failed: "Non riuscito",
    },
  },
  documents: {
    title: "Traduci documenti",
    intro:
      "DeepL traduce file PDF, Word, PowerPoint, Excel, di testo e HTML fino a 30 MB mantenendone l’impaginazione. I PDF tradotti si possono salvare come presentazione.",
    choose: "Scegli un file…",
    unsupported: "DeepL traduce file PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), di testo e HTML.",
    tooLarge: "I documenti possono pesare al massimo 30 MB.",
    remaining: "Circa {seconds} s rimanenti",
    billed: "{count} caratteri",
    download: "Scarica",
    asPresentation: "Salva come presentazione",
    presentationSaved: "Salvato come presentazione «{title}».",
    delete: "Elimina",
    deleteConfirm:
      "Eliminare “{name}”? Il documento può essere ripristinato dal cestino entro 30 giorni; gli amministratori hanno 60 giorni.",
    statuses: {
      translating: "Traduzione in corso",
      done: "Pronto",
      failed: "Non riuscito",
    },
  },
} satisfies Widen<typeof en>;
