// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/retention";
import type { Widen } from "../../types";

export default {
  title: "Durées de conservation",
  intro:
    "Définissez les durées de conservation de votre organisation. Rien n’expire automatiquement tant que vous n’avez pas confirmé un aperçu et activé le nettoyage.",
  rules: "Règles de conservation",
  active: "Nettoyage automatique activé",
  paused: "Nettoyage automatique suspendu",
  schedule:
    "S’exécute chaque jour après 03 h 00 dans le fuseau horaire de la plateforme. Chaque exécution traite jusqu’à 200 entrées par source de données ; les entrées restantes sont traitées lors des exécutions suivantes. Un champ vide signifie une conservation sans limite de durée.",
  keep: "Sans limite",
  enable: "Activer le nettoyage automatique",
  preview: "Aperçu",
  pause: "Suspendre maintenant",
  previewExpires: "Aperçu valable jusqu’au {date}.",
  category: "Catégorie",
  eligible: "Éligibles",
  protected: "Protégées",
  hold: "Suspension",
  held: "Suspendue",
  protectionHint:
    "Les justificatifs actifs ou encore requis, les enregistrements référencés et les vérifications de justificatifs en attente sont protégés. Les nombres sont des estimations actuelles ; les dépendances et suspensions sont revérifiées lors du nettoyage.",
  confirm: "J’ai vérifié les nombres et les durées et j’autorise le nettoyage irréversible selon ces règles.",
  save: "Confirmer et enregistrer",
  saved: "Enregistré.",
  holds: "Suspensions de nettoyage",
  holdHint:
    "Les suspensions protègent une catégorie entière ou toutes les catégories du nettoyage automatique et de sa file de fichiers. Elles ne remplacent pas les contrôles distincts pour l’effacement de compte, la suppression d’organisation ou la destruction des clés.",
  all: "Toutes les catégories",
  reason: "Motif administratif ou référence",
  addHold: "Créer une suspension",
  noHolds: "Aucune conservation légale en cours.",
  released: "Levée le {date}",
  releaseWarning: "Après la levée, les règles actives peuvent supprimer les données expirées concernées.",
  confirmRelease: "Lever la suspension",
  cancel: "Annuler",
  release: "Examiner la levée",
  runs: "Historique du nettoyage",
  pendingFiles:
    "{count, plural, one {# suppression de fichier en attente} other {# suppressions de fichiers en attente}}",
  runConfirm:
    "Lancer maintenant un lot avec les règles déjà confirmées. Les données éligibles seront supprimées définitivement.",
  run: "Nettoyer maintenant",
  done: "Nettoyage terminé.",
  noRuns: "Aucun nettoyage effectué.",
  date: "Date",
  liveRecordings: "Enregistrements de sessions en direct",
  liveRecordingsHint:
    "Durée de conservation de l’enregistrement d’une session en direct après la session. Les participants en prennent connaissance avant d’accepter d’être enregistrés ; l’enregistrement est ensuite supprimé chaque jour après 03 h 00 dans le fuseau horaire de la plateforme, même lorsque les règles ci-dessus sont désactivées (une mise en attente le conserve). Les sessions déjà planifiées conservent leur durée de conservation. Les enregistrements réalisés avant la mise en place de ces durées n’en ont pas tant que leur animateur n’en a pas défini une.",
  liveRecordingsDays: "Jours après la session",
  liveRecordingsSave: "Durée de conservation",
  categories: {
    records: "Cycles de formation clôturés",
    attemptContents: "Contenu des réponses aux quiz",
    recordings: "Enregistrements de sessions en direct inutilisés",
    chat: "Discussions en direct",
    externalEvidence: "Justificatifs externes expirés",
    usageLogs: "Journaux d’usage et d’apprentissage",
  },
  hints: {
    records:
      "Jours après clôture. Les cycles ouverts, les justificatifs datés encore valides et la dernière réalisation d’une exigence active sont conservés.",
    attemptContents:
      "Jours après la tentative. Les réponses et les instantanés de questions terminés ou expirés sont effacés ; les scores et le nombre de tentatives sont conservés.",
    recordings:
      "Jours après l’enregistrement et la fin de la session. L’utilisation actuelle dans les cours et les versions historiques des cours protègent l’enregistrement.",
    chat: "Jours après la fin des discussions en direct. Les conversations avec le compagnon d’apprentissage IA n’appartiennent qu’à la personne concernée et ne relèvent pas de cette règle, pas plus que les messages directs de la messagerie.",
    externalEvidence:
      "Jours après création. Seuls les justificatifs rejetés, non réussis ou expirés sans cycle de formation associé sont supprimés.",
    usageLogs:
      "L’usage de l’IA, les journaux xAPI et les journaux détaillés des inscriptions cmi5, Tin Can et H5P terminées (leur achèvement reste ; celles en cours sont conservées) ; au moins 32 jours pour préserver la période budgétaire en cours. La piste d’audit de sécurité immuable est conservée.",
  },
} satisfies Widen<typeof en>;
