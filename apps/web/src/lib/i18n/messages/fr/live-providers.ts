// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/live-providers";
import type { Widen } from "../../types";

export default {
  title: "Approbation des prestataires de sessions en direct",
  intro:
    "En mode direct, le prestataire écoute la personne en temps réel. La connexion passe par nos serveurs, donc il ne voit pas son adresse IP. Le mode direct avec le compte prestataire de votre organisation n’est activé que lorsque vous avez enregistré ici la base juridique, le contrat de sous-traitance et la base de transfert. Jusqu’à ce moment, il reste inaccessible à vos collaborateurs.",
  platformNote:
    "Les modes en direct sur l’IA de la plateforme (destinés aux apprenants de la plateforme) sont approuvés par l’équipe de la plateforme.",
  modes: {
    live_conversation: "Conversation en direct",
    live_transcription: "Reconnaissance en temps réel",
    live_tutor: "Tuteur en direct",
    presenter: "Présentateur",
  },
  modeHints: {
    live_conversation:
      "Fonction « parole à parole » dans l’application d’accompagnement et le programme d’apprentissage des langues (Realtime d’OpenAI).",
    live_transcription: "Le texte s’affiche lorsque la personne parle en mode conversation (Mistral).",
    live_tutor:
      "L’avatar qui s’exprime dans un cours. LiveAvatar affiche uniquement l’avatar et n’entend personne ; la voix qui écoute et répond est celle de la conversation en direct (OpenAI Realtime), qui nécessite sa propre entrée.",
    presenter:
      "L’avatar qui anime une présentation. LiveAvatar affiche uniquement l’avatar et n’entend personne ; la voix qui écoute et répond est celle de la conversation en direct (OpenAI Realtime), qui nécessite sa propre entrée.",
  },
  providers: {
    openai: "OpenAI",
    mistral: "Mistral",
    liveavatar: "LiveAvatar (HeyGen)",
  },
  approved: "Approuvé",
  blocked: "Fermé",
  reviewDue: "En attente de révision",
  record: "Ajouter une entrée",
  edit: "Modifier",
  remove: "Supprimer",
  removeConfirm: "Supprimer cette entrée ? Le mode en direct sera immédiatement désactivé pour vos collaborateurs.",
  cancel: "Annuler",
  save: "Enregistrer",
  saving: "Enregistrement en cours…",
  saved: "Enregistré. Le mode en direct est ouvert.",
  removed: "Supprimé. Le mode en direct est fermé.",
  legalBasis: "Base juridique",
  legalBasisHint:
    "Par exemple : art. 6, paragraphe 1, point b) du RGPD pour la conversation en direct lancée par la personne ; votre propre fondement juridique pour votre personnel.",
  dpaReference: "Accord de traitement des données",
  dpaReferenceHint: "Son intitulé, sa date et son lieu de dépôt.",
  transferBasis: "Transfert hors de l’UE/EEE",
  transferBases: {
    eu_only: "Aucun : traitement effectué uniquement dans l’UE/l’EEE",
    adequacy: "Décision d’adéquation (par exemple, le cadre de protection des données UE-États-Unis)",
    scc: "Clauses contractuelles types (art. 46)",
    other: "Autre garantie (art. 46)",
  },
  transferDetails: "Entité et produit concernés",
  transferDetailsHint:
    "Indiquez l’entreprise qui reçoit les données et le service couvert par cette base (par exemple, l’entité certifiée figurant dans la liste DPF) ainsi que, pour l’UE uniquement, le lieu de traitement.",
  dataFlows: "Flux de données",
  dataFlowsHint:
    "Ce qui est transmis au prestataire (audio, transcription), la durée de conservation et l’utilisation à des fins de formation.",
  reviewOn: "Révision le (facultatif)",
  recordedBy: "Enregistré par {name} le {date}",
  recordedOn: "Enregistré sur {date}",
  updatedBy: "Dernière modification par {name} le {date}",
  updatedOn: "Dernière modification le {date}",
  reviewOnValue: "Révision sur {date}",
  closed: {
    live_conversation:
      "La conversation en direct n’est pas encore disponible. La conversation se déroule à tour de rôle.",
    live_transcription: "La reconnaissance en temps réel n’est pas encore disponible.",
    live_tutor: "Le tuteur en direct n’est pas encore disponible.",
    presenter: "Le présentateur n’est pas encore disponible.",
  },
  recordInPortal: "Enregistrez son approbation sous Gérer → Intégrations → IA.",
  recordInConsole:
    "L’entrée de la plateforme est enregistrée dans la console d’administration (IA → Prestataires en direct).",
} satisfies Widen<typeof en>;
