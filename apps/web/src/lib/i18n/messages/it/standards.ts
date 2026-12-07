// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/standards";
import type { Widen } from "../../types";

export default {
  format: "Formato del contenuto",
  importHint:
    "Carichi uno ZIP cmi5 (cmi5.xml), uno ZIP Tin Can/xAPI (tincan.xml) o un file H5P completo delle relative librerie. La sostituzione di un pacchetto crea nuovi contenuti; i progressi dei pacchetti precedenti restano nella cronologia.",
  importPackage: "Importa pacchetto",
  packageHint:
    "Completi tutte le unità. Il contenuto salva i progressi e comunica il completamento. Usi «Avvia o riprendi» per riprendere o cambiare l’unità selezionata.",
  unit: "Unità",
  startPackage: "Avvia o riprendi",
  intro:
    "Colleghi uno strumento didattico esterno tramite LTI 1.3. I risultati vengono collegati alla versione del corso avviata.",
  tool: "Strumento didattico",
  disabled: "Disattivato",
  target: "Indirizzo di destinazione registrato",
  threshold: "Risultato richiesto (%)",
  custom: "Parametri aggiuntivi (JSON)",
  save: "Salva collegamento",
  manage: "Gestisci strumenti LTI",
  registration:
    "Registri questi indirizzi della piattaforma presso il fornitore. Importi solo il suo set di chiavi pubbliche RSA, mai una chiave privata. L’ID dello strumento è sia l’ID client sia l’ID di distribuzione.",
  name: "Nome",
  login: "Indirizzo di avvio OIDC",
  redirects: "Indirizzi di ritorno e destinazione consentiti (uno per riga)",
  keys: "Chiavi pubbliche RSA (JWKS JSON)",
  register: "Registra strumento",
  disable: "Disattiva strumento",
  enable: "Attiva strumento",
  rotate: "Sostituisci chiavi pubbliche",
  saved: "Salvato.",
  startHint:
    "Il fornitore esterno riceve un identificativo pseudonimo e il contesto di questo corso. I risultati vengono restituiti automaticamente. Torni qui al termine.",
  prepare: "Prepara avvio",
  open: "Apri strumento",
  refresh: "Aggiorna progressi",
  saveFirst: "Salvi prima l’elemento di apprendimento, poi ne configuri il contenuto.",
} satisfies Widen<typeof en>;
