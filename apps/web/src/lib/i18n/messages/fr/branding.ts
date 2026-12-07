// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/branding";
import type { Widen } from "../../types";

export default {
  txt: "TXT",
  cname: "CNAME",
  title: "Conception du portail",
  hint: "Affichez le logo et les couleurs de votre organisation à tous ses membres lorsqu’ils utilisent le portail et dans les e-mails de l’organisation.",
  stateOn: "Activé : les membres de votre organisation voient ce design.",
  stateOff: "Désactivé : le portail affiche le design par défaut de la plateforme.",
  enabled: "Appliquer ce design à notre organisation",
  enabledHint:
    "Les modifications sont prises en compte dès l’enregistrement pour tous les membres de votre organisation. Une fois connecté, les espaces propres à la plateforme et les mentions légales en bas de page conservent la mise en page définie par l’opérateur.",
  name: "Nom du portail",
  logoTitle: "Logo dans le portail",
  logoHint:
    "Affiché en haut du menu à la place du logo de la plateforme. Un logo large est préférable ; formats JPEG, PNG ou WebP, jusqu’à 2 Mo.",
  logoSource: {
    own: "Le logo du portail est affiché.",
    page: "Le logo de votre page publique est affiché. Téléchargez-en un autre ici pour le remplacer sur le portail.",
    none: "Aucun logo n’a encore été ajouté : le logo de la plateforme sera affiché.",
  },
  logoUpload: "Télécharger le logo",
  logoReplace: "Remplacer le logo",
  logoRemove: "Supprimer le logo du portail",
  logoUploading: "Téléchargement en cours…",
  logoSaved: "Logo enregistré.",
  logoRemoved: "Logo du portail supprimé.",
  colours: "Couleurs",
  coloursHint:
    "Conserver une couleur de la plateforme permet de préserver son aspect à cet endroit. Les couleurs du texte sont calculées à partir de vos choix afin que tout reste lisible.",
  color: "Couleur principale",
  colorHint: "Boutons, liens et titres. Contraste minimal de 4,5:1 avec le blanc.",
  accent: "Couleur d’accent",
  accentHint:
    "Ces teintes servent aux indicateurs de progression, aux éléments mis en avant et aux icônes, en remplacement du turquoise par défaut. Les nuances plus foncées utilisées pour le texte sont dérivées de ces couleurs.",
  nav: "Couleur du menu",
  navHint: "Arrière-plan du menu. Le texte clair ou foncé est choisi en fonction de celui-ci.",
  header: "Couleur de l’en-tête",
  headerHint: "Arrière-plan de la barre supérieure avec la recherche et le compte.",
  hex: "Valeur hexadécimale",
  platformColour: "Utiliser les couleurs de la plateforme",
  usesPlatform: "Couleur de la plateforme",
  resetColours: "Réinitialiser toutes les couleurs aux valeurs par défaut de la plateforme",
  primaryInvalid: "Choisissez une teinte plus foncée : le contraste avec le blanc doit être d’au moins 4,5:1.",
  surfaceInvalid:
    "Le texte n'est pas assez lisible sur cette couleur. Choisissez une couleur plus claire ou plus foncée.",
  hexInvalid: "Entrez une couleur au format #RRGGBB (par exemple #1a3865).",
  welcome: "Texte de bienvenue",
  emailFooter: "Pied de page des e-mails",
  mailHint:
    "S’applique aux invitations, aux liens de connexion de cette organisation, aux rappels d’apprentissage et aux e-mails d’événements. L’adresse d’expédition et les mentions légales de la plateforme restent visibles.",
  preview: "Aperçu",
  previewItems: {
    home: "Aperçu général",
    learning: "Mon apprentissage",
    calendar: "Calendrier",
  },
  previewHeading: "Bienvenue de nouveau",
  previewProgress: "Progression dans le cours",
  previewLink: "Toutes les formations",
  exampleAction: "Ouvrir le cours",
  saved: "Enregistré.",
  domainTitle: "Votre domaine",
  domainHint:
    "Connectez un nom d’hôte que vous contrôlez. La connexion se fait sur la page de connexion centrale sécurisée, qui vous ramène ensuite à ce portail.",
  dnsInstructions: "Créez ces enregistrements DNS, puis vérifiez la propriété.",
  dnsHint:
    "Utilisez un sous-domaine sans proxy/CDN, ou des enregistrements A/AAAA vers le serveur du portail. Conservez l’enregistrement TXT. Le HTTPS est configuré automatiquement ; les vérifications ont lieu toutes les deux minutes. En cas d’échec, un nouvel essai a lieu au bout d’une heure ou après une nouvelle vérification.",
  hostname: "Nom d’hôte",
  addDomain: "Ajouter le domaine",
  setDomain: "Définir le domaine",
  domainNone: "Aucun domaine personnalisé n’est défini. Votre portail est accessible à l’adresse Academy.",
  removeConfirm:
    "Souhaitez-vous supprimer le domaine {host} ? Votre portail ne sera alors accessible qu’à l’adresse Academy.",
  verify: "Vérifier le DNS et activer",
  refresh: "Actualiser l’état",
  remove: "Supprimer le domaine",
  open: "Ouvrir le portail",
  lastCheck: "Dernière vérification",
  retryLogin: "Se reconnecter",
  loginFailed: "La connexion n’a pas pu démarrer. Autorisez le stockage du navigateur et réessayez.",
  states: {
    pending: "Preuve DNS en attente",
    verified: "Préparation HTTPS",
    ready: "Actif",
    error: "À vérifier",
    paused: "En pause",
  },
  checkErrors: {
    dns: "La preuve DNS manque ou n’a pas pu être vérifiée.",
    target: "Le domaine doit pointer uniquement vers les adresses IP publiques du serveur de ce portail.",
    claimed: "Une autre organisation a déjà validé ce domaine.",
    https:
      "Le HTTPS ou la réponse du portail n’ont pas pu être confirmés. Vérifiez le DNS et l’émission du certificat.",
  },
} satisfies Widen<typeof en>;
