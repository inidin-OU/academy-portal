// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/trash";
import type { Widen } from "../../types";

export default {
  title: "Cestino",
  intro:
    "I contenuti eliminati rimangono qui per 30 giorni. Puoi ripristinarli o eliminarli definitivamente; dopo 30 giorni verranno rimossi dal Cestino.",
  adminIntro:
    "Il contenuto eliminato da un'organizzazione rimane qui per 60 giorni. Puoi ripristinarlo o eliminarlo definitivamente; dopo 60 giorni verrà eliminato in modo permanente, insieme ai file e alle copie presso i provider.",
  personalHint:
    "Le tue note, i documenti, i mazzi di schede, i post, le bozze di Creative Space, i progetti di laboratorio, i repository Git e gli elementi eliminati in uno spazio di lavoro di mentoring finiscono solo nel tuo cestino. Gli account non vengono mai messi nel cestino: la loro eliminazione ha effetto immediato.",
  empty: "Il cestino è vuoto.",
  what: "Cosa",
  deletedBy: "Eliminato da",
  deletedAt: "Eliminato",
  left: "Tempo rimanente",
  daysLeft: "{count, plural, =0 {Ultimo giorno} other {# giorni} one {# giorno}}",
  you: "Tu",
  unknown: "Sconosciuto",
  restore: "Ripristina",
  deleteNow: "Elimina ora",
  restored: "«{title}» è tornato al suo posto.",
  deleted: "“{title}” è stato eliminato definitivamente.",
  confirmDelete: "Eliminare definitivamente “{title}” adesso? Non potrà essere ripristinato in seguito.",
  untitled: "Senza titolo",
  organisationScope: "Organizzazione",
  personalScope: "Solo i tuoi",
  kinds: {
    presentation: "Presentazione",
    video: "Registrazione",
    whiteboard: "Lavagna",
    diagram: "Diagramma",
    question_bank: "Banca delle domande",
    slide_design: "Progettazione delle diapositive",
    note: "Nota",
    pro_document: "Documento",
    pro_deck: "Mazzo di flashcard",
    community_post: "Post",
    learning_object: "Lezione",
    course_module: "Sezione del corso",
    course_file: "Dispensa del corso",
    collab_doc: "Documento condiviso",
    mentoring_file: "File di mentoring",
    live_file: "File della sessione dal vivo",
    translation_document: "Documento tradotto",
    lab_project: "Progetto di laboratorio",
    git_repo: "Repository Git",
    creative_draft: "Bozza di Creative Space",
    course: "Corso",
  },
} satisfies Widen<typeof en>;
