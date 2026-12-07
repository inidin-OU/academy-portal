/** The mail texts in fr, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** French subjects, messages and action labels for training, plan administration and account events. */
export const FR_2 = {
  training_assigned: {
    subject: (v) => `Formation obligatoire : ${v.topic ?? ""} d'ici le ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} vous demande de suivre la formation « ${v.topic ?? ""} » d'ici le ${v.when ?? ""}.`,
    button: "Commencer la formation",
    expiry: "Nous vous le rappellerons avant l'échéance.",
    ignore:
      "Vous recevez cet e-mail car vous faites partie d'une équipe de votre organisation qui impose cette formation.",
  },
  training_suggested: {
    subject: (v) => `Formation recommandée : ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} vous recommande la formation « ${v.topic ?? ""} ». Elle est facultative.`,
    button: "Ouvrir la formation",
    expiry: "Aucun rappel ne suit pour les formations facultatives.",
    ignore: "Vous recevez cet e-mail car vous faites partie d'une équipe de votre organisation.",
  },
  training_due: {
    subject: (v) => `Rappel : ${v.topic ?? ""} est à faire pour le ${v.when ?? ""}`,
    intro: (v) =>
      `Votre formation obligatoire « ${v.topic ?? ""} » chez ${v.organisation} est à terminer pour le ${v.when ?? ""}. Merci de la suivre à temps.`,
    button: "Continuer la formation",
    expiry: "Les rappels s'arrêtent dès que vous avez terminé le cours.",
    ignore: "Vous recevez cet e-mail car votre organisation impose cette formation.",
  },
  training_overdue: {
    subject: (v) => `En retard : ${v.topic ?? ""}`,
    intro: (v) =>
      `Votre formation obligatoire « ${v.topic ?? ""} » chez ${v.organisation} était à terminer pour le ${v.when ?? ""}. Merci de la suivre au plus vite.`,
    button: "Terminer la formation",
    expiry: "Ce rappel arrive chaque semaine jusqu'à ce que la formation soit faite.",
    ignore: "Vous recevez cet e-mail car votre organisation impose cette formation.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation} : ${v.topic ?? "0"} formations obligatoires en retard`,
    intro: (v) =>
      `Chez ${v.organisation}, ${v.topic ?? "0"} formations obligatoires sont en retard. L'aperçu montre qui doit encore suivre quelle formation.`,
    button: "Ouvrir l'aperçu",
    expiry: "Vous recevez cet aperçu le lundi tant que des formations sont en retard.",
    ignore: "Vous le recevez en tant qu'administrateur de l'organisation.",
  },
  premium_started: {
    subject: (v) => `${v.organisation} : votre abonnement Pro`,
    intro: () =>
      `merci d'avoir réservé Pro. Voici votre confirmation de contrat avec ce que vous avez réservé ; conservez cet e-mail.`,
    button: "Ouvrir Pro",
    expiry: "Vous pouvez résilier à tout moment sous « Mon compte » → « Contrats » ; les conditions disent comment.",
    ignore: "Si vous n'avez pas réservé Pro, rétractez-vous avec le lien ci-dessus ou répondez-nous.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation} : votre essai gratuit de Pro se termine le ${v.when ?? ""}`,
    intro: (v) =>
      `Votre essai gratuit de Pro se termine le ${v.when ?? ""}. Ensuite il coûte ${v.topic ?? ""}. Si vous ne souhaitez pas continuer, résiliez avant ; rien ne sera prélevé.`,
    button: "Ouvrir Pro",
    expiry: "Résiliez sous « Mon compte » → « Contrats » ; les conditions disent comment.",
    ignore: "Vous recevez cet e-mail parce que votre essai se termine.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation} : votre première année Pro se termine le ${v.when ?? ""}`,
    intro: (v) =>
      `Votre première année Pro se termine le ${v.when ?? ""}. Ensuite Pro continue chaque mois à ${v.topic ?? ""}, résiliable à tout moment pour la fin du mois. Si vous ne souhaitez pas continuer, résiliez d'ici le ${v.when ?? ""}.`,
    button: "Ouvrir Pro",
    expiry: "Résiliez sous « Mon compte » → « Contrats » ; les conditions disent comment.",
    ignore: "Vous recevez cet e-mail parce que la première année de votre formule annuelle se termine.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation} : votre résiliation de Pro`,
    intro: (v) =>
      `nous avons reçu votre résiliation de Pro le ${v.when ?? ""}. Pro prend fin le ${v.topic ?? ""} ; rien ne sera prélevé ensuite. D'ici là, vous pouvez tout utiliser et annuler la résiliation sur votre page Pro.`,
    button: "Ouvrir Pro",
    expiry: "Conservez cet e-mail comme confirmation de votre résiliation.",
    ignore: "Si vous n'avez pas résilié, annulez-la sur votre page Pro ou répondez-nous.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation} : votre rétractation de Pro`,
    intro: (v) =>
      `nous avons reçu votre rétractation du contrat Pro le ${v.when ?? ""}. Votre abonnement est terminé.${v.topic ? ` ${v.topic} vous seront remboursés sur votre moyen de paiement sous 14 jours.` : " Rien n'a été prélevé."}`,
    button: "Ouvrir Pro",
    expiry: "Conservez cet e-mail comme confirmation de votre rétractation.",
    ignore: "Si vous ne vous êtes pas rétracté, répondez à cet e-mail.",
  },
  premium_review: {
    subject: (v) => `${v.organisation} : nous avons reçu votre déclaration concernant Pro`,
    intro: (v) =>
      `nous avons reçu votre déclaration concernant votre contrat Pro le ${v.when ?? ""}. ${v.topic ?? ""} Notre équipe l'examine et revient vers vous.`,
    button: "Ouvrir Pro",
    expiry: "Conservez cet e-mail comme accusé de réception.",
    ignore: "Si vous ne l'avez pas envoyée, répondez à cet e-mail.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: nous avons reçu votre déclaration`,
    intro: (v) => `Nous avons reçu votre déclaration concernant votre contrat le ${v.when ?? ""}. ${v.topic ?? ""}`,
    button: "Ouvrir les achats",
    expiry: "Conservez cet e-mail comme accusé de réception.",
    ignore: "Si vous ne l'avez pas envoyée, répondez à cet e-mail.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation} : un versement de la place de marché attend vos données de vendeur`,
    intro: (v) =>
      `${v.organisation} a de l’argent issu de ventes via la place de marché de la plateforme, mais le versement attend : les données de vendeur dont la plateforme a besoin ne sont pas encore complètes (ou l’autofacturation n’est pas acceptée). Complétez-les sous Ventes et paiements ; le prochain versement les inclura.`,
    button: "Ouvrir les données du vendeur",
    expiry: "Vous recevez ce message lorsqu’un versement laisse votre organisation de côté pour cette raison.",
    ignore: "Vous le recevez en tant qu’administrateur de l’organisation.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Le changement de forfait prévu a été annulé`,
    intro: (v) =>
      `L’option « ${v.topic ?? ""} » nécessite encore votre forfait actuel. Le changement prévu pour le ${v.when ?? ""} et les résiliations associées ont été annulés.`,
    button: "Consulter le forfait et les options",
    expiry: "Choisissez une autre date ou résiliez l’option avant de reprogrammer le changement.",
    ignore: "Vous recevez ce message en tant que responsable de l’administration de l’organisme.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation} : ${v.count ?? 0} % d'un quota atteint`,
    intro: (v) =>
      `${v.organisation} a atteint ce mois-ci ${v.count ?? 0} % du quota « ${v.topic ?? ""} » de sa formule (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "L'apprentissage continue ; les nouveaux fichiers, salles ou participants en direct au-delà du quota sont refusés jusqu'à ce que vous changiez de formule ou libériez de la place." : "Rien ne change encore ; à 100 %, les nouveaux fichiers, salles ou participants en direct au-delà du quota sont refusés."}`,
    button: "Ouvrir formule et utilisation",
    expiry: "Vous recevez ce message une fois par mois et par quota à 80 % et à 100 %.",
    ignore: "Vous le recevez en tant qu'administrateur de l'organisation.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation} : votre formule bêta se termine dans ${v.count} jours`
        : `${v.organisation} : votre formule bêta se termine le ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} teste ${v.topic ?? ""} dans notre bêta fermée. La bêta se termine le ${v.when ?? ""}. D’ici là, vous pouvez choisir votre propre formule sous « Formule », une plus petite aussi : elle remplace aussitôt la formule bêta. Sans formule, ${v.organisation} continue ensuite avec Free ; rien n’est perdu, et vous pouvez souscrire une formule à tout moment.`,
    button: "Choisir une formule",
    expiry:
      "Vous recevez ce message lorsque la fin de la bêta est fixée ou déplacée, puis une fois encore une semaine avant.",
    ignore: "Vous le recevez parce que vous gérez les finances de votre organisation.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation} : votre mois d'apprentissage`,
    intro: () => `voici votre apprentissage en un coup d'œil :`,
    button: "Ouvrir mon analyse",
    expiry: "Vous recevez ce message une fois par mois car vous avez activé le rapport mensuel.",
    ignore: "Vous pouvez le désactiver dans Mon analyse.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Votre compte ${v.organisation} sera supprimé`,
    intro: (v) =>
      `Comme vous l'avez demandé, votre compte sur ${v.organisation} est désormais désactivé : vous êtes déconnecté partout et ne pouvez plus vous connecter. Il sera supprimé définitivement, avec tout son contenu, le ${v.when ?? ""}.`,
    button: "Conserver mon compte",
    expiry: "D'ici là, ce lien annule la suppression, une seule fois. Ensuite, le compte ne pourra plus être restauré.",
    ignore: "Si vous n'avez pas demandé la suppression de votre compte, ouvrez le lien et changez votre mot de passe.",
  },
  account_deleted: {
    subject: (v) => `Votre compte ${v.organisation} a été supprimé`,
    intro: (v) =>
      `Comme demandé, votre compte sur ${v.organisation} et tout son contenu ont été supprimés. Les preuves que vos organisations doivent conserver, comme les formations obligatoires terminées, restent sans votre nom.`,
    button: "Aller sur le site",
    expiry: "Vous pouvez créer un nouveau compte à tout moment.",
    ignore: "Si vous n'avez pas supprimé votre compte, contactez-nous immédiatement.",
  },
  account_inactive: {
    subject: (v) => `Votre compte ${v.organisation} sera supprimé le ${v.when ?? ""}`,
    intro: (v) =>
      `Personne ne s'est connecté à votre compte sur ${v.organisation} depuis près de deux ans. Les comptes gratuits inutilisés pendant 24 mois sont supprimés avec tout leur contenu. Si vous ne vous connectez pas, nous supprimerons le vôtre le ${v.when ?? ""}.`,
    button: "Se connecter pour le garder",
    expiry:
      "Une seule connexion suffit : les 24 mois recommencent. Les documents que la loi nous oblige à conserver, comme les factures, sont conservés pendant cette durée.",
    ignore: "Si vous n'avez plus besoin du compte, vous n'avez rien à faire.",
  },
  account_inactive_erased: {
    subject: (v) => `Votre compte ${v.organisation} a été supprimé`,
    intro: (v) =>
      `Personne ne s'est connecté à votre compte sur ${v.organisation} pendant 24 mois. Comme annoncé il y a 30 jours, nous l'avons supprimé avec tout son contenu. Les preuves que vos organisations doivent conserver, comme les formations obligatoires terminées, restent sans votre nom.`,
    button: "Aller sur le site",
    expiry:
      "Vous pouvez créer un nouveau compte à tout moment. Les factures que la loi nous oblige à conserver sont conservées pendant cette durée.",
    ignore: "Vous recevez cet e-mail parce que le compte avait été créé avec cette adresse.",
  },
  passkey_added: {
    subject: (v) => `Nouvelle clé d’accès pour votre compte chez ${v.organisation}`,
    intro: (v) =>
      `Une nouvelle clé d’accès, « ${v.topic ?? ""} », vient d’être ajoutée à votre compte chez ${v.organisation}. Elle permet de se connecter sur cet appareil avec l’empreinte, le visage ou le code de l’appareil.`,
    button: "Voir vos clés d’accès",
    expiry: "Vos autres clés d’accès restent valables.",
    ignore:
      "Ce n’était pas vous ? Supprimez immédiatement la clé d’accès dans Mon compte → Sécurité et changez votre mot de passe.",
  },
  device_paired: {
    subject: (v) => `Nouvel appareil connecté à votre compte chez ${v.organisation}`,
    intro: (v) =>
      `L’application Learning Companion sur « ${v.topic ?? ""} » vient d’être connectée à votre compte chez ${v.organisation}. Elle peut désormais afficher vos cours, messages et rendez-vous sur cet appareil.`,
    button: "Voir vos appareils",
    expiry: "Vos autres appareils restent connectés.",
    ignore:
      "Ce n’était pas vous ? Déconnectez immédiatement l’appareil dans Mon compte → Appareils et changez votre mot de passe.",
  },
  email_change_confirm: {
    subject: (v) => `Confirmez votre nouvelle adresse e-mail chez ${v.organisation}`,
    intro: (v) =>
      `Vous avez demandé à vous connecter désormais à ${v.organisation} avec ${v.topic ?? "cette adresse"}. Confirmez-le avec le bouton ci-dessous pendant que vous êtes connecté à votre compte. D’ici là, votre ancienne adresse reste inchangée.`,
    button: "Confirmer l’adresse",
    expiry:
      "Le lien fonctionne une seule fois, pendant 24 heures, et seulement si vous êtes connecté au compte qui a fait la demande.",
    ignore: "Si vous n’avez rien demandé, ignorez cet e-mail : rien ne change.",
  },
  email_change_taken: {
    subject: (v) => `Quelqu’un a voulu utiliser cette adresse e-mail chez ${v.organisation}`,
    intro: (v) =>
      `Une personne connectée à un compte chez ${v.organisation} a demandé à se connecter désormais avec cette adresse. Cette adresse a déjà un compte chez ${v.organisation} ; rien n’a donc été modifié.`,
    button: "Se connecter",
    expiry:
      "Si c’était vous : connectez-vous avec cette adresse, ou supprimez d’abord l’autre compte et refaites la demande.",
    ignore: "Si ce n’était pas vous, vous n’avez rien à faire ; votre compte reste tel quel.",
  },
  email_change_notice: {
    subject: (v) => `L’adresse e-mail de votre compte chez ${v.organisation} a été modifiée`,
    intro: (v) =>
      `L’adresse avec laquelle vous vous connectez à ${v.organisation} vient d’être remplacée par ${v.topic ?? ""}, avec une confirmation depuis la nouvelle adresse. Si ce n’était pas vous, répondez immédiatement à cet e-mail ou écrivez-nous${v.inviter ? ` à ${v.inviter}` : ""} : nous vérifions qu’il s’agit bien de vous et rétablissons votre adresse.`,
    button: "Nous écrire",
    expiry:
      "Vous avez été déconnecté de vos appareils. Désormais, vous vous connectez avec la nouvelle adresse ; celle-ci ne recevra plus d’e-mails concernant le compte.",
    ignore: "Si c’était vous, vous n’avez rien d’autre à faire.",
  },
  email_changed: {
    subject: (v) => `Votre adresse e-mail chez ${v.organisation} a changé`,
    intro: (v) =>
      `${v.inviter ?? "Un administrateur"} a changé l’adresse e-mail avec laquelle vous vous connectez à ${v.organisation}. C’est désormais ${v.topic ?? ""} ; votre mot de passe reste le même.`,
    button: "Se connecter",
    expiry: "Vous avez été déconnecté de vos appareils.",
    ignore: "Si vous ne vous y attendiez pas, contactez immédiatement les administrateurs de votre organisation.",
  },
  voucher: {
    subject: (v) => `Un bon de ${v.organisation}`,
    intro: (v) =>
      `${v.organisation} vous offre un bon pour votre prochaine réservation. Votre code : ${v.topic ?? ""}${v.when ? ` (valable jusqu'au ${v.when})` : ""}. Saisissez-le lors de la réservation ; vous le trouvez aussi dans Mon apprentissage.`,
    button: "Voir les offres",
    expiry: "Ce bon vous est réservé.",
    ignore:
      "Vous recevez cet e-mail car vous avez accepté les messages de cette organisation. Vous pouvez le retirer dans Mon apprentissage.",
  },
  platform_invite: {
    subject: (v) => `Invitation dans l’équipe de ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Un administrateur"} vous a ajouté à l’équipe qui gère ${v.organisation}${v.topic ? ` en tant que ${v.topic}` : ""}. Choisissez un mot de passe pour vous connecter.`,
    button: "Choisir un mot de passe",
    expiry: "Le lien fonctionne une fois et expire dans 24 heures.",
    ignore: "Si vous ne vous y attendiez pas, ignorez cet e-mail : rien ne se passe sans le lien.",
  },
  course_sources_changed: {
    subject: (v) => `Les sources de « ${v.topic ?? ""} » ont changé`,
    intro: (v) =>
      `Des documents à partir desquels des leçons de « ${v.topic ?? ""} » chez ${v.organisation} ont été rédigées ont changé ou ont été supprimés (${v.count ?? 1} ${v.count === 1 ? "leçon" : "leçons"}). Vérifiez-les, faites-les rédiger à nouveau ou confirmez qu'elles sont toujours à jour.`,
    button: "Vérifier le cours",
    expiry: "L'avertissement se ferme dès que chaque leçon signalée est mise à jour ou confirmée.",
    ignore: "Vous recevez cet e-mail car vous vous occupez de ce cours.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Votre fichier « ${v.topic ?? ""} » a été approuvé`
        : v.when === "rejected"
          ? `Votre fichier « ${v.topic ?? ""} » n'a pas été approuvé`
          : `Votre fichier « ${v.topic ?? ""} » a été supprimé`,
    intro: (v) =>
      v.when === "approved"
        ? `Un administrateur de ${v.organisation} a approuvé votre fichier « ${v.topic ?? ""} ». Il fait désormais partie des connaissances de l'organisation.`
        : v.when === "rejected"
          ? `Un administrateur de ${v.organisation} n'a pas approuvé votre fichier « ${v.topic ?? ""} ». Ce qui en a été lu a été supprimé.`
          : `Personne chez ${v.organisation} n'a statué sur votre fichier « ${v.topic ?? ""} » dans les 30 jours ; ce qui en a été lu a donc été supprimé. Vous pouvez le déposer à nouveau.`,
    button: "Voir vos fichiers",
    expiry: "Le fichier lui-même a été supprimé juste après sa lecture.",
    ignore: "Vous recevez cet e-mail car vous avez déposé ce fichier.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Des fichiers attendent votre décision",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "fichier déposé" : "fichiers déposés"} par des formateurs chez ${v.organisation} ${v.count === 1 ? "attend" : "attendent"} un administrateur. Tant que personne ne décide, ils ne sont pas utilisés ; après 30 jours, ils sont supprimés.`,
    button: "Statuer sur les fichiers",
    expiry: "Vous recevez ceci au plus une fois par jour tant que des fichiers attendent.",
    ignore: "Vous recevez cet e-mail car vous administrez cette organisation.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation} : les personnes venant de votre plateforme d'apprentissage seront supprimées`,
    intro: (v) =>
      `Depuis aujourd'hui, les personnes qui ouvrent un cours de ${v.organisation} depuis une plateforme d'apprentissage (cmi5, LTI) ne sont plus qu'invitées de ce cours et sont supprimées ensuite. Les ${v.count ?? ""} personnes que vos plateformes d'apprentissage ont créées auparavant dans l'Academy seront supprimées avec leur progression le ${v.when ?? ""}. Leurs résultats restent dans votre plateforme d'apprentissage.`,
    button: "Ouvrir l'Academy",
    expiry: "Vous n'avez rien à faire. Qui souhaite garder sa progression peut créer son propre compte Academy.",
    ignore: "Vous recevez cet e-mail parce que vous administrez votre organisation dans l'Academy.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation} : demande externe – est-ce vous ?`,
    intro: (v) =>
      `Quelqu'un a ouvert le cours « ${v.topic ?? ""} » de ${v.organisation} depuis une plateforme d'apprentissage avec l'identifiant que vous avez lié à votre compte Academy. Seulement si c'était vous, confirmez-le dans l'Academy dans les cinq minutes ; le cours s'ouvre alors avec votre propre progression. Si ce n'était pas vous, choisissez « Non » : le lien est bloqué.`,
    button: "Répondre dans l'Academy",
    expiry: "Sans réponse, le cours s'ouvre en tant qu'invité.",
    ignore: "Vous recevez cet e-mail parce que vous avez lié une plateforme d'apprentissage à votre compte Academy.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `Votre rendu « ${v.topic ?? ""} » est réussi`
        : v.when === "failed"
          ? `Votre rendu « ${v.topic ?? ""} » n’est pas réussi`
          : `Votre rendu « ${v.topic ?? ""} » vous a été renvoyé`,
    intro: (v) =>
      v.when === "passed"
        ? `Un formateur ou une formatrice de ${v.organisation} a évalué votre rendu pour « ${v.topic ?? ""} » : réussi.`
        : v.when === "failed"
          ? `Un formateur ou une formatrice de ${v.organisation} a évalué votre rendu pour « ${v.topic ?? ""} » : non réussi. Vous pouvez le rendre à nouveau dans la leçon.`
          : `Un formateur ou une formatrice de ${v.organisation} vous a renvoyé votre rendu pour « ${v.topic ?? ""} » et demande des modifications. Vous pouvez le rendre à nouveau dans la leçon.`,
    button: "Ouvrir la leçon",
    expiry: "Le retour se trouve dans la leçon, pas dans cet e-mail.",
    ignore: "Vous pouvez désactiver ces e-mails sous Mon compte → Notifications et calendrier.",
  },
  cancelled: {
    subject: (v) => `Annulé : ${v.topic ?? ""}`,
    intro: (v) => `« ${v.topic ?? ""} » avec ${v.organisation} le ${v.when ?? ""} a été annulé.`,
    button: "Voir les sessions",
    expiry: "Si vous avez payé, l’organisation vous rembourse.",
    ignore: "Vous recevez cet e-mail parce que vous étiez inscrit.",
  },
  organisation_confirm: {
    subject: (v) => `Confirmez votre adresse e-mail pour créer ${v.organisation}`,
    intro: (v) =>
      `Vous avez demandé à créer ${v.organisation} dans l'Academy. Confirmez votre adresse e-mail : l'organisation, votre compte administrateur et votre connexion ne sont créés qu'à ce moment-là.`,
    button: "Confirmer et créer l'organisation",
    expiry: "Le lien fonctionne une seule fois et expire au bout de 24 heures. Sans lui, rien n'est créé.",
    ignore: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : rien ne se passe sans le lien.",
  },
  welcome: {
    subject: (v) => `Confirmez votre adresse e-mail pour ${v.organisation}`,
    intro: (v) =>
      `Bienvenue sur ${v.organisation} ! Confirmez votre adresse e-mail et choisissez un mot de passe, puis trouvez des cours et commencez à apprendre.`,
    button: "Confirmer et choisir un mot de passe",
    expiry: "Le lien fonctionne une fois et expire dans 24 heures.",
    ignore: "Si vous ne vous êtes pas inscrit, ignorez cet e-mail : rien ne se passe sans le lien.",
  },
} satisfies Partial<Lang>;
