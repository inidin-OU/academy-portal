// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/errors/second-half";
import type { Widen } from "../../../types";

export default {
  wrong_code: "Ce code n’est pas correct. Vérifiez l’heure de votre téléphone, ou utilisez un code de récupération.",
  mfa_expired: "Cela a pris trop de temps. Veuillez recommencer.",
  two_factor_on: "La connexion en deux étapes est déjà activée.",
  two_factor_off: "Activez d’abord la connexion en deux étapes.",
  passkey_failed: "La clé d’accès n’a pas pu être vérifiée. Veuillez réessayer.",
  passkey_expired: "La demande de clé d’accès a pris trop de temps. Veuillez réessayer.",
  passkey_unknown:
    "Cette clé d’accès n’est pas enregistrée ici. Connectez-vous autrement et ajoutez-la dans Mon compte.",
  passkey_exists: "Cette clé d’accès a déjà été ajoutée.",
  method_disabled: "Ce moyen de connexion est désactivé. Utilisez-en un autre.",
  no_organisation: "Passez d’abord à une organisation (dans le menu sous votre photo).",
  agents_off:
    "Votre organisation a désactivé les agents IA. Cette décision est prise par les administrateurs dans Gestion → Sécurité → Agents IA.",
  last_admin:
    "Il doit toujours y avoir au moins un administrateur global. Nommez d’abord quelqu’un d’autre administrateur global.",
  rule_team_grants_role:
    "Cette équipe attribue un rôle : seuls les administrateurs de l’organisation décident qui en fait partie.",
  global_admin_only:
    "Seul un administrateur global attribue ou retire les rôles administrateur global, comptabilité et RH, ou modifie les personnes qui les ont.",
  sign_in_again: "Veuillez vous reconnecter.",
  org_sign_in_disabled: "La connexion entreprise est désactivée sur cette plateforme.",
  connection_exists: "Cet annuaire ou cet émetteur est déjà associé à une organisation.",
  not_tested: "Connectez-vous une fois avec « Tester » avant d’activer la connexion.",
  no_proven_domain: "Validez au moins un domaine de messagerie avant d’activer la connexion.",
  too_many_domains: "Une connexion compte au plus 50 domaines.",
  domain_exists: "Ce domaine fait déjà partie de la connexion.",
  dns_record_missing:
    "L’enregistrement TXT est introuvable pour l’instant. Les changements DNS peuvent prendre du temps ; réessayez plus tard.",
  domain_taken: "Une autre organisation utilise déjà ce domaine pour la connexion.",
  no_company_sign_in:
    "Il n’existe pas de connexion entreprise pour cette adresse. Connectez-vous plutôt avec votre mot de passe ou un lien par e-mail.",
  sso_unavailable:
    "Cette connexion entreprise n’est pas disponible pour le moment. Adressez-vous à l’administrateur de votre organisation.",
  sso_failed:
    "La connexion avec votre compte professionnel n’a pas fonctionné. Réessayez ou adressez-vous à votre administrateur.",
  sso_expired: "La connexion a pris trop de temps. Veuillez recommencer.",
  sso_cancelled: "La connexion a été annulée.",
  sso_wrong_directory: "Ce compte n’appartient pas à l’annuaire d’entreprise associé ici.",
  sso_no_email: "Votre compte professionnel n’a pas transmis d’adresse e-mail.",
  sso_email_unverified:
    "Votre compte professionnel n’a pas confirmé cette adresse e-mail ; il ne peut donc pas se connecter à un compte existant. Adressez-vous à votre administrateur.",
  sso_domain_not_allowed:
    "Votre adresse e-mail n’appartient à aucun domaine utilisé par cette organisation pour la connexion.",
  sso_not_invited:
    "Cette organisation n’accepte que les personnes invitées. Demandez une invitation à son administrateur.",
  sso_discovery_failed:
    "La configuration OpenID du fournisseur n’a pas pu être lue. Vérifiez l’ID de l’annuaire ou l’URL de l’émetteur.",
  company_sign_in:
    "Cette organisation vous connecte avec votre compte professionnel. Utilisez « Se connecter avec votre compte professionnel ».",
  no_administrator_left:
    "Plus aucun administrateur ne pourrait se connecter. Connectez-vous une fois avec votre propre compte professionnel, ou testez la connexion avec celui-ci, avant que la connexion d’entreprise exclusive ne s’applique.",
  knowledge_disabled: "Les sources de connaissances ne sont pas activées pour votre organisation.",
  malware_found: "L'antivirus a trouvé un logiciel malveillant dans le fichier. Il n'a pas été conservé.",
  scan_unavailable: "L'antivirus n'est pas disponible pour le moment. Réessayez dans quelques minutes.",
  scanner_missing:
    "Un problème est survenu : le fichier n'a pas pu être vérifié contre les logiciels malveillants et n'a donc pas été envoyé. Réessayez dans quelques minutes. Si cela se reproduit, contactez le support.",
  too_large_to_scan:
    "Le fichier dépasse ce que l'antivirus lit (100 Mo). Seuls les enregistrements et les films peuvent être plus grands.",
  upload_in_person:
    "Les fichiers sont déposés par une personne dans l'application web, pas par un agent ni un jeton d'accès.",
  copy_protected:
    "Ce PDF est chiffré et protégé contre la copie ; son contenu actif ne peut pas être vérifié. Confirmez que votre organisation peut utiliser son contenu, il sera alors lu.",
  not_copy_protected: "Ce document n’a pas été refusé comme protégé contre la copie.",
  upload_send_again:
    "Un fichier téléversé se confirme en le téléversant à nouveau : Academy ne conserve pas les fichiers.",
  upload_exists: "Un fichier de ce nom existe déjà. Un administrateur peut le remplacer.",
  upload_received: "Ce fichier a déjà été reçu. Déposez-le à nouveau pour une nouvelle version.",
  upload_approved: "Un dépôt approuvé appartient à l'organisation ; un administrateur le supprime.",
  upload_not_read: "Le fichier est encore en cours de lecture. Réessayez dans un instant.",
  batch_too_large: "Trop de fichiers ou trop de données à la fois. Répartissez le dépôt.",
  knowledge_not_allowed: "La plateforme n’a pas autorisé les sources de connaissances pour votre organisation.",
  connector_offline:
    "Le connecteur n’est pas connecté pour le moment. Vérifiez qu’il fonctionne et atteint le portail.",
  connector_timeout: "Le connecteur n’a pas répondu à temps. Réessayez.",
  connector_not_ready:
    "Le connecteur ne s’est pas encore connecté, ses paramètres sont donc inconnus. Démarrez-le d’abord.",
  connector_not_hostable: "Le portail ne peut pas exécuter ce connecteur. Installez-le là où se trouvent vos sources.",
  connector_fetch_failed: "Le connecteur n’a pas fourni l’original.",
  settings_invalid: "Certains paramètres manquent ou ne conviennent pas. Vérifiez les champs.",
  class_not_found: "Une classe choisie n’existe pas.",
  path_outside_root: "Ce chemin se trouve en dehors de ce que le connecteur peut lire.",
  source_unreachable: "Le connecteur n’a pas pu atteindre la source. Détails : {detail}",
  source_denied:
    "La source a refusé l’accès du connecteur. Vérifiez ses identifiants et autorisations. Détails : {detail}",
  not_supported: "Ce connecteur ne peut pas le faire.",
  personal_data: "Les documents contenant des données personnelles restent hors des sources de connaissances.",
  reanalyse_first: "Faites d’abord analyser à nouveau le document.",
  not_analysed: "Le document n’a pas encore été analysé.",
  upload_again: "Un fichier téléversé se relit en le téléversant à nouveau.",
  awaiting_approval: "Approuvez ou refusez le fichier téléversé avant de le relire.",
  topic_exists: "Un thème de ce nom existe déjà.",
  topic_parent_invalid: "Les thèmes s’imbriquent sur un seul niveau, et pas sous eux-mêmes.",
  topic_merge_invalid: "Un thème ne peut pas être fusionné avec lui-même.",
  job_running: "Une proposition est déjà en cours.",
  team_exists: "Une équipe porte déjà ce nom.",
  team_has_records:
    "Cette équipe a des historiques de formation. Retirez plutôt ses membres et ses formations ; les historiques sont conservés.",
  requirement_exists: "Cette équipe a déjà ce cours.",
  not_microsoft: "Choisissez une connexion entreprise Microsoft Entra.",
  graph_failed:
    "Microsoft Graph n’a pas pu être lu. Vérifiez les autorisations de l’application : GroupMember.Read.All et User.Read.All en tant qu’autorisations d’application (et non déléguées), avec consentement administrateur. Réponse de Microsoft : {detail}",
  company_account: "Votre organisation gère ce compte ; demandez à ses administrateurs de le supprimer.",
  voucher_invalid: "Ce code de réduction n’est pas valable.",
  voucher_expired: "Ce bon a expiré.",
  voucher_used_up: "Ce bon est épuisé.",
  offer_not_subscribed: "Il n’y a pas d’abonnement de cours actif sur lequel saisir un bon.",
  voucher_redeemed: "Vous avez déjà utilisé ce bon.",
  voucher_active:
    "Un bon s’applique déjà à cet abonnement. Un nouveau bon pourra s’appliquer quand celui-ci aura pris fin.",
  voucher_audience:
    "Ce bon ne correspond pas à son destinataire : les organisations achètent des formules ; les apprenants achètent Pro, des cours et des points.",
  voucher_not_for_this: "Ce bon est valable pour autre chose.",
  voucher_currency: "Ce bon est dans une autre devise.",
  voucher_minimum: "Avec ce bon, il resterait trop peu à payer en ligne.",
  voucher_code_taken: "Un bon avec ce code existe déjà.",
  invoice_unavailable: "Cette organisation ne propose pas le paiement sur facture.",
  klarna_unavailable:
    "Klarna n'est pas proposé pour cet achat. Veuillez effectuer le paiement sur la page de paiement.",
  own_stripe_required: "Associez d’abord votre propre compte Stripe.",
  own_stripe_not_allowed: "Cette plateforme ne permet pas à votre organisation d’utiliser son propre compte Stripe.",
  own_provider_unavailable: "Connectez d’abord votre compte à ce fournisseur.",
  offers_need_stripe:
    "Les offres groupées de cours et les abonnements nécessitent que vous disposiez de votre propre compte Stripe ou Mollie en tant que prestataire pour vos ventes.",
  own_mollie_required:
    "Connectez d’abord votre propre compte Mollie et sélectionnez-le comme prestataire pour vos ventes.",
  mollie_reconnect_required:
    "Connectez de nouveau Mollie pour y vendre des abonnements aux cours : Mollie vous demande d’autoriser les abonnements.",
  mollie_in_use:
    "Votre compte Mollie comporte encore des achats de formations ou des abonnements en cours. Ceux-ci doivent d’abord prendre fin.",
  billing_portal_unavailable:
    "Mollie ne dispose pas de portail de facturation. Vos factures sont répertoriées avec l'achat.",
  own_not_allowed: "Cette plateforme ne permet pas à votre organisation de vendre via son propre compte.",
  viva_credentials:
    "Viva n’a pas accepté ces identifiants. Vérifiez l’ID du commerçant, la clé API, l’ID client et le secret Smart Checkout, ainsi que le paramètre de démo.",
  viva_currency: "Ce paiement ne peut pas être effectué par Viva : Viva n'accepte ici que les paiements en euros.",
  adyen_credentials:
    "Adyen n’a pas accepté ces identifiants. Vérifiez la clé API et le compte marchand, et si le compte est en production ou de test.",
  adyen_currency: "Ce paiement ne peut pas être effectué par Adyen : Adyen n'accepte ici que les paiements en euros.",
  payment_route_not_allowed: "Cette plateforme n’autorise pas ce mode de vente pour votre organisation.",
  marketplace_acknowledgement_required: "Confirmez d’abord les remarques sur les obligations juridiques et fiscales.",
  sale_model_required: "Choisissez d’abord qui vend.",
  exception_empty: "Une exception doit modifier au moins l’une des valeurs par défaut.",
  payout_run_open: "Un cycle de versement attend d’être validé ; validez-le ou annulez-le d’abord.",
  payout_run_not_prepared: "Seul un cycle en attente peut être validé ou annulé.",
  payout_run_not_released: "Validez d’abord le cycle.",
  payout_not_released: "Seul un versement validé peut être marqué payé ou échoué.",
  payout_account_missing:
    "Indiquez dans les réglages des versements le compte bancaire à partir duquel les versements sont effectués.",
  claim_amount_too_high: "Le montant dépasse ce que doit l’organisation.",
  tax_rate_twice: "Chaque combinaison de pays et de type ne peut avoir qu’un seul taux.",
  commission_invoice_unavailable: "Il n’y a pas (encore) de facture de commission pour ce mois.",
  stripe_payouts_not_allowed: "La plateforme ne paie pas votre organisation via Stripe.",
  seller_country_missing: "Indiquez d’abord le pays de votre organisation dans les données du vendeur.",
  stripe_dashboard_unavailable: "Le tableau de bord Stripe ne peut pas être ouvert pour ce compte.",
  payout_provider_not_allowed: "La plateforme ne paie pas votre organisation par cette voie.",
  no_access: "Ce compte ne peut pas accéder à son organisation pour le moment. Adressez-vous à ses administrateurs.",
  organisation_account:
    "Ce compte appartient uniquement à son organisation. Pour apprendre ailleurs, utilisez un compte de plateforme.",
  no_sign_in: "Cette personne vient de votre plateforme d’apprentissage (LMS) et n’a pas d’identifiants ici.",
  choose_account:
    "Cette adresse a plusieurs comptes. Connectez-vous avec votre mot de passe et choisissez-en un ; associez ensuite cette connexion dans Mon compte.",
  two_factor_required:
    "La connexion en deux étapes est obligatoire pour les administrateurs : configurez une application d’authentification ou une clé d’accès pour utiliser à nouveau vos droits d’administrateur.",
  invalid_key: "Importez le fichier de clé JSON du compte de service.",
  not_google: "Seule une connexion Google Workspace lit les groupes avec un compte de service.",
  knowledge_access_missing:
    "Ces personnes ne peuvent pas lire les sources du cours, il ne peut donc pas leur être attribué :",
  knowledge_restricted:
    "Ce cours repose sur des sources que tout le monde ne peut pas lire : attribuez-le aux personnes autorisées au lieu de l’ouvrir à tous.",
  premium_limit: "Les requêtes d’IA du jour sont épuisées. Réessayez demain.",
  platform_ai_budget: "L’IA de la plateforme a atteint sa limite du jour. Réessayez demain.",
  person_signed_in:
    "Cette personne s’est déjà connectée. Envoyez-lui plutôt un lien pour réinitialiser son mot de passe.",
  company_sign_in_only:
    "Cette adresse se connecte uniquement par la connexion entreprise. Envoyez une invitation plutôt qu’un mot de passe initial.",
  invite_quota:
    "Une nouvelle organisation ne peut envoyer que quelques invitations par jour. Réessayez demain, ou validez votre propre domaine sous Connexion entreprise.",
  premium_past: "La date de fin est déjà passée.",
  community_translate_off: "La traduction ne vous est pas proposée ici.",
  class_course: "Rejoignez cette classe en vous inscrivant à son cours.",
  class_course_public: "Seules les classes publiques suivent un cours.",
  kit_limit: "La limite de kits est atteinte.",
  kit_item_not_in_catalog:
    "Ce kit contient des articles absents du catalogue de matériel de votre organisation. Choisissez-les dans le catalogue.",
  kit_self_sourced: "Les participants se procurent ce matériel eux-mêmes ; il n’y a pas de colis.",
  mascot_deepl_not_connected:
    "Votre organisation n’a pas connecté DeepL. Un administrateur peut le faire dans Gérer → Intégrations → IA ; les textes de la mascotte seront alors traduits via le compte DeepL propre à votre organisation.",
  mascot_translate_invalid:
    "Ce texte ne peut pas être traduit : rédigez d’abord du texte en clair dans la langue de référence.",
  mascot_alt_too_long:
    "Un texte alternatif ne peut pas dépasser 200 caractères avec le nom de votre personnage. Raccourcissez-le dans les langues où il est trop long.",
  kit_deepl_not_connected:
    "Votre organisation n’a pas connecté DeepL. Un administrateur peut le faire dans Gérer → Intégrations → IA ; le sujet sera alors traduit à l’aide du compte DeepL propre à votre organisation.",
  platform_openai_missing: "La plateforme n’a pas encore de fournisseur OpenAI. Configurez-en un sous Platform → AI.",
  material_catalog_empty: "Ajoutez d’abord des entrées au catalogue avant de désactiver la saisie libre.",
  material_limit: "La limite d’entrées du catalogue de matériel est atteinte.",
  material_exists: "Le catalogue contient déjà une entrée de ce nom.",
  minor_purchase:
    "Les personnes âgées de moins de 18 ans ne peuvent pas effectuer d'achat ici. C'est votre organisation qui s'occupe de réserver les formations pour vous.",
  organisation_contract:
    "Le contrat de l'organisation correspond à son forfait : résiliez-le dans la rubrique « Finances ».",
  premium_unavailable: "Pro n’est pas disponible pour le moment.",
  premium_subscribed: "Vous avez déjà Pro.",
  premium_not_eligible: "Les membres d’une organisation obtiennent ces fonctions par celle-ci.",
  premium_not_subscribed: "Il n’y a pas d’abonnement à modifier.",
  premium_stripe_failed: "Stripe n’a pas répondu comme prévu. Veuillez réessayer dans un instant.",
  termly_id_invalid:
    "Aucun identifiant de politique Termly trouvé : collez le code d’intégration ou l’adresse de la politique.",
  lab_language_unavailable: "Ce serveur ne peut pas encore exécuter du code dans ce langage.",
  lab_external_learners: "L’exécution de code n’est pas encore disponible pour les apprenants libres.",
  lab_daily_limit: "Vous avez déjà exécuté du code très souvent aujourd’hui. Vous pourrez continuer demain.",
  too_many_runs: "Attendez que votre code en cours d’exécution se termine.",
  plan_quota_media: "Le stockage médias de l’organisation est plein. Changez de formule ou supprimez des fichiers.",
  plan_quota_creative:
    "La formule de l’organisation n’a plus de salles Creative Space. Archivez une salle ou changez de formule.",
  plan_quota_live: "Cette salle en direct est pleine pour la formule de l’organisation.",
  plan_unavailable: "Cette formule ne peut pas être souscrite pour le moment.",
  plan_subscribed: "L’organisation a déjà une formule ; changez-la plutôt.",
  plan_not_subscribed: "Il n’y a pas d’abonnement à modifier.",
  plan_stripe_failed: "Stripe n’a pas répondu comme prévu. Veuillez réessayer dans un instant.",
  payments_setup_incomplete:
    "Les paiements sont temporairement impossibles, car les paramètres de paiement de la plateforme sont incomplets. Veuillez contacter l’équipe de la plateforme.",
  plan_manual: "L’équipe de la plateforme a attribué la formule de cette organisation ; contactez-la pour la modifier.",
  plan_quota_factory_runs:
    "Les exécutions de la fabrique de cours de ce mois sont épuisées. Achetez un pack d’exécutions ou passez à un plan supérieur.",
  addon_unavailable: "Cette extension ne peut pas être réservée pour le moment avec le plan de l’organisation.",
  addon_quantity: "L’organisation ne peut pas réserver autant de cette extension.",
  addon_needs_subscription: "Cette extension n’existe qu’avec un plan payant. Réservez d’abord un plan.",
  plan_ending: "Le plan est résilié. Conservez d’abord le plan, puis réservez des extensions.",
  addon_not_ending: "Cette extension n’est pas résiliée : il n’y a rien à conserver.",
  addon_blocks_plan: "Les extensions de l’organisation ne conviennent pas à ce plan. Résiliez-les d’abord.",
  pro_required: "Cela fait partie de Pro.",
  pro_limit: "Vous avez atteint la limite.",
  pro_document_unreadable: "Le document n’a pas pu être lu.",
  empty_file: "Le fichier est vide.",
  lab_runs_in_browser: "Les pages web s’exécutent dans l’aperçu, pas sur le serveur.",
  lab_entry_missing: "Le fichier du programme manque ; ajoutez-le à nouveau.",
  lab_project_changed: "Le projet a été enregistré ailleurs entre-temps. Chargez la version enregistrée.",
  lab_project_limit: "Vous avez atteint le nombre maximal de projets. Supprimez-en un d’abord.",
  lab_task_project: "La copie d’un exercice de classe reste avec l’exercice.",
  lab_running: "Le laboratoire de ce projet est en cours d’exécution. Veuillez d’abord l’arrêter.",
  lab_task_no_project: "Ouvrez l’exercice et travaillez dessus avant de le rendre.",
  lab_submission_open: "Votre dernier rendu n’a pas encore été évalué.",
  lab_task_passed: "Vous avez déjà réussi cet exercice.",
  lab_project_shared: "Ce projet est modifié à plusieurs. Rechargez la page.",
  lab_sessions_unavailable: "Ce serveur n’exécute pas encore de sessions de laboratoire.",
  lab_sessions_full: "Il n’y a pas de place pour une session en ce moment. Réessayez dans une minute.",
  lab_session_elsewhere: "Vous avez une session ouverte dans un autre projet. Arrêtez-la d’abord.",
  lab_session_failed: "La session n’a pas pu être démarrée. Réessayez.",
  lab_session_starting: "La session démarre. Réessayez dans un instant.",
  lab_session_node_gone: "Le serveur de la session n’est plus disponible. Redémarrez la session.",
  lab_environment_not_ready: "Cet environnement est encore en préparation.",
  lab_no_environment: "Ce projet fonctionne sans session.",
  lab_session_not_running: "Démarrez d’abord la session.",
  lab_action_unknown: "Cet environnement n’a pas ce bouton.",
  lab_shell_failed: "La ligne de commande n’a pas pu être ouverte.",
  lab_preview_unavailable: "Ce serveur n’a pas encore d’aperçu pour les sessions.",
  lab_preview_certificate_pending:
    "Le certificat de l’aperçu de ce projet est en cours de création. Réessayez dans une minute ; la session continue.",
  lab_preview_certificate_unavailable:
    "L’aperçu n’a pas encore de certificat pour ce projet. La session continue ; réessayez l’aperçu plus tard.",
  lab_no_preview: "Cet environnement n’a pas d’aperçu.",
  lab_share_organisation: "Les projets se partagent au sein d’une organisation.",
  lab_share_unknown: "Personne dans votre organisation n’a cette adresse e-mail.",
  lab_share_limit: "Un projet se partage avec 30 personnes au plus.",
  lab_comment_file: "Ce fichier ne fait pas partie du rendu.",
  lab_terminal_unavailable: "Ce serveur n’a pas encore de terminaux pour le laboratoire.",
  lab_terminal_open: "Vous avez déjà un terminal ouvert. Fermez-le d’abord.",
  lab_terminal_failed: "Le terminal n’a pas pu démarrer. Veuillez réessayer.",
  git_off: "Git n’est pas encore configuré sur cette installation.",
  git_repo_limit: "Vous avez autant de dépôts que vous pouvez en garder. Supprimez-en un d’abord.",
  git_repo_exists: "Vous avez déjà un dépôt de ce nom.",
  git_repo_in_trash:
    "Un référentiel portant ce nom se trouve dans votre corbeille. Restaurez-le ou supprimez-le définitivement depuis celle-ci.",
  choice_full: "Ce choix a déjà autant de parcours qu’il en faut. Désélectionnez-en d’abord un.",
  deepening_has_way: "Un approfondissement n’a qu’un parcours. Ajoutez-lui plutôt des leçons.",
  anchor_not_main_path: "Un embranchement se rattache à un module du parcours principal.",
  anchor_not_in_module: "La leçon après laquelle il se ramifie appartient à ce module.",
  not_a_way: "Seul un parcours d’approfondissement ou de choix a une invitation.",
  not_a_choice: "Seul un choix demande un nombre de parcours.",
  module_has_branches: "Des approfondissements ou des choix partent de ce module. Déplacez-les d’abord.",
  already_main_path: "Ce module fait déjà partie du parcours principal.",
  already_a_way: "Ce module est déjà un parcours d’approfondissement ou de choix.",
  anchor_is_itself: "Un module ne peut pas se ramifier à partir de lui-même.",
  link_not_allowed: "Seul un cours publié de votre organisation, sans prix et dans aucune offre, peut être lié.",
  link_up_to_date: "Le parcours affiche déjà la version la plus récente de son cours.",
  not_linked: "Ce parcours a ses propres leçons.",
  way_is_linked: "Ce parcours affiche un autre cours : il n’a pas de leçons propres et reste un parcours.",
  proposals_open: "Tranchez d’abord les approfondissements proposés : reprenez ou rejetez chacun.",
  choice_needs_ways:
    "Ce choix aurait moins de parcours qu’il n’en demande, en tout ou pour une classe. Baissez d’abord son nombre, activez un autre parcours ou supprimez tout le choix.",
  personal_course: "Rien n’est copié depuis ou vers un cours personnel.",
  trash_section_first:
    "Son module se trouve également dans la corbeille. Restaurez d’abord le module : ce qu’il contenait réapparaîtra avec lui.",
  git_repo_empty: "Le dépôt n’a pas encore de commits.",
  git_branch_moved: "La branche a changé entre-temps. Rechargez-la et faites votre modification sur le nouvel état.",
  git_push_refused:
    "Les contrôles de la plateforme ont refusé la modification, comme ils refuseraient le push (taille, fichiers ou refs).",
  git_nothing_to_commit: "Les fichiers sont inchangés : il n’y a rien à committer.",
  git_branch_exists: "Il existe déjà une branche de ce nom.",
  git_branch_default: "La branche par défaut est conservée.",
  git_change_twice: "Chaque fichier une seule fois par commit.",
  git_merge_conflicts: "Certains fichiers sont encore en conflit. Résolvez-les d’abord.",
  git_merge_up_to_date: "La branche a déjà tous ces commits.",
  git_conflict_markers:
    "Un fichier contient encore des marqueurs de conflit (<<<<<<<, =======, >>>>>>>). Choisissez un côté ou retirez-les.",
  plan_quota_lab_places:
    "Toutes les places de laboratoire de l’organisation sont prises. Réessayez quand une session se termine.",
  lab_time_used_up: "Votre temps de laboratoire pour ce cours ou cette classe est épuisé.",
  lab_sessions_course_only: "Le laboratoire étendu fait partie des cours et des classes.",
  lab_environment_course_only: "Les projets dans un environnement de laboratoire viennent avec les cours.",
  lab_milestones_from_course: "Les jalons de ce projet viennent de son cours.",
  plan_quota_lab_storage:
    "Le stockage du laboratoire de l’organisation est plein. Supprimez d’anciens projets ou changez de formule.",
  lab_own_projects_platform_only:
    "Dans l’organisation, vous travaillez au laboratoire dans les cours, les classes et les exercices. Créez vos propres projets dans votre compte plateforme.",
  lab_env_block_not_allowed: "Votre organisation n’autorise pas cette brique.",
  lab_env_resources_not_allowed: "Votre organisation n’autorise pas cette classe de ressources.",
  own_content: "Vous ne pouvez pas signaler votre propre contenu.",
  report_needs_account:
    "La génération de rapports nécessite un compte Academy. Contactez les administrateurs de votre organisation ou le point de contact indiqué sur le site web.",
  reason_required: "Indiquez la raison (au moins 10 caractères) : la personne concernée en sera informée.",
  account_restricted:
    "Votre compte est actuellement restreint : vous ne pouvez ni publier ni envoyer de messages. L'e-mail expliquant les raisons de cette restriction vous indique comment demander un réexamen.",
  account_suspended:
    "Votre compte est suspendu. Consultez l’e-mail de justification pour savoir comment demander un réexamen.",
  account_deletion_pending:
    "Ce compte est en cours de suppression. Le lien de l'e-mail de confirmation annule la suppression dans les 48 heures ; vous pourrez ensuite vous reconnecter.",
  notice_decided: "Ce rapport a déjà été émis.",
  notice_escalated:
    "L’équipe de la plateforme se prononce désormais sur ce rapport : il est resté ouvert plus longtemps que le délai de décision accordé à votre organisation.",
  platform_decision: "La gestion des comptes relève de la responsabilité de l’équipe de la plateforme.",
  decision_not_possible: "Ce contenu ne peut pas être défini de cette manière.",
  ground_required: "Une mesure nécessite un fondement et la disposition ou la clause sur laquelle elle repose.",
  item_gone: "Le contenu signalé n'existe plus.",
  archived: "Ce cours est archivé. Restaurez-le d’abord depuis les archives.",
  course_deactivated:
    "Ce cours est désactivé. Réactivez-le avant de l’affecter ou d’y laisser entrer de nouvelles personnes.",
  course_in_use: "Ce cours est encore utilisé. Terminez d’abord ce qui le retient : la fenêtre l’indique.",
  archived_by_moderation: "Une décision de modération a retiré ce cours : il reste archivé.",
  not_your_course: "Seul son auteur ou un administrateur de l’organisation peut le faire.",
  not_archived: "Ce cours n’est pas archivé.",
} satisfies Widen<typeof en>;
