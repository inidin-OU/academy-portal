// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/inbox";
import type { Widen } from "../../types";

export default {
  title: "Messages",
  subtitleLearner:
    "Écrivez aux personnes avec qui vous apprenez et travaillez : vous les trouvez sous Contacts. Les questions posées depuis une leçon arrivent aussi ici.",
  subtitleStaff:
    "Messages des apprenants et collègues, questions posées dans les leçons et réponses des sessions en direct.",
  newMessage: "Nouveau message",
  empty: "Aucun message pour l’instant.",
  pick: "Choisissez une conversation à gauche.",
  back: "Tous les messages",
  unread: "{count, plural, one {# message non lu} other {# messages non lus}}",
  kinds: {
    direct: "Message",
    question: "Question de cours",
    live: "Session en direct",
  },
  onlyYou: "Vous uniquement",
  with: "Avec",
  you: "Vous",
  formerMember: "Ancien membre",
  reply: "Répondre",
  replyPlaceholder: "Écrire une réponse… (Ctrl+Entrée pour envoyer)",
  send: "Envoyer",
  typing: "{name} écrit…",
  typingSeveral: "{names} écrivent…",
  readBy: "Lu par {names}",
  readByAll: "Lu par tous",
  noReplyLive:
    "Voici les réponses d’une session en direct pour tous les participants. Pour poser une question, écrivez un nouveau message au formateur.",
  to: "À",
  toHintLearner: "Toutes les personnes que vous trouvez sous Contacts.",
  searchPeople: "Rechercher par nom…",
  removeRecipient: "Retirer {name}",
  subject: "Objet",
  message: "Message",
  askedIn: "Posée dans",
  fromLive: "Depuis",
  liveSession: "Session en direct",
  atSlide: "diapositive {n}",
  atTime: "à {time}",
  open: "Ouvrir",
  tabs: {
    conversations: "Conversations",
    contacts: "Contacts",
  },
  contacts: {
    search: "Rechercher des contacts",
    searchColleagues: "Rechercher des collègues par nom ou e-mail…",
    searchMine: "Rechercher vos formateurs et camarades de cours…",
    noResults: "Aucune personne trouvée.",
    empty:
      "Vos formateurs et camarades de cours apparaissent ici dès que vous réservez un cours ou une session en direct.",
    emptyColleagues: "Recherchez des collègues ci-dessus. Vos classes, cours et votre équipe apparaissent aussi ici.",
    classTeachers: "Formateurs · {name}",
    classmates: "Camarades de classe · {name}",
    course: "Cours · {title}",
    live: "Session en direct · {title}",
    manager: "Mon responsable",
    reports: "Rattachés à moi",
    peers: "Mon équipe",
    admins: "Administrateurs",
    write: "Écrire",
    writeTo: "Écrire à {name}",
  },
} satisfies Widen<typeof en>;
