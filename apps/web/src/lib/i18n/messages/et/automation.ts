// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/automation";
import type { Widen } from "../../types";

export default {
  docs: "Ava API dokumentatsioon",
  failed: "Toiming ebaõnnestus. Kontrollige sisestatud andmeid, õigusi ja ühendust.",
  secretOnce: "See saladus kuvatakse ainult üks kord. Hoidke seda turvaliselt.",
  clientId: "Kliendi ID",
  tokenUrl: "Tokeni lõpp-punkt",
  savedSecret: "Salvestatud turvaliselt",
  name: "Nimi",
  clients: "Masinajuurdepääs",
  clientsInfo:
    "Inimestest sõltumatu, selgesõnaliselt valitud õigustega. Juurdepääsutokenid kehtivad 15 minutit; tühistamine jõustub kohe.",
  scopes: "Õigused",
  addClient: "Loo masinajuurdepääs",
  revoke: "Tühista",
  revokeConfirm: "Kas tühistada kohe see masinaidentiteet ja kõik selle tokenid?",
  scopeLabels: {
    people_read: "Inimeste vaatamine",
    people_write: "Inimeste loomine ja nende töösuhte väljade muutmine",
    courses_read: "Kursuste vaatamine",
    enrollments_write: "Inimeste registreerimine kursustele",
    training_read: "Koolitusvoorude vaatamine",
    certificates_read: "Sertifikaatide vaatamine",
    teams_read: "Meeskondade vaatamine",
    teams_write: "Meeskonnaliikmete lisamine ja eemaldamine",
    webhooks_read: "Veebihookide vaatamine",
    webhooks_write: "Veebihookide haldamine",
    classes_read: "Klasside vaatamine",
    classes_write: "Klasside loomine ja nende liikmete määramine",
    programs_read: "Programmide vaatamine",
    requirements_read: "Kohustuslike koolituste vaatamine",
    requirements_write: "Meeskondadele kohustuslike koolituste määramine",
    live_read: "Otsetundide vaatamine",
    live_write: "Inimeste registreerimine otsetundidesse",
    mentoring_write: "Mentorite ja juhendatavate paaridesse määramine",
    "course-runs_read": "Kursusetehase käivituste vaatamine",
    "course-runs_write": "Kursuste koostamise tellimine (eelarve piires)",
    courses_write: "Kursuste otsimine ja loomine",
  },
} satisfies Widen<typeof en>;
