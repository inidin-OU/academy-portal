// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/consents";
import type { Widen } from "../../types";

export default {
  texts: {
    keep_recordings:
      "Conserver mes enregistrements des exercices d’expression orale dans les cours de langue pendant 30 jours, afin que je puisse les réécouter. Ils sont chiffrés à l'aide de ma propre clé : je suis le seul à pouvoir les écouter ; mes professeurs et mon organisme n’y ont jamais accès. Je peux révoquer cette autorisation à tout moment ; les enregistrements conservés sont alors supprimés.",
    photo_public:
      "Afficher ma photo de profil sur les pages publiques de {organisation}, comme mon profil de formateur et la page du cours, où elle est visible même par les personnes non connectées. Je peux révoquer cette autorisation à tout moment ; la photo est alors déplacée vers une nouvelle adresse privée et les pages publiques cessent de l’afficher.",
    trainer_listing:
      "{organisation} peut m’afficher sur sa page publique dédiée aux formations, avec ma propre page de profil : mon nom, mon titre, ma biographie, mes formations publiques et ma photo si je l’ai rendue publique. N’importe qui sur Internet peut la voir. Je peux révoquer cette autorisation à tout moment ; l’entrée et la page sont alors supprimées.",
    organisation_offers:
      "{organisation} peut m’envoyer par e-mail ses offres, telles que des bons de réduction et de nouvelles formations. Les e-mails concernant mes réservations, mes paiements et mes séances me sont de toute façon envoyés. Je peux révoquer ce consentement à tout moment dans « Mon compte » → « Mes données », ou via le lien de désabonnement figurant dans chaque e-mail, sans avoir à me connecter.",
    course_recommendations:
      "M’envoyer un e-mail lorsque mon accompagnateur d’apprentissage a des informations à me communiquer : de nouvelles formations correspondant à ce que je souhaite apprendre, y compris des formations proposées par d’autres organisations figurant dans le catalogue public, ainsi que des rappels concernant mon parcours d’apprentissage. Au maximum un e-mail par jour ; celui-ci indique uniquement qu’il y a des informations, sans préciser lesquelles. Je peux révoquer cette autorisation à tout moment dans « Mon compte → Mes données », ou via le lien de désabonnement figurant dans chaque e-mail, sans avoir besoin de me connecter.",
  },
  kinds: {
    keep_recordings: "Conserver mes enregistrements vocaux",
    photo_public: "Ma photo sur les pages publiques",
    trainer_listing: "Ma présence sur la page publique du cours",
    organisation_offers: "Offres par e-mail",
    course_recommendations: "Actualités de mon accompagnateur d’apprentissage par e-mail",
  },
  title: "Vos consentements",
  hint: "Ce à quoi vous avez donné votre accord, dans les termes mêmes où vous l’avez donné. Vous pouvez retirer chaque consentement ici à tout moment, aussi facilement que vous l’avez donné.",
  given: "Donné le {date}",
  notGiven: "Non donné",
  give: "Accepter",
  withdraw: "Retirer",
  withdrawConfirm: "Souhaitez-vous retirer ce consentement ? Tout ce qu’il autorisait cessera immédiatement.",
  suspended:
    "Désactivé le {date} : vous avez fait ce choix avant que les consentements ne soient consignés avec leur libellé, et les termes auxquels vous avez donné votre accord ne figurent pas dans le registre. Si vous le souhaitez, veuillez accepter le texte ci-dessus.",
  confirmCurrent: "Confirmez en cliquant sur ce texte",
  newVersion: "Le texte a changé depuis votre accord. Relisez-le et donnez à nouveau votre accord, ou retirez-le.",
  none: "Il n’y a rien à accepter pour l’instant.",
  foldMeta: "{given} accordé · {open} non accordé",
  history: "Historique de vos consentements",
  historyLine: "{kind}, {organisation} : accord donné le {given} ({via}), version texte {version}",
  historyWithdrawn: "Retiré le {date}",
  historyUnproven: "désactivé le {date}, car son texte n'était pas enregistré",
  historyUnsubscribed: "désabonnement via le lien dans un e-mail le {date}",
  via: {
    account: "dans votre compte",
    booking: "lors d’une réservation",
    learning: "sous « Mon apprentissage »",
    migration: "Reportées",
  },
  restriction: {
    title: "Limiter le traitement de vos données",
    hint: "En vertu de l’article 18 du RGPD, vous pouvez demander à limiter le traitement de vos données, par exemple le temps nécessaire à vérifier leur exactitude. Définissez l’étendue de cette limitation. Dans ce cas, vos données sont conservées mais pas utilisées au-delà, sans exception, sauf si votre organisation (ou, pour un compte sur la plateforme, nous-mêmes) en justifie une pour un motif autorisé par la loi.",
    change: "Modifier le champ d’application",
    notCovered:
      "Votre connexion, votre accès aux données et leur téléchargement, la suppression de votre compte ainsi que vos contrats, paiements et factures ne sont pas concernés. Pour restreindre ces éléments, envoyez une demande de données ci-dessous.",
    purposesLabel: "Ce que couvre la restriction",
    purposes: {
      ai: {
        title: "Traitement par IA",
        hint: "Aucune IA n’intervient sur ce que vous écrivez, dites ou remettez, ni sur ce que nous savons de vous : le compagnon d’apprentissage, les exercices, les tests de niveau, les retours sur votre expression linguistique, les dictées et la lecture à voix haute.",
      },
      evaluation: {
        title: "Évaluation et profilage de votre apprentissage",
        hint: "Aucune estimation de votre niveau de maîtrise des compétences, aucun parcours adaptatif, aucune analyse du cours, aucune estimation ni prévision à votre sujet destinée aux enseignants, aucune recommandation, aucun enregistrement des vidéos que vous regardez, aucun rapport Pro.",
      },
      reminders: {
        title: "Rappels et notifications liés à vos données de formation",
        hint: "Vous ne recevrez aucun rappel sur les formations obligatoires (ni vos responsables), aucune notification de l’application d’accompagnement, aucun e-mail automatique vous concernant.",
      },
      coursework: {
        title: "Vos travaux de cours",
        hint: "Vos progrès, vos réponses aux quiz, vos devoirs et leurs notes, ainsi que vos travaux pratiques et vos soumissions Creative Space ne sont pas traités et aucun enregistrement vocal n’est conservé. Vous ne pouvez pas rendre de devoirs tant que cette restriction est en vigueur.",
      },
      communications: {
        title: "Vos messages",
        hint: "Vous ne pouvez pas envoyer de messages ni de questions aux enseignants, et vous ne recevrez pas d’e-mail vous informant de nouveaux messages. Les messages que vous recevez sont conservés.",
      },
    },
    ground: "Pourquoi restreignez-vous le traitement ?",
    grounds: {
      accuracy:
        "Mes données sont erronées et je souhaite qu’elles soient limitées jusqu’à ce qu’elles soient vérifiées",
      unlawful: "Le traitement est illicite et je préfère une limitation plutôt que l’effacement de mes données",
      legal_claims: "J’ai besoin que les données soient conservées pour une action en justice",
      objection: "J’ai contesté le traitement et l’issue est en attente",
    },
    bases: {
      consent: "avec votre consentement",
      legal_claims: "pour la défense de droits en justice",
      protection_of_others: "pour protéger les droits d’une autre personne",
      public_interest: "pour un motif d’intérêt public important",
    },
    restrict: "Restreindre le traitement",
    confirm:
      "Limiter le traitement de vos données pour les motifs choisis ? Le traitement est suspendu immédiatement, à titre provisoire, et vos organisations sont invitées à réexaminer la situation.",
    since: "Restriction temporaire depuis {date}. Motif : {ground}",
    reviewOrganisation: "Votre organisation examine la demande : {organisations}.",
    reviewPlatform: "Nous traitons votre demande.",
    exceptions: "Exceptions",
    exceptionLine: "{who} a accordé une dérogation à {purpose} ({basis}) concernant {date}. Motif :",
    liftAnnounced:
      "{who} lèvera la restriction sur {date}, là où vos données sont traitées. Si vous n’êtes pas d’accord, veuillez leur faire part de votre désaccord avant cette date. Leur justification :",
    liftedBy:
      "{who} a levé la restriction concernant {date}, où vos données sont traitées. Vous pouvez renouveler votre demande ici. Leur motif :",
    save: "Enregistrer",
    lift: "Lever la restriction",
    liftConfirm:
      "Lever la restriction ? Vos données seront à nouveau traitées normalement, et vos organisations en seront informées.",
    told: "Toute modification ou levée de la restriction est également communiquée à vos organisations. La limitation n’expirera pas d’elle-même : seul vous pouvez la lever, ou le responsable de l’examen après vous en avoir informé.",
  },
  profiling: {
    title: "S'opposer au profilage",
    hint: "Vous pouvez vous opposer au profilage. Pour votre apprentissage personnel sur la plateforme, l’Academy vous propose cette option à titre volontaire ; lorsque votre organisation évalue votre apprentissage sur la base de ses intérêts légitimes, il s’agit d’un droit que vous confère l’article 21 du RGPD. L’Academy ne conserve alors aucune évaluation de votre niveau de maîtrise des compétences, vous présente chaque cours dans son ordre initial plutôt que selon un parcours adaptatif, vous exclut des analyses de cours auxquelles vos formateurs ont accès et ne formule aucune recommandation ni aucun rappel en fonction de vos activités. Rien d’autre ne change pour vous.",
    object: "S'opposer au profilage",
    since: "Vous vous êtes opposé(e) le {date}.",
    resume: "Retirer mon opposition",
  },
  recipients: {
    title: "Qui a reçu vos données",
    hint: "Lorsque vos données sont rectifiées, effacées ou font l’objet d’une limitation de traitement, ces destinataires en sont informés (art. 19 du RGPD), dans la mesure où l’Academy peut le faire.",
    foldCount: "{count, plural, =0 {Aucun destinataire} other {# destinataires} one {# destinataire}}",
    foldNotices:
      "{count, plural, =0 {Aucune notification envoyée} other {# notifications envoyées} one {# notification envoyée}}",
    kinds: {
      organisation: "{organisation}",
      automation: "Automatisations de {organisation}",
      hr_system: "Système RH de {organisation}",
      chat: "{name} de {organisation}",
      calendar: "Votre abonnement au calendrier auprès de {organisation}",
      ai_service: "Service d’IA : {name}",
    },
    organisation: {
      member: "Vous êtes membre.",
      learner: "Vous y suivez des cours.",
    },
    ai: {
      platform: "Pour l’IA de la plateforme.",
      organisation: "Pour l’IA de votre organisation.",
    },
    automations:
      "{count, plural, other {# automatisations reçoivent des événements concernant des personnes.} one {# automatisation reçoit des événements concernant des personnes.}}",
    notified: {
      notice: "Notification envoyée à ses administrateurs",
      event: "Informé automatiquement",
      not_automatic: "Non communiqué automatiquement",
    },
    notAutomaticHint:
      "L’Academy ne peut pas en informer les systèmes internes de votre organisation ni votre agenda : c’est à votre organisation de le faire. Conformément à leurs conditions d’utilisation, les services d’IA ne conservent aucune donnée au-delà de la réponse fournie.",
    none: "Personne pour l'instant.",
    notices: "Notifications envoyées",
    changes: {
      rectified: "Modification",
      erased: "Effacement",
      restricted: "Limitation",
      restriction_lifted: "Levée de la limitation",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "L’équipe de la plateforme",
  },
} satisfies Widen<typeof en>;
