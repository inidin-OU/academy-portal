// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/course-audio";
import type { Widen } from "../../types";

export default {
  title: "Ascolta",
  meta: "{count} episodi, anche senza schermo",
  aiVoices: "Voci IA",
  style: "Versione",
  styles: {
    narrated: "Versione audio",
    dialog: "Conversazione a due voci",
    read: "Lettura ad alta voce",
  },
  readInstead:
    "Questa lezione viene letta così com’è: il copione per l’ascolto non ha superato il controllo che verifica che riporti esclusivamente ciò che dice la lezione.",
  questions: "Ripasso: sì o no?",
  yes: "Sì",
  no: "No",
  right: "Corretto.",
  notQuite: "Non proprio: riascolta.",
  transcript: "Trascrizione",
  heard: "ascoltato",
  hint: "La riproduzione continua a schermo bloccato; cuffie e schermata di blocco avviano, mettono in pausa e saltano. Nell’app anche offline. Ascoltata fino alla fine, una lezione conta come completata.",
  download: "Scarica tutti gli episodi (ZIP)",
  switchTitle: "Versione audio per chi impara",
  switchHint: "Creata con l’IA della tua organizzazione, per tutti nel corso",
  make: "Crea",
  status: {
    ordered: "in preparazione",
    ready: "pronta",
    failed: "non riuscita",
  },
} satisfies Widen<typeof en>;
