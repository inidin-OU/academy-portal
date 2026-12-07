// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/course-lifecycle";
import type { Widen } from "../../types";

export default {
  part: "Stato",
  notYours:
    "Solo l’autore del corso o un amministratore dell’organizzazione può disattivarlo, archiviarlo o eliminarlo.",
  admin: {
    intro:
      "Tutti i corsi dell’organizzazione: disattivarli (pausa), archiviarli o eliminarli. I formatori lo fanno per i propri corsi nello studio dei corsi.",
    empty: "Ancora nessun corso.",
  },
  meta: {
    published: "Attivo",
    draft: "Bozza",
    deactivated: "Disattivato",
    archived: "Archiviato",
  },
  state: {
    active: "Il corso è attivo: nel catalogo come lo hai impostato e aperto a nuovi studenti.",
    draft: "Il corso è una bozza: lo vedono solo i formatori.",
    deactivated:
      "Disattivato dal {date}: fuori dal catalogo e dalle offerte, nessuno di nuovo può esservi assegnato o iscriversi. Chi è già dentro continua a studiare.",
    archived: "Archiviato: gli studenti non possono più aprirlo. Certificati, attestazioni e note restano.",
    moderation: "Archiviato da una decisione di moderazione: non può essere ripristinato.",
  },
  deactivate: {
    title: "Disattiva (metti in pausa)",
    text: "Il corso esce dal catalogo e dalle offerte; nessuno di nuovo può esservi assegnato, iscriversi o acquistarlo. Chi è già dentro continua a studiare. Puoi riattivarlo con un clic.",
    button: "Disattiva",
    confirm:
      "Disattivare «{title}»? Chi è già dentro continua a studiare; nessuno di nuovo entra finché non lo riattivi.",
    onlyPublished: "Solo un corso pubblicato può essere disattivato.",
  },
  reactivate: {
    title: "Riattiva",
    text: "Il corso è in pausa. Riattivato, è di nuovo aperto a nuovi studenti e torna nel catalogo se vi è elencato.",
    button: "Riattiva",
  },
  archive: {
    title: "Archivia",
    text: "Sposta il corso dall’elenco principale alla scheda «Archivio». Gli studenti non possono più aprirlo; certificati, attestazioni e note restano. Puoi ripristinarlo da lì.",
    button: "Archivia",
    confirmTitle: "Archiviare «{title}»?",
    confirmIntro: "Il corso passa all’archivio. Da lì puoi ripristinarlo in qualsiasi momento.",
    learners:
      "{count, plural, =0 {Nessuno sta studiando in questo corso.} one {# persona ha studiato in questo corso: non potrà più aprirlo.} other {# persone hanno studiato in questo corso: non potranno più aprirlo.}}",
  },
  unarchive: {
    title: "Ripristina dall’archivio",
    text: "Riporta il corso com’era prima: pubblicato o bozza, e ancora disattivato se lo era.",
    button: "Ripristina",
  },
  delete: {
    title: "Elimina",
    text: "Sposta il corso nel cestino: scompare subito per tutti. Puoi ripristinarlo dal cestino per 30 giorni (gli amministratori per 60); poi viene eliminato definitivamente con tutto il suo contenuto.",
    button: "Elimina corso",
    confirmTitle: "Eliminare «{title}»?",
    confirmIntro:
      "Il corso passa ora nel cestino. Quando viene eliminato definitivamente, ciò che è elencato a sinistra scompare; ciò che è elencato a destra resta.",
  },
  blocked: "Non è ancora possibile. Prima concludi questo:",
  blockers: {
    training: "Una formazione obbligatoria lo richiede (team)",
    program: "Un programma lo contiene",
    linked: "Altri corsi lo mostrano come approfondimento o scelta",
    offer: "Un’offerta del marketplace lo vende",
    live: "Ha sessioni dal vivo",
    pending_order: "Un acquisto non è ancora pagato",
  },
  goes: {
    title: "Cosa scompare",
    lessons: "{count, plural, one {# lezione} other {# lezioni}} con sezioni, approfondimenti e versioni",
    files: "{count, plural, one {# file o immagine} other {# file e immagini}}, la versione audio",
    learners: "Progressi, risposte e note di {count, plural, one {# persona} other {# persone}}",
    classes: "Assegnazioni a {count, plural, one {# classe} other {# classi}}, tutte le iscrizioni",
    versions: "{count, plural, one {# versione pubblicata} other {# versioni pubblicate}}",
  },
  stays: {
    title: "Cosa resta",
    trainingRecords:
      "{count, plural, one {# ciclo} other {# cicli}} di formazione obbligatoria con i relativi certificati (con il titolo del corso)",
    badges: "{count, plural, one {# badge ottenuto} other {# badge ottenuti}} dagli studenti",
    orders: "{count, plural, one {# acquisto} other {# acquisti}} con fatture (per la contabilità)",
  },
  archiveTab: {
    label: "Archivio",
    intro: "Corsi archiviati: gli studenti non possono aprirli. Ripristinane uno o eliminalo.",
    empty: "Nessun corso archiviato.",
    wasPublished: "Pubblicato il {date}",
    wasDraft: "Bozza",
    moderation: "Rimosso da una decisione di moderazione",
  },
} satisfies Widen<typeof en>;
