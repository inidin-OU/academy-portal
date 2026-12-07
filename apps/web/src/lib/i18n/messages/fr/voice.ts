// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/voice";
import type { Widen } from "../../types";

export default {
  dictate: "Dicter",
  stop: "Arrêter et utiliser ce que j’ai dit",
  working: "Reconnaissance de la parole…",
  listening: "À l’écoute…",
  dismiss: "Fermer",
  readAloud: "Lire à voix haute",
  stopReading: "Arrêter la lecture",
  readFailed: "Cela n’a pas pu être lu à voix haute. Veuillez réessayer.",
  speechLimit: {
    self: "Les assistants ne vous parlent en {language} que si OpenAI ou Azure lit leurs réponses à voix haute. Si aucun des deux n’est configuré, ils vous parlent en anglais.",
    person:
      "Les assistants ne parlent en {language} avec cette personne que si les fournisseurs d’IA de votre organisation comprennent OpenAI ou Azure pour la voix. Sinon, ils lui parlent en anglais.",
    people:
      "Les assistants ne parlent en {language} que si les fournisseurs d’IA de votre organisation comprennent OpenAI ou Azure pour la voix. Sinon, ils parlent anglais avec ces personnes.",
    setup: "Ouvrir les fournisseurs d’IA",
  },
  errors: {
    minutes: "Les minutes pour parler avec l’IA sont épuisées pour aujourd’hui.",
    denied: "Le micro n’est pas autorisé. Autorisez-le dans les réglages de votre navigateur pour ce site.",
    noMic: "Aucun micro n’a été trouvé.",
    unsupported: "Ce navigateur ne peut pas enregistrer depuis le micro.",
    nothingHeard: "Rien n’a été entendu. Parlez après avoir touché le micro.",
    notUnderstood: "Cela n’a pas été compris. Veuillez réessayer.",
    failed: "La reconnaissance vocale ne répond pas pour le moment. Veuillez réessayer.",
    limit:
      "Les requêtes IA du jour sont épuisées, ou vous avez beaucoup dicté en peu de temps. Veuillez réessayer plus tard.",
    unavailable: "Aucune reconnaissance vocale n’est plus configurée pour vous.",
  },
  settings: {
    minutes: "Temps de parole avec l’IA aujourd’hui : {used} minutes utilisées sur {limit}.",
    minutesUnlimited: "Temps de parole avec l’IA aujourd’hui : {used} minutes.",
    title: "Dictée",
    available:
      "Les champs de saisie de l’IA ont un bouton micro : touchez-le, parlez, et ce que vous avez dit apparaît en texte. L’enregistrement n’est pas conservé.",
    aiNotOffered: "Votre organisation ne vous propose pas l’IA, il n’y a donc pas de dictée non plus.",
    noRecognition:
      "Votre organisation n’a pas configuré de reconnaissance vocale, il n’y a donc pas encore de dictée. Les administrateurs la configurent sous Gérer → Intégrations → IA.",
    noRecognitionPlatform:
      "La plateforme n’a pas encore configuré de reconnaissance vocale, il n’y a donc pas de dictée.",
    autoSend: "Envoyer juste après la dictée",
    autoSendHint:
      "Sinon le texte apparaît d’abord dans le champ et vous l’envoyez vous-même. S’applique sur cet appareil.",
  },
  notice: {
    title: "Avant de parler",
    what: "Ce que vous dites dans le microphone est envoyé à {providers}, qui le transforme en texte ou vous répond.",
    whoseOrganisation: "Votre organisation a choisi ce fournisseur.",
    whosePlatform: "La plateforme a choisi ce fournisseur.",
    live: "La conversation en direct transite par nos serveurs : le fournisseur vous entend, mais ne voit pas votre adresse IP. Certains fournisseurs sont situés hors de l’UE, par exemple aux États-Unis.",
    kept: "Le portail ne conserve pas votre enregistrement. Seuls les cours de langue vous permettent de conserver vos essais d’expression orale pendant 30 jours. Ne dites rien que vous ne mettriez pas par écrit.",
    avatar:
      "L’avatar en direct fonctionne avec {providers} (États-Unis). Tout transite par nos serveurs ; aucun fournisseur ne voit donc votre adresse IP. LiveAvatar affiche uniquement l’avatar et ne vous entend pas ; votre voix est transmise à OpenAI, qui la convertit en texte et vous répond.",
    ownServer: "un serveur vocal propre",
    continue: "Continuer",
    privacy: "Politique de confidentialité",
    who: "Qui vous entend : {providers}.",
    showAgain: "Afficher l’avis",
  },
  recognition: {
    organisation: "Reconnaissance vocale de votre organisation",
    platform: "Reconnaissance vocale de la plateforme",
  },
  admin: {
    minutes: "Minutes par personne et par jour en mode conversation",
    minutesHint: "Combien de temps chaque personne peut parler avec l’IA chaque jour. Vide : sans limite.",
    saved: "Enregistré.",
  },
  conversation: {
    title: "Conversation",
    start: "Parler avec le compagnon",
    stop: "Terminer la conversation",
    runningIn: "Conversation en cours : {area}",
    back: "Retour",
    running: "Une conversation est en cours",
    listening: "À l’écoute…",
    thinking: "Réflexion…",
    speaking: "Le compagnon parle… (parlez simplement pour l’interrompre)",
    ended: "La conversation est terminée.",
    endedQuiet:
      "La conversation s’est arrêtée, personne n’ayant parlé depuis un moment. Touchez le casque pour continuer.",
    stillThere: "Vous êtes toujours là ? Continuez à parler quand vous êtes prêt.",
    voiceOff: "La réponse continue seulement par écrit.",
    minutesLeft: "encore {left} min aujourd’hui",
    agent: "Parler en direct",
    turns: "Parler tour à tour",
    live: "En direct",
    liveFailed: "La conversation en direct n’a pas fonctionné ; elle continue tour à tour.",
    agentHint:
      "En direct : le modèle écoute et parle lui-même ; il ne consulte pas vos contenus de cours à chaque question.",
  },
} satisfies Widen<typeof en>;
