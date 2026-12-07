// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/trash";
import type { Widen } from "../../types";

export default {
  title: "Prügikast",
  intro:
    "Siia satub see, mida kustutate. 30 päevaks. Võite taastada või lõplikult kustutada; 30 päeva pärast kaob see prügikastist.",
  adminIntro:
    "Keegi kustutas organisatsiooni sisu, mis ootab siin 60 päeva. Saate selle taastada või lõplikult kustutada; 60 päeva möödudes kustutatakse see lõplikult koos failide ja teenusepakkujate juures olevate koopiatega.",
  personalHint:
    "Teie märkmed, dokumendid, õppekaartide komplektid, postitused, Creative Spacei kavandid, laboriprojektid, Git-hoidlad ja see, mida olete mentorluskeskkonnas kustutanud, asuvad ainult teie prügikastis. Kontod ei satu kunagi prügikasti: konto kustutamine jõustub kohe.",
  empty: "Prügikast on tühi.",
  what: "Mis",
  deletedBy: "Kustutas",
  deletedAt: "Kustutatud",
  left: "Jäänud aeg",
  daysLeft: "{count, plural, =0 {Viimane päev} one {# päev} other {# päeva}}",
  you: "Sina",
  unknown: "Tundmatu",
  restore: "Taasta",
  deleteNow: "Kustuta kohe",
  restored: "„{title}“ on tagasi oma endises asukohas.",
  deleted: "„{title}“ on lõplikult kustutatud.",
  confirmDelete: "Kas soovite „{title}“ nüüd lõplikult kustutada? Hiljem seda enam taastada ei saa.",
  untitled: "Pealkirjata",
  organisationScope: "Organisatsioon",
  personalScope: "Ainult teie omad",
  kinds: {
    presentation: "Esitlus",
    video: "Salvestus",
    whiteboard: "Tahvel",
    diagram: "Diagramm",
    question_bank: "Küsimuste pank",
    slide_design: "Slaidid",
    note: "Märkus",
    pro_document: "Dokumendid",
    pro_deck: "Mälukaartide komplekt",
    community_post: "Postitus",
    learning_object: "Tund",
    course_module: "Kursuse osa",
    course_file: "Kursuse materjal",
    collab_doc: "Jagatud dokument",
    mentoring_file: "Mentorlusfail",
    live_file: "Reaalajasessiooni fail",
    translation_document: "Tõlgitud dokument",
    lab_project: "Laboriprojekt",
    git_repo: "Git-hoidla",
    creative_draft: "Creative Space eelnäidis",
    course: "Kursus",
  },
} satisfies Widen<typeof en>;
