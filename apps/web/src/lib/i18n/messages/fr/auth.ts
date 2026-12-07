// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/auth";
import type { Widen } from "../../types";

export default {
  email: "Adresse e-mail",
  emailPlaceholder: "you@example.com",
  password: "Mot de passe",
  newPassword: "Nouveau mot de passe",
  passwordHint:
    "Conseil : une courte phrase avec un chiffre et un signe de ponctuation est facile à retenir et difficile à deviner.",
  showPassword: "Afficher le mot de passe",
  hidePassword: "Masquer le mot de passe",
  continueWith: "Continuer avec {provider}",
  providers: {
    google: "Google",
    microsoft: "Microsoft",
    github: "GitHub",
  },
  orDivider: "ou",
  login: {
    beta: "Bêta",
    title: "Se connecter",
    subtitle: "Bon retour parmi nous ! Connectez-vous pour poursuivre votre apprentissage.",
    orgSubtitle: "Connectez-vous à votre compte chez {organisation}.",
    chooseAccount:
      "Cet e-mail et ce mot de passe permettent d’accéder à plusieurs comptes. Lequel souhaitez-vous utiliser ?",
    platformAccount: "Compte de la plateforme (apprentissage)",
    submit: "Se connecter",
    submitting: "Connexion en cours…",
    forgot: "Vous avez oublié votre mot de passe ?",
    useLink: "M’envoyer plutôt un lien de connexion par e-mail",
    signInHelp: "Aide à la connexion",
    usePassword: "Se connecter plutôt avec un mot de passe",
    noAccount: "Vous n’avez pas encore de compte ?",
    createAccount: "Créer un compte",
    invitedHint: "Vous rejoignez votre équipe ? Utilisez le lien d’invitation reçu par e-mail.",
    linkTitle: "Obtenir un lien de connexion",
    linkSubtitle: "Nous vous enverrons un lien de connexion par e-mail. Aucun mot de passe n’est nécessaire.",
    linkSubmit: "M’envoyer un lien par e-mail",
    linkSent:
      "Vérifiez votre boîte de réception. Si {email} dispose d’un compte, un lien de connexion vous sera envoyé sous peu. Il est valable pendant 15 minutes.",
    dev: "Connexion développeur",
    devHint: "Disponible uniquement en développement : connectez-vous sous n’importe quel compte, sans mot de passe.",
    organisation: "Nom abrégé de l’organisation",
    redirecting: "Redirection…",
  },
  forgot: {
    title: "Réinitialisez votre mot de passe",
    subtitle: "Saisissez votre adresse e-mail et nous vous enverrons un lien pour choisir un nouveau mot de passe.",
    submit: "Envoyer le lien de réinitialisation",
    sent: "Si {email} possède un compte, un lien de réinitialisation vous sera envoyé. Vérifiez votre boîte de réception (et le dossier des spams). Le lien est valable 1 heure.",
    back: "Retour à la connexion",
  },
  reset: {
    title: "Choisissez un nouveau mot de passe",
    subtitle: "Vous serez déconnecté de vos autres appareils.",
    startSubtitle:
      "Votre administrateur vous a attribué un mot de passe temporaire. Choisissez dès maintenant votre propre mot de passe.",
    submit: "Enregistrer le mot de passe et se connecter",
    newLink: "Demander un nouveau lien",
  },
  magic: {
    title: "Connexion en cours…",
    failed: "Ce lien de connexion ne fonctionne plus",
    newLink: "M’envoyer un nouveau lien",
  },
  invite: {
    title: "Rejoindre {organisation}",
    invitedBy: "{name} vous a invité à suivre une formation avec {organisation}.",
    invited: "Vous avez été invité à suivre une formation avec {organisation}.",
    signInAs: "Vous vous connecterez en tant que {email}.",
    yourName: "Votre nom",
    choosePassword: "Choisissez un mot de passe",
    submit: "Rejoindre {organisation}",
    orSso: "Ou rejoignez-la avec un compte que vous possédez déjà :",
    failed: "Cette invitation n’est plus valable",
    failedHint:
      "Les invitations expirent au bout de 7 jours ou dès qu’elles ont été utilisées. Demandez à la personne qui vous a invité de vous en envoyer une nouvelle.",
  },
  callback: {
    signingIn: "Connexion en cours…",
  },
  signup: {
    title: "Créez votre organisation",
    subtitle:
      "Créez un espace d’apprentissage pour votre établissement scolaire, votre entreprise ou votre équipe. Vous en serez le propriétaire.",
    orgName: "Nom de l’organisation",
    orgNamePlaceholder: "École d’infirmiers Sunrise",
    slug: "Nom court pour les liens",
    slugHint:
      "Apparaît dans les liens. Utilisez des lettres minuscules, des chiffres et des tirets, par exemple {example}.",
    yourName: "Votre nom",
    region: "Lieu de stockage de vos données",
    regionHint: "Choisissez la région la plus proche de chez vous. Ce choix ne pourra pas être modifié ultérieurement.",
    regions: {
      eu: "Europe",
      us: "États-Unis",
      uk: "Royaume-Uni",
      ch: "Suisse",
      ca: "Canada",
      au: "Australie",
      apac: "Asie-Pacifique",
    },
    submit: "Créer une organisation",
    submitting: "Création en cours…",
    haveAccount: "Vous avez déjà un compte ?",
    signIn: "Se connecter",
    terms:
      "En créant une organisation, vous vous engagez à garantir la sécurité et la conformité légale des données de vos apprenants.",
    acceptTerms:
      "J'accepte les Conditions générales pour les organisations et l'accord de traitement des données au nom de l'organisation, qui utilise l'Academy dans le cadre de son activité commerciale, de ses affaires, de sa profession ou de sa mission de service public, et non en tant que consommateur.",
    readTerms: "Conditions générales pour les organisations",
    audienceLabel: "Qui utilisera l’Academy ?",
    audienceHint: "Vous pourrez modifier ce paramètre ultérieurement dans Organisation → Profil.",
    readDpa: "Accord de traitement des données",
    sent: "Consultez votre boîte de réception. Nous avons envoyé un lien à {email} : l'organisation est créée dès que vous l'ouvrez. Le lien est valable 24 heures.",
  },
  signupConfirm: {
    title: "Création de votre organisation",
    working: "Un instant : nous confirmons votre adresse e-mail et créons l'organisation.",
    failed: "L'organisation n'a pas pu être créée.",
    again: "Vous inscrire à nouveau",
    noLink: "Cette page a besoin du lien de votre e-mail d'inscription.",
  },
  rules: {
    length: "Au moins {count} caractères",
    lower: "Une lettre minuscule",
    upper: "Une lettre majuscule",
    digit: "Un chiffre",
    special: "Un caractère spécial, par exemple ! ? # - ou un espace",
    missing: "manquant",
    met: "respecté",
  },
  mfa: {
    title: "Confirmez votre identité",
    subtitle: "Saisissez le code à 6 chiffres affiché dans votre application d’authentification.",
    recoverySubtitle:
      "Saisissez l’un des codes de récupération que vous avez enregistrés lors de la configuration de la connexion en deux étapes. Chaque code ne peut être utilisé qu’une seule fois.",
    code: "Code de l’application",
    recoveryCode: "Code de récupération",
    submit: "Confirmer et se connecter",
    useApp: "Utiliser le code de mon application",
    useRecovery: "Je ne peux pas utiliser mon application : saisir un code de récupération",
    passkeySubtitle: "Confirmez la connexion avec votre clé d’accès.",
    passkeyUnsupported:
      "Ce navigateur ne prend pas en charge les clés d’accès. Connectez-vous sur un appareil qui contient votre clé d’accès, ou saisissez un code de récupération.",
    usePasskey: "Utiliser ma clé d’accès",
    useRecoveryPasskey: "Je ne peux pas utiliser ma clé d’accès : saisir un code de récupération",
  },
  passkey: {
    signIn: "Se connecter avec une clé d’accès",
    notHere:
      "Vous n’avez pas de clé d’accès sur cet appareil ? Une clé d’accès reste sur l’appareil où vous l’avez créée. Dans la fenêtre de clé d’accès du navigateur, sélectionnez « un autre appareil » ou « un téléphone ou une tablette », puis scannez le code QR avec le téléphone qui contient la clé d’accès.",
    notHereLogin:
      "Ou connectez-vous avec votre mot de passe ou un lien envoyé par e-mail, puis ajoutez une clé d’accès pour cet appareil dans la rubrique « Mon compte ».",
  },
  beta: {
    label: "Code bêta",
    hint: "Nous sommes en bêta fermée : pour vous inscrire, il vous faut un code bêta. Écrivez-nous pour en demander un ; chaque code ne sert qu’à une seule inscription.",
  },
  choose: {
    title: "Créer un compte",
    subtitle: "Quel compte vous convient ?",
    student: "Créer un compte étudiant",
    studentHint: "Accès aux contenus d’apprentissage.",
    organisation: "Créer un compte entreprise",
    organisationHint: "Proposez des contenus d’apprentissage à votre organisation ou à d’autres étudiants.",
    beta: "Pendant la bêta fermée, les deux nécessitent un code bêta de l’équipe de la plateforme.",
    closed: "Les inscriptions sont fermées pour le moment.",
    other: "Choisir un autre type de compte",
  },
  register: {
    title: "Créez votre compte apprenant",
    subtitle:
      "Apprenez avec n’importe quelle organisation de la plateforme, avec un seul compte. Vous choisirez ensuite votre mot de passe, via le lien que nous vous envoyons par e-mail.",
    name: "Votre nom",
    submit: "Créer un compte",
    submitting: "Envoi en cours…",
    sent: "Vérifiez votre boîte de réception. Nous avons envoyé un lien à {email} : ouvrez-le pour choisir votre mot de passe. Si vous avez déjà un compte, l’e-mail contient à la place un lien de connexion.",
    haveAccount: "Vous avez déjà un compte ?",
    signIn: "Se connecter",
  },
  welcome: {
    title: "Bienvenue ! Choisissez votre mot de passe",
    subtitle: "Ce lien confirme votre adresse e-mail. Vous pourrez ensuite trouver des cours et commencer à apprendre.",
    submit: "Enregistrer le mot de passe et commencer",
    newLink: "Le lien a expiré ? Inscrivez-vous à nouveau",
  },
  company: {
    button: "Se connecter avec votre compte professionnel",
    title: "Connexion entreprise",
    subtitle:
      "Saisissez votre adresse e-mail professionnelle. Nous vous redirigeons vers votre entreprise pour vous connecter.",
    submit: "Continuer",
  },
} satisfies Widen<typeof en>;
