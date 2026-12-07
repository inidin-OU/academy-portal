// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/likeness";
import type { Widen } from "../../types";

export default {
  title: "Consentement des personnes apparaissant sur les images",
  intro:
    "Un avatar personnalisé ou une voix clonée représente une personne réelle. Indiquez ici que la personne a donné son accord, pour quels avatars et quelles voix, et à quelles fins. Sans consentement enregistré, un avatar personnalisé ou une voix ne peut pas être utilisé ; si la personne retire son consentement, révoquez-le ici : l’avatar et la voix sont immédiatement bloqués.",
  howToRevoke:
    "Les personnes sans compte peuvent révoquer leur consentement par votre intermédiaire, via le formulaire de contact de la plateforme ou par e-mail. Veuillez le révoquer ici dès que vous en avez connaissance.",
  record: "Enregistrer le consentement",
  subjectName: "Nom de la personne concernée",
  subjectEmail: "Adresse e-mail (facultatif)",
  covers: "Consentement pour",
  coversOptions: {
    avatar: "Visage et apparence (avatar)",
    voice: "Voix",
    both: "Avatar et voix",
  },
  scope: "Ce à quoi la personne a consenti",
  scopeHint:
    "Par exemple : vidéos de formation de l’organisation, le formateur en direct dans le cours « Premiers secours », jusqu’à fin 2027.",
  givenOn: "Date du consentement",
  evidenceNote: "Lieu de conservation de la preuve (facultatif)",
  evidenceHint: "Exemple : formulaire signé dans le dossier personnel.",
  items: "Avatars et voix de cette personne",
  itemsHint:
    "Indiquez l’identifiant fourni par le studio ou le prestataire. Ajoutez chaque apparence de l’avatar et chaque voix. Pour un enregistrement de la médiathèque avec voix off doublée (traduction, doublage), sélectionnez « Médiathèque » puis l’identifiant de la vidéo ; pour une voix enregistrée de Mistral, saisissez son identifiant.",
  provider: "Fournisseur",
  kind: "Type",
  kinds: {
    avatar: "Avatar",
    voice: "Voix",
  },
  externalId: "Identifiant chez le prestataire",
  label: "Nom (facultatif)",
  addItem: "Ajouter un autre",
  removeItem: "Supprimer",
  confirm: "Je confirme que la personne représentée a donné son consentement et que la preuve est conservée.",
  save: "Enregistrer le consentement",
  saving: "Enregistrement…",
  saved: "Le consentement est enregistré.",
  list: "Consentements enregistrés",
  none: "Aucun consentement n’a encore été enregistré.",
  filter: {
    label: "Afficher",
    all: "Tous les consentements",
    active: "Accordés",
    revoked: "Révoqué",
    none: "Aucun consentement ne correspond au filtre.",
  },
  statusGiven: "Donné",
  statusRevoked: "Révoqué",
  recordedBy: "Enregistré par {name} le {date}",
  recordedOn: "Enregistré le {date}",
  givenOnValue: "Donné le {date}",
  revokedBy: "Révoqué par {name} le {date}",
  revokedOn: "Révoqué le {date}",
  reasonValue: "Motif : {reason}",
  revoke: "Révoquer",
  revokeReason: "Motif et modalités de la révocation",
  revokeReasonHint: "Par exemple : e-mail de la personne daté du 9 novembre 2026.",
  revokeConfirm: "Révoquer",
  revokeCancel: "Annuler",
  revoked: "Le consentement est révoqué. Ses avatars et ses voix sont alors bloqués.",
  revokedHidden:
    "Le consentement est révoqué. Ses avatars et ses voix sont alors bloqués, et les vidéos {count} de la bibliothèque qui le montrent sont masquées aux apprenants jusqu’à ce que vous les supprimiez ou les remplaciez.",
  providers: {
    heygen: "HeyGen",
    synthesia: "Synthesia",
    liveavatar: "LiveAvatar",
    mistral: "Mistral (voix enregistrée)",
    library: "Médiathèque (enregistrement)",
  },
  deleteAtProvider: "Supprimer à {provider}",
  deleteAtProviderConfirm:
    "Faut-il également supprimer « {name} » à l’emplacement {provider} ? Il ne pourra plus être utilisé à cet endroit par la suite. L’enregistrement du consentement reste en place à titre de preuve.",
  deleteAtProviderQueued: "À supprimer à l’adresse {provider}.",
  deleteAtProviderUnsupported:
    "{provider} ne peut pas supprimer ces données via son API : elles restent dans votre compte {provider} jusqu’à ce que vous les supprimiez vous-même.",
  deletions: {
    title: "Supprimé chez les fournisseurs",
    intro:
      "Les éléments supprimés ici sont également effacés sur HeyGen, Synthesia, LiveAvatar et Mistral, à l’aide de la clé propre à votre organisation, dans la mesure où leur API le permet. Les suppressions ayant échoué sont automatiquement réessayées ; vous pouvez ensuite les retenter ici.",
    none: "Rien n’a encore été supprimé chez les fournisseurs.",
    retry: "Réessayez",
    statuses: {
      queued: "En cours de suppression",
      done: "Supprimé",
      failed: "Échec",
      not_supported: "Supprimez-le dans votre compte ici",
    },
    kinds: {
      video: "Vidéo",
      translation: "Traduction",
      dubbing: "Doublage",
      asset: "Fichier téléchargé",
      avatar: "Avatar",
      voice: "Voix",
      context: "Contexte de l’avatar en direct",
    },
    reasons: {
      video_deleted: "Vidéo supprimée",
      presentation_deleted: "Présentation supprimée",
      live_tutor_off: "Tuteur en direct désactivé",
      likeness_deleted: "Avatar ou voix supprimé(e)",
      person_erased: "Personne à l’image supprimée",
      organisation_erased: "Organisation supprimée",
      avatar_context_unused: "Plus nécessaire : l’avatar en direct transite par nos serveurs",
    },
    notSupportedHint:
      "{provider} ne permet pas de supprimer cet élément via son API. Supprimez-le directement dans votre compte {provider}.",
    errors: {
      not_connected: "{provider} n'est plus connecté. Reconnectez-le sur cette page, puis réessayez.",
      key_refused:
        "{provider} n'accepte plus la clé enregistrée. Enregistrez une nouvelle clé sur cette page, puis réessayez.",
      not_deletable:
        "{provider} ne peut pas supprimer cet élément via son API. Supprimez-le dans votre compte {provider}.",
      provider_refused: "{provider} a refusé la suppression.",
      detail: "Réponse de {provider} : {detail}",
    },
  },
  missing: "Aucun consentement enregistré",
  blockedRevoked: "Consentement révoqué",
  blockedHint: "L’administrateur enregistre le consentement sous Gérer → Intégrations → IA.",
} satisfies Widen<typeof en>;
