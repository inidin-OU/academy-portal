// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/home";
import type { Widen } from "../../types";

export default {
  welcome: "Le diamo il benvenuto, {name}",
  welcomeBack: "Le diamo il bentornato, {name}",
  subtitle: "Riprenda da dove aveva lasciato o inizi qualcosa di nuovo.",
  continueTitle: "Continua a imparare",
  continue: "Continua",
  start: "Inizia",
  review: "Ripassa",
  percentDone: "{percent}% completato",
  completed: "Completato",
  notStarted: "Non ancora iniziato",
  coursesTitle: "I Suoi corsi",
  stats: {
    lessonsDone: "Lezioni completate",
    inProgress: "Corsi avviati",
    coursesDone: "Corsi completati",
  },
  noCoursesLearner:
    "Non ci sono ancora corsi per Lei. Quando la Sua organizzazione ne pubblicherà uno, lo troverà qui.",
  noCoursesStaff: "Nessun corso pubblicato. Ne crei uno in «Insegna».",
  due: "Scade il {date}",
  overdue: "In ritardo · {date}",
  setup: {
    title: "Per iniziare",
    subtitle: "Pochi passaggi per configurare la Sua academy.",
    progress: "{done} di {total} completati",
    hide: "Nascondi",
    createCourse: "Crea il primo corso",
    createCourseHint: "Gli dia un titolo e una breve descrizione.",
    addContent: "Aggiungi lezioni",
    addContentHint: "Letture, video, quiz o esercizi.",
    publish: "Pubblica il corso",
    publishHint: "Gli studenti vedono solo i corsi pubblicati.",
    invite: "Invita persone",
    inviteHint: "Invii inviti via email ai Suoi studenti e colleghi.",
    live: "Pianifica una sessione dal vivo",
    liveHint: "Facoltativo: incontri i Suoi studenti online.",
    go: "Vai",
    allDone: "Tutto pronto! La Sua academy è pronta.",
  },
  badges: {
    title: "I miei badge",
    empty: "Completi un corso per ottenere un badge da condividere.",
    revoked: "ritirato",
    download: "Scarica i miei dati",
  },
  activity: {
    title: "Novità",
    empty: "Ancora niente. Qui compariranno nuovi corsi, sessioni e membri.",
    course: {
      published: "Nuovo corso: {title}",
    },
    session: {
      scheduled: "Sessione dal vivo in programma: {title}",
      started: "Ora in diretta: {title}",
    },
    user: {
      created: "Nuovo membro: {role}",
    },
    roles: {
      owner: "proprietario",
      admin: "amministratore",
      instructor: "docente",
      learner: "studente",
      org_admin: "amministratore",
      trainer: "formatore",
      mentor: "mentore",
      mentee: "mentee",
      student: "studente",
    },
  },
  todo: {
    evaluations: "È richiesto il Suo parere",
    giveFeedback: "Lascia un riscontro",
  },
  messages: {
    unread: "{count, plural, one {# nuovo messaggio} other {# nuovi messaggi}}",
    open: "Apri i messaggi",
  },
  news: {
    title: "Novità per Lei",
    markAllRead: "Segna tutto come letto",
    unread: "Nuovo:",
    graded: "La Sua consegna «{title}» è stata valutata",
    labGraded: "Il Suo compito di laboratorio «{title}» è stato valutato",
    labMoved: "«{title}» è ora disponibile nella versione più recente del proprio ambiente di laboratorio",
    labSecurity: "La Sua immagine di laboratorio «{title}» ha un nuovo rilievo di sicurezza alto o critico",
    verdict: {
      passed: "Superato",
      failed: "Non superato",
      returned: "Restituito per modifiche",
    },
  },
  team: {
    behind: "{count, plural, one {# persona è} other {# persone sono}} in ritardo con le formazioni obbligatorie.",
    fine: "Tutto il Suo team è in regola con le formazioni obbligatorie.",
    open: "Apri il mio team",
  },
  trainings: {
    title: "Le mie formazioni obbligatorie",
    state: {
      done: "Fatta",
      open: "Da fare",
      overdue: "In ritardo",
    },
    dueOn: "scade il {date}",
    validUntil: "valida fino al {date}",
  },
} satisfies Widen<typeof en>;
