// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/age";
import type { Widen } from "../../types";

export default {
  groups: {
    under_6: "Sotto i 6 anni",
    "6_9": "6–9",
    "10_13": "10–13",
    "14_15": "14–15",
    "16_17": "16–17",
    "18_plus": "18 e oltre",
  },
  engagement: {
    employee: "Dipendente",
    apprentice: "Apprendista",
    dual_student: "Studente duale",
    working_student: "Studente lavoratore",
    intern: "Tirocinante",
    pupil_internship: "Stage scolastico",
    trainee: "Trainee",
    temporary: "Lavoro occasionale / minijob",
    external: "Esterno (freelance, somministrato, fornitore)",
    manager: "Responsabile",
    other: "Altro",
  },
  kinds: {
    business: "Azienda",
    university: "Università",
    nonprofit: "Organizzazione non profit",
    school: "Scuola",
    kindergarten: "Scuola dell’infanzia",
  },
  kindLabel: "Tipo di organizzazione",
  kindHint:
    "Le organizzazioni di tipo azienda formano dipendenti e apprendisti od offrono formazione. Seguiranno scuole, università e altri tipi.",
  adult: "Ho almeno 18 anni.",
  ownerAdult: "Ho almeno 18 anni.",
  fields: {
    age: "Fascia d’età",
    ageHint: "Si conserva solo la fascia, mai la data di nascita.",
    engagement: "Posizione",
    choose: "Scelga",
  },
  gate: {
    title: "Prima una breve domanda",
    intro:
      "La Sua fascia d’età e la Sua posizione nell’organizzazione stabiliscono quali funzioni di IA Le sono disponibili e come funzionano. Fino ad allora le funzioni di IA restano chiuse; tutto il resto funziona come sempre.",
    introPlatform:
      "Per ora la piattaforma è aperta agli adulti. Confermi la Sua età per iniziare i corsi e usare le funzioni di IA.",
    preset: "La Sua organizzazione ha impostato la Sua posizione.",
    why: "Le persone sotto i 18 anni hanno una protezione particolare.",
    save: "Salva",
    saving: "Salvataggio…",
  },
  profile: {
    managed: "La Sua organizzazione gestisce questo dato; si rivolga a essa se qualcosa non è corretto.",
    self: "L’ha confermato Lei.",
    conflict:
      "Quanto ha indicato differisce da quanto impostato dalla Sua organizzazione; fino al chiarimento vale la fascia più giovane.",
  },
  people: {
    age: "Età e posizione",
    unknown: "Età sconosciuta",
    conflict: "diverso",
    conflictHint:
      "La persona ha indicato un’altra fascia d’età. Vale la più giovane finché Lei non chiarisce la situazione.",
    save: "Salva età e posizione",
    external: "Gli studenti senza organizzazione indicano l’età da sé.",
  },
  import: {
    ageGroup: "L’organizzazione non può avere questa fascia d’età (14_15, 16_17, 18_plus).",
    status: "Posizione sconosciuta (per esempio employee, apprentice, working_student).",
    minor: "sotto i 18",
    columns: "Colonne facoltative: fascia d’età (14_15, 16_17, 18_plus) e posizione (employee, apprentice, …).",
  },
  rules: {
    status: "Posizione",
  },
  minors: {
    title: "Minorenni in formazione",
    hint: "Le persone sotto i 18 anni (apprendisti, studenti duali, tirocini) possono usare le funzioni di IA pensate per loro, con una protezione particolare: ogni frase viene verificata prima di essere mostrata o letta, niente conversazione voce a voce, niente registrazioni se non lo scelgono, le conversazioni vengono eliminate dopo 90 giorni e il compagno di apprendimento annota solo ciò che imparano. Gli altri strumenti di IA restano chiusi per loro.",
    count: "Persone sotto i 18 anni qui: {count}",
    off: "Disattivato: i minorenni hanno i corsi, ma non le funzioni di IA.",
    lawful: "Impieghiamo queste persone legalmente e rispettiamo la normativa sul lavoro minorile del nostro paese.",
    provider: "I nostri fornitori di IA consentono l’uso a persone sotto i 18 anni.",
    contact: "Persona di riferimento per i minorenni",
    contactHint:
      "Ad esempio il responsabile della formazione o le risorse umane, con indirizzo email. Il compagno di apprendimento indica questa persona quando un giovane ha bisogno di aiuto al di fuori dell’apprendimento.",
    switchOn: "Aprire le funzioni di IA ai minorenni",
    switchOff: "Richiuderle",
    on: "Aperto ai minorenni dal {when}.",
    rules: "La loro protezione vale in ogni funzione di IA che possono usare.",
    assessmentTitle: "Verifica del livello e attestazioni di apprendimento per minorenni",
    assessmentHint:
      "Disattivato per impostazione predefinita. Lo attivi solo dopo che la Sua organizzazione lo ha verificato (regolamento UE sull’IA, protezione dei dati) e può assumersene la responsabilità.",
    assessmentCheck:
      "La nostra organizzazione ha esaminato la verifica del livello e le attestazioni di apprendimento per i minorenni e se ne assume la responsabilità.",
    assessmentSwitchOn: "Attiva",
    assessmentOff: "Disattiva",
    assessmentOn: "Attivo dal {when}.",
    assessmentLocked: "La piattaforma al momento non lo consente.",
  },
} satisfies Widen<typeof en>;
