// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/whiteboard";
import type { Widen } from "../../types";

export default {
  title: "Lavagna",
  subtitle:
    "Disegni a mano idee, diagrammi e spiegazioni – per preparare le lezioni o per disegnare dal vivo mentre insegna. Tutti i formatori della Sua organizzazione vedono le lavagne; se ne aggiunge una a un corso, gli studenti del corso la vedono lì, senza poterla modificare.",
  onlyTeachers: "Solo i formatori possono usare le lavagne.",
  create: {
    title: "Nuova lavagna",
    name: "Nome",
    placeholder: "ad es. Topologia di rete",
    submit: "Crea e disegna",
    creating: "Creazione…",
  },
  empty: "Ancora nessuna lavagna. Dia un nome alla prima e inizi a disegnare.",
  elements: "{count, plural, =0 {Vuota} one {# elemento} other {# elementi}}",
  updated: "modificata {date}",
  by: "di {name}",
  rename: "Rinomina",
  renameLabel: "Nome della lavagna",
  delete: "Elimina",
  deleteConfirm: "Eliminare «{title}»? Può ripristinarlo dal cestino entro 30 giorni.",
  usedIn:
    "{count, plural, =0 {Non ancora usata in un corso} one {Usata in # elemento del corso} other {Usata in # elementi del corso}}",
  inUse: "La rimuova dal corso prima di eliminarla.",
  fullscreen: {
    page: "Riempi la finestra",
    pageExit: "Torna alla pagina",
    enter: "Schermo intero",
    exit: "Esci da schermo intero",
  },
  picker: {
    label: "Lavagna",
    choose: "Scegli una lavagna",
    none: "Ancora nessuna lavagna. Ne crei prima una in Insegnare → Lavagna.",
    open: "Apri le lavagne",
    edit: "Modifica la lavagna",
  },
  editor: {
    back: "← Tutte le lavagne",
    loading: "Caricamento della lavagna…",
    saving: "Salvataggio…",
    saved: "Salvato",
    unsaved: "Modifiche non ancora salvate",
    failed: "Salvataggio non riuscito. Verrà ritentato alla prossima modifica.",
    welcome: "Disegni, scriva, abbozzi: tutto viene salvato man mano.",
  },
} satisfies Widen<typeof en>;
