// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/likeness";
import type { Widen } from "../../types";

export default {
  title: "Consenso delle persone raffigurate",
  intro:
    "Un avatar personale o una voce clonata rappresentano una persona reale. Qui registri il consenso della persona, indicando per quali avatar e voci e per quale scopo. Senza un consenso registrato, non è possibile utilizzare un avatar o una voce personali; se la persona revoca il consenso, lo revochi qui: avatar e voce vengono immediatamente bloccati.",
  howToRevoke:
    "Chi non ha un account può revocare il consenso tramite Lei, usando il modulo di contatto della piattaforma o inviando un'e-mail. Provveda a revocarlo qui non appena ne viene a conoscenza.",
  record: "Registra il consenso",
  subjectName: "Nome della persona",
  subjectEmail: "Il Suo indirizzo e-mail (facoltativo)",
  covers: "Il consenso riguarda",
  coversOptions: {
    avatar: "Volto e aspetto (avatar)",
    voice: "Voce",
    both: "Avatar e voce",
  },
  scope: "Cosa è stato concordato",
  scopeHint:
    "Esempio: video formativi dell’organizzazione, tutor dal vivo nel corso “Primo soccorso”, fino al 31/12/2027.",
  givenOn: "Data del consenso",
  evidenceNote: "Dove è conservata la prova (facoltativo)",
  evidenceHint: "Esempio: modulo firmato nel fascicolo personale.",
  items: "Avatar e voci di questa persona",
  itemsHint:
    "ID così come indicato dallo Studio o dal fornitore. Aggiungi ogni aspetto dell’avatar e ogni voce. Per una registrazione nella libreria multimediale il cui oratore è stato doppiato (traduzione, doppiaggio), seleziona «Libreria multimediale» e l’ID del video; per una voce salvata di Mistral, il relativo ID.",
  provider: "Fornitore",
  kind: "Tipo",
  kinds: {
    avatar: "Avatar",
    voice: "Voce",
  },
  externalId: "ID presso il fornitore",
  label: "Nome (facoltativo)",
  addItem: "Aggiungi un altro consenso",
  removeItem: "Elimina",
  confirm: "Confermo che la persona ha prestato il consenso e che la prova è conservata.",
  save: "Registra il consenso",
  saving: "Registrazione in corso…",
  saved: "Il consenso è stato registrato.",
  list: "Consensi registrati",
  none: "Nessun consenso è stato ancora registrato.",
  filter: {
    label: "Mostra",
    all: "Tutti i consensi",
    active: "Concessi",
    revoked: "Revocati",
    none: "Nessun consenso corrisponde al filtro.",
  },
  statusGiven: "Concesso",
  statusRevoked: "Revocato",
  recordedBy: "Registrato da {name} su {date}",
  recordedOn: "Registrazione del {date}",
  givenOnValue: "Concesso il {date}",
  revokedBy: "Revocato da {name} il {date}",
  revokedOn: "Revocato il {date}",
  reasonValue: "Motivo: {reason}",
  revoke: "Revoca",
  revokeReason: "Motivo e modalità di ricezione della revoca",
  revokeReasonHint: "Esempio: e-mail inviata dalla persona il 9 novembre 2026.",
  revokeConfirm: "Revoca",
  revokeCancel: "Annulla",
  revoked: "Il consenso è revocato e gli avatar/le voci collegati vengono disattivati.",
  revokedHidden:
    "Il consenso è revocato. Gli avatar e le voci collegati vengono disattivati e i video {count} presenti in libreria che mostrano la persona vengono nascosti agli studenti fino a quando non li eliminate o sostituite.",
  providers: {
    heygen: "HeyGen",
    synthesia: "Synthesia",
    liveavatar: "LiveAvatar",
    mistral: "Mistral (voce registrata)",
    library: "Libreria multimediale (registrazione)",
  },
  deleteAtProvider: "Elimina all’indirizzo {provider}",
  deleteAtProviderConfirm:
    "Vuoi eliminare anche «{name}» da {provider}? Non sarà più disponibile in quella posizione. La registrazione del consenso rimane come prova.",
  deleteAtProviderQueued: "Da cancellare all’indirizzo {provider}.",
  deleteAtProviderUnsupported:
    "{provider} non può cancellare questo dato tramite la propria API: esso rimane nel Suo account {provider} fino a quando non lo cancellerà da lì.",
  deletions: {
    title: "Eliminato dai fornitori",
    intro:
      "L'elemento viene rimosso anche da HeyGen, Synthesia, LiveAvatar e Mistral tramite la chiave della vostra organizzazione, nei limiti delle rispettive API. I tentativi falliti vengono ripetuti automaticamente; in seguito potete riprovare da qui.",
    none: "Nessun elemento è stato ancora eliminato dai fornitori.",
    retry: "Riprova",
    statuses: {
      queued: "In fase di eliminazione",
      done: "Eliminato",
      failed: "Non riuscito",
      not_supported: "Elimina l’elemento dal tuo account",
    },
    kinds: {
      video: "Video",
      translation: "Traduzione",
      dubbing: "Doppiaggio",
      asset: "File caricato",
      avatar: "Avatar",
      voice: "Voce",
      context: "Contesto dell’avatar in tempo reale",
    },
    reasons: {
      video_deleted: "Video eliminato",
      presentation_deleted: "Presentazione eliminata",
      live_tutor_off: "Tutor in diretta disattivato",
      likeness_deleted: "Avatar o voce eliminati",
      person_erased: "Immagine della persona rimossa",
      organisation_erased: "Organizzazione eliminata",
      avatar_context_unused: "Non più necessario: l’avatar in diretta passa attraverso i nostri server",
    },
    notSupportedHint:
      "{provider} non supporta l'eliminazione tramite API. Eliminare l'elemento dal Suo account {provider}.",
    errors: {
      not_connected: "{provider} non è più connesso. Lo colleghi di nuovo da questa pagina e riprovi.",
      key_refused: "{provider} non accetta più la chiave salvata. Salvi una nuova chiave in questa pagina e riprovi.",
      not_deletable:
        "{provider} non è in grado di eliminare questo elemento tramite la propria API. Lo elimini dal Suo account {provider}.",
      provider_refused: "{provider} ha rifiutato la cancellazione.",
      detail: "Risposta da {provider}: {detail}",
    },
  },
  missing: "Nessun consenso registrato",
  blockedRevoked: "Consenso revocato",
  blockedHint: "L’amministratore registra il consenso in Gestire → Integrazioni → IA.",
} satisfies Widen<typeof en>;
