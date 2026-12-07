// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/course-lifecycle";
import type { Widen } from "../../types";

export default {
  part: "Statut",
  notYours:
    "Seul l’auteur du cours ou un administrateur de l’organisation peut le désactiver, l’archiver ou le supprimer.",
  admin: {
    intro:
      "Tous les cours de l’organisation : les désactiver (pause), les archiver ou les supprimer. Les formateurs le font pour leurs propres cours dans le studio de cours.",
    empty: "Aucun cours pour l’instant.",
  },
  meta: {
    published: "Actif",
    draft: "Brouillon",
    deactivated: "Désactivé",
    archived: "Archivé",
  },
  state: {
    active: "Le cours est actif : dans le catalogue selon vos réglages et ouvert aux nouveaux apprenants.",
    draft: "Le cours est un brouillon : seuls les formateurs le voient.",
    deactivated:
      "Désactivé depuis le {date} : hors du catalogue et des offres, personne de nouveau ne peut y être affecté ni s’inscrire. Les personnes déjà inscrites continuent d’apprendre.",
    archived:
      "Archivé : les apprenants ne peuvent plus l’ouvrir. Les certificats, attestations et notes sont conservés.",
    moderation: "Archivé par une décision de modération : il ne peut pas être restauré.",
  },
  deactivate: {
    title: "Désactiver (mettre en pause)",
    text: "Le cours quitte le catalogue et les offres ; personne de nouveau ne peut y être affecté, s’inscrire ou l’acheter. Les personnes déjà inscrites continuent d’apprendre. Vous pouvez le réactiver en un clic.",
    button: "Désactiver",
    confirm:
      "Désactiver « {title} » ? Les personnes déjà inscrites continuent d’apprendre ; personne de nouveau n’y entre tant que vous ne l’avez pas réactivé.",
    onlyPublished: "Seul un cours publié peut être désactivé.",
  },
  reactivate: {
    title: "Réactiver",
    text: "Le cours est en pause. Réactivé, il est de nouveau ouvert aux nouveaux apprenants et revient au catalogue s’il y figure.",
    button: "Réactiver",
  },
  archive: {
    title: "Archiver",
    text: "Retire le cours de la liste principale et le place dans l’onglet « Archives ». Les apprenants ne peuvent plus l’ouvrir ; les certificats, attestations et notes sont conservés. Vous pouvez l’y restaurer.",
    button: "Archiver",
    confirmTitle: "Archiver « {title} » ?",
    confirmIntro: "Le cours passe aux archives. Vous pouvez l’en restaurer à tout moment.",
    learners:
      "{count, plural, =0 {Personne n’y apprend.} one {# personne y a appris : elle ne pourra plus l’ouvrir.} other {# personnes y ont appris : elles ne pourront plus l’ouvrir.}}",
  },
  unarchive: {
    title: "Restaurer depuis les archives",
    text: "Rétablit le cours tel qu’il était : publié ou brouillon, et toujours désactivé s’il l’était.",
    button: "Restaurer",
  },
  delete: {
    title: "Supprimer",
    text: "Place le cours dans la corbeille : il disparaît aussitôt pour tout le monde. Vous pouvez le restaurer depuis la corbeille pendant 30 jours (les administrateurs pendant 60) ; ensuite, il est supprimé définitivement avec tout son contenu.",
    button: "Supprimer le cours",
    confirmTitle: "Supprimer « {title} » ?",
    confirmIntro:
      "Le cours passe maintenant à la corbeille. Lors de la suppression définitive, ce qui est listé à gauche disparaît ; ce qui est listé à droite est conservé.",
  },
  blocked: "Ce n’est pas encore possible. Terminez d’abord ceci :",
  blockers: {
    training: "Une formation obligatoire l’exige (équipes)",
    program: "Un programme le contient",
    linked: "D’autres cours le montrent comme approfondissement ou choix",
    offer: "Une offre de la place de marché le vend",
    live: "Des sessions en direct lui appartiennent",
    pending_order: "Un achat n’est pas encore payé",
  },
  goes: {
    title: "Ce qui disparaît",
    lessons: "{count, plural, one {# leçon} other {# leçons}} avec sections, approfondissements et versions",
    files: "{count, plural, one {# fichier ou image} other {# fichiers et images}}, la version audio",
    learners: "Progression, réponses et notes de {count, plural, one {# personne} other {# personnes}}",
    classes: "Affectations à {count, plural, one {# classe} other {# classes}}, toutes les inscriptions",
    versions: "{count, plural, one {# version publiée} other {# versions publiées}}",
  },
  stays: {
    title: "Ce qui reste",
    trainingRecords:
      "{count, plural, one {# session} other {# sessions}} de formation obligatoire avec leurs certificats (avec le titre du cours)",
    badges: "{count, plural, one {# badge obtenu} other {# badges obtenus}} par les apprenants",
    orders: "{count, plural, one {# achat} other {# achats}} avec factures (pour la comptabilité)",
  },
  archiveTab: {
    label: "Archives",
    intro: "Cours archivés : les apprenants ne peuvent pas les ouvrir. Restaurez-en un ou supprimez-le.",
    empty: "Aucun cours archivé.",
    wasPublished: "Publié le {date}",
    wasDraft: "Brouillon",
    moderation: "Retiré par une décision de modération",
  },
} satisfies Widen<typeof en>;
