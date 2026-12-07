/** The mail texts in fr, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const FR_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} poursuit un traitement de vos données`,
    intro: (v) =>
      `Vous avez limité le traitement de vos données. ${v.organisation} a enregistré une exception pour ${purposeName("fr", v.topic)} : ce traitement se poursuit malgré la limitation (art. 18, par. 2, du RGPD). Motif indiqué :`,
    button: "Voir mes données",
    expiry: "Tout ce que couvre par ailleurs votre limitation reste limité.",
    ignore:
      "Vous recevez cet e-mail parce que vous avez limité le traitement de vos données. Si vous n'êtes pas d'accord, faites-le savoir, par exemple dans un ticket d'assistance.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} lèvera la limitation de vos données le ${v.when ?? ""}`,
    intro: (v) =>
      `Vous avez limité le traitement de vos données. ${v.organisation} a examiné votre demande et lèvera la limitation le ${v.when ?? ""}, pour les traitements dont elle est responsable (art. 18, par. 3, du RGPD). Motif indiqué :`,
    button: "Voir mes données",
    expiry:
      "D'ici là, la limitation reste en place. Si vous n'êtes pas d'accord, dites-le avant cette date ; vous pouvez aussi modifier ou lever vous-même votre limitation dans Mon compte → Mes données.",
    ignore: "Vous recevez cet e-mail parce que la loi impose de vous informer avant la levée d'une limitation.",
  },
  notice_received: {
    subject: (v) => `Votre signalement n° ${v.count ?? ""} : reçu`,
    intro: (v) =>
      `Nous avons reçu votre signalement concernant « ${v.topic ?? ""} » le ${v.when ?? ""}. ${v.organisation} l'examine et vous communiquera sa décision.`,
    button: "Ouvrir l'Academy",
    expiry: "Conservez ce numéro : il désigne votre signalement si vous nous écrivez à ce sujet.",
    ignore: "Vous recevez cet e-mail parce que vous avez signalé un contenu. Si ce n'est pas vous, ignorez-le.",
  },
  notice_decided: {
    subject: (v) => `Votre signalement n° ${v.count ?? ""} : décision`,
    intro: (v) => `${v.organisation} a statué sur votre signalement concernant « ${v.topic ?? ""} » (${v.when ?? ""}).`,
    button: "Demander un réexamen",
    expiry: "Indiquez le numéro si vous nous écrivez à ce sujet.",
    ignore: "Vous recevez cet e-mail parce que vous avez signalé un contenu.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation} : une décision concernant « ${v.topic ?? ""} »`,
    intro: (v) =>
      `${v.organisation} a ${statementActionName("fr", v.inviter)} (${v.when ?? ""}). En voici les motifs (art. 17 du règlement sur les services numériques) :`,
    button: "Demander un réexamen",
    expiry: "Conservez cet exposé des motifs.",
    ignore: "Vous recevez cet e-mail parce que la décision vous concerne, vous ou votre contenu.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation} : nouveau signalement d'un contenu`,
    intro: (v) =>
      `Quelqu'un a signalé un contenu de ${v.organisation} le ${v.when ?? ""}. Veuillez l'examiner dans l'Academy et décider de la suite à lui donner. S'il est encore ouvert après ${v.count ?? ""} jours, l'équipe de la plateforme décide.`,
    button: "Voir les contenus signalés",
    expiry:
      "Pour protéger la vie privée, cet e-mail ne contient pas les détails ; vous les voyez dans l'Academy après vous être connecté.",
    ignore: "Vous recevez cet e-mail parce que vous êtes administrateur de votre organisation dans l'Academy.",
  },
  support_action: {
    subject: (v) => `${v.organisation} : notre support a ${supportActionName("fr", v.topic)}`,
    intro: (v) =>
      `Le support de la plateforme a ${supportActionName("fr", v.topic)} le ${v.when ?? ""} (votre compte sur ${v.organisation}). Nous vous informons de chaque modification de ce type, afin que vous remarquiez celle que vous n'auriez pas demandée.`,
    button: "Signaler, si ce n'était pas vous",
    expiry: "Si vous l'avez demandé, rien d'autre n'est nécessaire.",
    ignore:
      "Si vous ne l'avez pas demandé, signalez-le-nous immédiatement avec le bouton ci-dessus (connectez-vous, changez votre mot de passe, configurez de nouveau votre seconde étape). Si vous ne pouvez pas vous connecter, utilisez le formulaire de contact de notre site.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation} : le support de la plateforme est intervenu sur le compte d’un membre`,
    intro: (v) =>
      `Le ${v.when ?? ""}, l’équipe de support de la plateforme est intervenue sur le compte de ${v.inviter ?? ""} dans ${v.organisation} : ${supportAdminActionName("fr", v.topic)}. C’est votre organisation qui décide pour ses membres ; nous informons ses administrateurs globaux de chaque intervention.`,
    button: "Ouvrir le journal d’audit",
    expiry: "Le journal d’audit de votre organisation conserve l’intervention avec sa référence.",
    ignore:
      "Vous recevez cet e-mail parce que vous êtes administrateur global de votre organisation. Si personne dans votre organisation ne l’a demandé, répondez immédiatement au ticket ou déposez une réclamation.",
  },
  unsubscribe: {
    line: "Vous recevez cet e-mail parce que vous l'avez accepté. Pour ne plus le recevoir, désabonnez-vous en un clic, sans vous connecter :",
    link: "Se désabonner",
  },
  companion_news: {
    subject: () => "Votre compagnon d’apprentissage a du nouveau pour vous",
    intro: () =>
      "Votre compagnon d’apprentissage a du nouveau pour vous. Ouvrez-le pour le voir ; pour protéger vos données, cet e-mail ne le dit pas.",
    button: "Ouvrir le compagnon",
    expiry: "Vous recevez au plus un tel e-mail par jour.",
    ignore: "Vous pouvez désactiver ces e-mails dans « Ce que le compagnon sait de moi ».",
  },
  hr_sync_failed: {
    subject: () => "La synchronisation RH nécessite votre attention",
    intro: () =>
      "La synchronisation RH n’a pas pu se terminer en toute sécurité. Les données de l’exécution échouée n’ont pas été appliquées. Consultez le journal dans l’administration et créez un nouvel aperçu si nécessaire.",
    button: "Ouvrir les paramètres RH",
    expiry: "Vous recevez au maximum une alerte par jour jusqu’à une exécution réussie.",
    ignore: "Vous recevez ce message en tant qu’administrateur de l’organisation.",
  },
  purchase_confirmed: {
    subject: (v) => `Votre achat : ${v.topic ?? ""}`,
    intro: (v) =>
      `Merci : vous avez acheté « ${v.topic ?? ""} » auprès de ${v.organisation}. Cet e-mail confirme votre achat ; veuillez le conserver.`,
    button: "Ouvrir",
    expiry: "Vos factures et reçus se trouvent sous « Achats et factures ».",
    ignore: "Vous recevez cet e-mail parce que vous avez effectué cet achat.",
  },
  contract_new_version: {
    subject: (v) => `Nouvelle version : ${v.topic ?? ""}`,
    intro: (v) =>
      `« ${v.topic ?? ""} » entre ${v.organisation} et nous a une nouvelle version. Elle prend effet le ${v.when ?? ""}. Veuillez la lire et l’accepter sous Organisation → Contrats.`,
    button: "Ouvrir les contrats",
    expiry: "Jusque-là, vous pouvez résilier à la place (Conditions pour les organisations, § 14).",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  contract_to_accept: {
    subject: (v) => `À accepter : ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} utilise l’Academy selon « ${v.topic ?? ""} ». Un administrateur global l’accepte sous Organisation → Contrats.`,
    button: "Ouvrir les contrats",
    expiry: "La vente via la place de marché nécessite l’acceptation des Conditions pour les organisations.",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  restriction_notice: {
    subject: (v) => `Une décision concernant ${v.organisation} : ${v.topic ?? ""}`,
    intro: (v) =>
      `Nous avons pris une décision concernant ${v.organisation} : ${v.topic ?? ""}, à partir du ${v.when ?? ""}. Voici nos motifs :`,
    button: "Répondre ou réclamer",
    expiry: "Vous pouvez clarifier les faits et contester la décision ; nous répondons sous 14 jours.",
    ignore:
      "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation (Conditions pour les organisations, § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Levée : ${v.topic ?? ""}`,
    intro: (v) => `Nous avons levé notre décision concernant ${v.organisation} : ${v.topic ?? ""}.`,
    button: "Ouvrir les contrats",
    expiry: "Rien d’autre ne change.",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  mascot_block_lifted: {
    subject: (v) => `Blocage levé : ${v.topic ?? ""}`,
    intro: (v) =>
      `Nous avons levé notre blocage de la mascotte de ${v.organisation} : ${v.topic ?? ""}. Les personnes de votre organisation la voient de nouveau telle que vous l’avez configurée.`,
    button: "Ouvrir la mascotte",
    expiry: "Rien d’autre ne change.",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} sera supprimée le ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} a quitté l’Academy et le délai pour récupérer ses données est écoulé. Le ${v.when ?? ""}, nous supprimons l’organisation avec toutes ses données : les comptes de ses membres, les cours, les médias, les justificatifs et les paramètres. Les vidéos IA que l’Academy a créées chez HeyGen ou Synthesia, ainsi que les contextes LiveAvatar, y sont supprimés dans la mesure où leur API le permet.`,
    button: "Exporter les données maintenant",
    expiry:
      "D’ici là, vous pouvez encore vous connecter et tout exporter sous Organisation → Contrats. Les factures et justificatifs de paiement que la loi nous oblige à conserver le sont pendant cette durée.",
    ignore:
      "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation (Conditions pour les organisations, § 11 et § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation} : les conditions de la place de marché changent le ${v.when ?? ""}`,
    intro: (v) =>
      `Les conditions de vente via la place de marché de la plateforme changent pour ${v.organisation}. La modification prend effet le ${v.when ?? ""} et s’applique aux ventes conclues à partir de cette date. Ce qui change :`,
    button: "Ouvrir ventes et paiements",
    expiry:
      "D’ici là, vous pouvez cesser de vendre via la place de marché ou résilier les Conditions pour les organisations avec effet à la date de la modification (§ 14).",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation} : la modification annoncée des conditions de la place de marché est retirée`,
    intro: (v) =>
      `La modification des conditions de la place de marché que nous avions annoncée pour ${v.organisation}, avec effet le ${v.when ?? ""}, n’aura pas lieu. Vos conditions restent inchangées.`,
    button: "Ouvrir ventes et paiements",
    expiry: "Rien ne change pour vos ventes.",
    ignore: "Vous recevez cet e-mail en tant qu’administrateur global de l’organisation.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} a été supprimée`,
    intro: (v) =>
      `Nous avons supprimé ${v.organisation} de l’Academy le ${v.when ?? ""}, avec ses données, ses fichiers et les comptes de ses membres.`,
    button: "Ouvrir l’Academy",
    expiry:
      "Les factures et justificatifs de paiement que la loi nous oblige à conserver le sont pendant cette durée. Ce que HeyGen ou Synthesia n’ont pas pu supprimer via leur API reste dans votre compte chez eux jusqu’à ce que vous le supprimiez.",
    ignore:
      "Vous recevez cet e-mail en tant qu’ancien administrateur global de l’organisation ; il confirme la suppression (Conditions pour les organisations, § 11, al. 3).",
  },
  export_ready: {
    subject: (v) => `L’export de ${v.organisation} est prêt`,
    intro: (v) =>
      `L’export de toutes les données de ${v.organisation} dans l’Academy est prêt à être téléchargé. Il reste disponible jusqu’au ${v.when ?? ""}.`,
    button: "Télécharger l’export",
    expiry: "Conservez-le en lieu sûr : il contient des données personnelles de vos membres.",
    ignore: "Vous recevez cet e-mail parce que vous avez demandé l’export.",
  },
  maintenance_announced: {
    subject: (v) => `Maintenance prévue de l’Academy : ${v.when ?? ""}`,
    intro: (v) =>
      `Le ${v.when ?? ""}, nous assurons la maintenance de l’Academy. Pendant ce temps, elle n’est pas disponible : vous ne pouvez pas vous connecter, et toutes les personnes connectées sont déconnectées automatiquement au début de la maintenance.`,
    button: "Ouvrir l’Academy",
    expiry:
      "Nous vous écrirons si la date change. Si nous terminons plus tôt, vous pourrez vous reconnecter immédiatement.",
    ignore:
      "Vous recevez cet e-mail parce que vous avez un compte dans l’Academy. Les avis sur le fonctionnement du service vous parviennent quels que soient vos paramètres de notification.",
  },
  maintenance_changed: {
    subject: (v) => `Nouvelle date pour la maintenance de l’Academy : ${v.when ?? ""}`,
    intro: (v) =>
      `Nous avons déplacé la maintenance de l’Academy que nous vous avions annoncée. Elle a désormais lieu le ${v.when ?? ""}. Pendant ce temps, l’Academy n’est pas disponible, et toutes les personnes connectées sont déconnectées automatiquement au début.`,
    button: "Ouvrir l’Academy",
    expiry:
      "Nous vous écrirons si la date change. Si nous terminons plus tôt, vous pourrez vous reconnecter immédiatement.",
    ignore:
      "Vous recevez cet e-mail parce que vous avez un compte dans l’Academy. Les avis sur le fonctionnement du service vous parviennent quels que soient vos paramètres de notification.",
  },
  maintenance_cancelled: {
    subject: () => "Maintenance de l’Academy annulée",
    intro: (v) =>
      `La maintenance de l’Academy prévue le ${v.when ?? ""} n’a pas lieu. Vous pouvez utiliser l’Academy comme d’habitude.`,
    button: "Ouvrir l’Academy",
    expiry: "Rien d’autre ne change.",
    ignore:
      "Vous recevez cet e-mail parce que vous avez un compte dans l’Academy. Les avis sur le fonctionnement du service vous parviennent quels que soient vos paramètres de notification.",
  },
  maintenance_live_affected: {
    subject: (v) => `Votre session en direct et la maintenance de l’Academy : ${v.when ?? ""}`,
    intro: (v) =>
      `L’Academy est en maintenance le ${v.when ?? ""}. Ces sessions en direct auxquelles vous prenez part tombent pendant cette période, et leur salle en direct n’est alors pas disponible :`,
    button: "Ouvrir l’Academy",
    expiry: "Nous vous écrirons à nouveau si l’horaire de la maintenance change.",
    ignore:
      "Vous recevez cet e-mail parce que vous animez ces sessions, y présentez ou y participez. Les avis concernant le fonctionnement du service vous parviennent quels que soient vos réglages de notification.",
  },
  maintenance: {
    save: (start) =>
      `Veuillez enregistrer votre travail à temps et vous déconnecter avant ${start}. Ce qui n’est pas enregistré au début de la maintenance (un texte ouvert dans l’éditeur, une réponse à un test, une conversation en cours) est perdu.`,
    courses:
      "Les cours en cours de création s’interrompent et reprennent d’eux-mêmes ensuite ; les nouveaux démarrent après la maintenance.",
    lab: "L’état de votre environnement de lab est sauvegardé au début de la maintenance.",
    live: "Les sessions et rendez-vous en direct prévus pendant ce temps n’ont pas lieu.",
    liveHost:
      "Vous animez ou présentez au moins l’une d’elles : veuillez la déplacer à un autre moment ou l’annuler, afin que les participants soient prévenus à temps. L’Academy les en informe alors.",
    liveGuest:
      "C’est l’animateur de la session qui décide de la déplacer ; l’Academy vous prévient le cas échéant. D’ici là, merci de tenir compte de la maintenance dans votre planning.",
    payments: "Aucun paiement n’est possible pendant ce temps.",
    note: (n) => `De la part de l’équipe Academy : ${n}`,
  },
  hello: (n) => `Bonjour ${n},`,
  fallback: "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :",
  replyByMail: "Répondez à cet e-mail pour répondre dans le ticket ; écrivez au-dessus du texte cité.",
  calendar: {
    attached: "L’entrée de calendrier est jointe ; votre calendrier la met à jour en cas de changement.",
    outlook: "Le rendez-vous figure dans votre calendrier Outlook.",
    removed: "Le fichier de calendrier joint retire le rendez-vous de votre calendrier.",
    removed_outlook: "Le rendez-vous a été retiré de votre calendrier Outlook.",
  },
  rescheduled: {
    subject: (v) => `Modifié : ${v.topic ?? ""}`,
    intro: (v) =>
      `« ${v.topic ?? ""} » avec ${v.organisation} a changé. La session a désormais lieu le ${v.when ?? ""}.`,
    button: "Ouvrir la session",
    expiry: "Votre inscription reste valable.",
    ignore: "Vous recevez cet e-mail parce que vous êtes inscrit.",
  },
  mentoring_booked: {
    subject: (v) => `Mentorat réservé : ${v.when ?? ""}`,
    intro: (v) =>
      `Un rendez-vous de mentorat avec ${v.inviter ?? ""} est réservé pour le ${v.when ?? ""}${v.topic ? ` : « ${v.topic} »` : "."}`,
    button: "Ouvrir le mentorat",
    expiry: "À l’heure de début, le lien vous mène dans l’appel.",
    ignore: "Vous ne pouvez pas ? Annulez le rendez-vous dans l’espace de mentorat.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentorat annulé : ${v.when ?? ""}`,
    intro: (v) => `Le rendez-vous de mentorat avec ${v.inviter ?? ""} le ${v.when ?? ""} a été annulé.`,
    button: "Ouvrir le mentorat",
    expiry: "Vous pouvez réserver un nouveau rendez-vous dans l’espace.",
    ignore: "Vous recevez cet e-mail parce que ce rendez-vous était le vôtre.",
  },
  magic: {
    subject: (v) => `Votre lien de connexion à ${v.organisation}`,
    intro: (v) =>
      `Cliquez sur le bouton ci-dessous pour vous connecter à ${v.organisation}. Aucun mot de passe n'est nécessaire.`,
    button: "Se connecter",
    expiry: "Le lien ne fonctionne qu'une fois et expire dans 15 minutes.",
    ignore: "Si vous n'avez rien demandé, vous pouvez ignorer cet e-mail.",
  },
  reset: {
    subject: () => "Choisissez un nouveau mot de passe",
    intro: (v) =>
      `Quelqu'un (vous, nous l'espérons) a demandé à réinitialiser votre mot de passe pour ${v.organisation}.`,
    button: "Choisir un nouveau mot de passe",
    expiry: "Le lien ne fonctionne qu'une fois et expire dans 1 heure.",
    ignore: "Si vous n'avez rien demandé, ignorez cet e-mail : votre mot de passe reste inchangé.",
  },
  invite: {
    subject: (v) => `Invitation à rejoindre ${v.organisation}`,
    intro: (v) => `${v.inviter ?? "Votre organisation"} vous invite à apprendre avec ${v.organisation} sur Academy.`,
    button: "Accepter l'invitation",
    expiry: "L'invitation est valable 7 jours.",
    ignore: "Si vous n'attendiez pas cette invitation, vous pouvez ignorer cet e-mail.",
  },
  message: {
    subject: (v) => `Nouveau message de ${v.inviter ?? v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Quelqu'un"} vous a écrit sur ${v.organisation}${v.topic ? ` : « ${v.topic} »` : "."}`,
    button: "Lire le message",
    expiry: "Répondez dans Academy : les réponses à cet e-mail ne sont pas transmises.",
    ignore: "Vous recevez un e-mail par conversation tant que vous ne l'avez pas lue.",
  },
  registered: {
    subject: (v) => `Vous êtes inscrit : ${v.topic ?? ""}`,
    intro: (v) => `Vous êtes inscrit à « ${v.topic ?? ""} » avec ${v.organisation} le ${v.when ?? ""}.`,
    button: "Ouvrir la session",
    expiry: "À partir de l'heure de début, le lien vous mène dans la session ; avant, sur sa page d'attente.",
    ignore: "Vous ne pouvez pas venir ? Annulez votre inscription sur la page de la session.",
  },
  sso_expiry: {
    subject: (v) => `Connexion d'entreprise de ${v.organisation} : le secret client expire le ${v.when ?? ""}`,
    intro: (v) =>
      `Le secret client de la connexion d'entreprise « ${v.topic ?? ""} » de ${v.organisation} expire le ${v.when ?? ""}. Ensuite, vos collaborateurs ne pourront plus se connecter avec leur compte d'entreprise. Créez un nouveau secret dans votre inscription d'application et saisissez-le sous Administration → Connexion.`,
    button: "Ouvrir la connexion",
    expiry: "Vous recevez ce rappel une fois par secret.",
    ignore: "Vous le recevez en tant qu'administrateur de l'organisation.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation} : un webhook a été mis en pause`,
    intro: (v) =>
      `Les envois vers le webhook ${v.topic ?? ""} de ${v.organisation} ont échoué pendant trois jours ; la plateforme l'a donc mis en pause. Plus rien n'est mis en attente pour lui. Vérifiez le serveur destinataire, puis réactivez le webhook sous Administration → Intégrations → Webhooks ; vous pouvez y renvoyer les envois échoués.`,
    button: "Ouvrir les webhooks",
    expiry: "Vous recevez ce message une fois à chaque pause.",
    ignore: "Vous le recevez en tant qu'administrateur de l'organisation.",
  },
} satisfies Partial<Lang>;
