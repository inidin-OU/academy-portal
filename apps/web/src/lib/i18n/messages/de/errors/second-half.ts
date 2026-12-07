// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../../en/errors/second-half";
import type { Widen } from "../../../types";

export default {
  wrong_code:
    "Dieser Code stimmt nicht. Prüfen Sie, ob die Uhrzeit auf Ihrem Handy stimmt, oder verwenden Sie einen Wiederherstellungscode.",
  mfa_expired: "Das hat zu lange gedauert. Bitte beginnen Sie erneut.",
  two_factor_on: "Die Zwei-Schritt-Anmeldung ist bereits eingeschaltet.",
  two_factor_off: "Schalten Sie zuerst die Zwei-Schritt-Anmeldung ein.",
  passkey_failed: "Der Passkey konnte nicht geprüft werden. Bitte versuchen Sie es erneut.",
  passkey_expired: "Die Passkey-Abfrage hat zu lange gedauert. Bitte versuchen Sie es erneut.",
  passkey_unknown:
    "Dieser Passkey ist hier nicht registriert. Melden Sie sich anders an und fügen Sie ihn unter Mein Konto hinzu.",
  passkey_exists: "Dieser Passkey ist bereits hinzugefügt.",
  method_disabled: "Dieser Anmeldeweg ist ausgeschaltet. Bitte nutzen Sie einen anderen.",
  no_organisation: "Wechseln Sie zuerst in eine Organisation (im Menü unter Ihrem Bild).",
  agents_off:
    "Ihre Organisation hat KI-Agenten deaktiviert. Die Administratoren legen dies unter „Verwalten“ → „Sicherheit“ → „KI-Agenten“ fest.",
  last_admin:
    "Es muss immer mindestens einen globalen Administrator geben. Machen Sie zuerst jemand anderen zum globalen Administrator.",
  rule_team_grants_role:
    "Dieses Team vergibt eine Rolle: Wer darin ist, entscheidet nur die Administration der Organisation.",
  global_admin_only:
    "Nur ein globaler Administrator vergibt oder entzieht die Rollen globaler Administrator, Buchhaltung und HR oder ändert Personen mit diesen Rollen.",
  sign_in_again: "Bitte melden Sie sich neu an.",
  org_sign_in_disabled: "Die Firmenanmeldung ist auf dieser Plattform ausgeschaltet.",
  connection_exists: "Dieses Verzeichnis bzw. dieser Issuer ist bereits mit einer Organisation verbunden.",
  not_tested: "Melden Sie sich vor dem Einschalten einmal mit „Testen“ an.",
  no_proven_domain: "Weisen Sie vor dem Einschalten mindestens eine E-Mail-Domain nach.",
  too_many_domains: "Eine Verbindung umfasst höchstens 50 Domains.",
  domain_exists: "Diese Domain gehört bereits zur Verbindung.",
  dns_record_missing:
    "Der TXT-Eintrag wurde noch nicht gefunden. DNS-Änderungen können eine Weile dauern; versuchen Sie es später erneut.",
  domain_taken: "Eine andere Organisation nutzt diese Domain bereits für die Anmeldung.",
  no_company_sign_in:
    "Für diese Adresse gibt es keine Firmenanmeldung. Melden Sie sich stattdessen mit Passwort oder E-Mail-Link an.",
  sso_unavailable:
    "Diese Firmenanmeldung ist gerade nicht verfügbar. Wenden Sie sich an die Administration Ihrer Organisation.",
  sso_failed:
    "Die Anmeldung mit Ihrem Firmenkonto hat nicht geklappt. Bitte versuchen Sie es erneut oder wenden Sie sich an Ihre Administration.",
  sso_expired: "Die Anmeldung hat zu lange gedauert. Bitte beginnen Sie neu.",
  sso_cancelled: "Die Anmeldung wurde abgebrochen.",
  sso_wrong_directory: "Dieses Konto gehört nicht zum hier verbundenen Firmenverzeichnis.",
  sso_no_email: "Ihr Firmenkonto hat keine E-Mail-Adresse übermittelt.",
  sso_email_unverified:
    "Ihr Firmenkonto hat diese E-Mail-Adresse nicht bestätigt, daher kann es sich nicht bei einem bestehenden Konto anmelden. Wenden Sie sich an Ihre Administration.",
  sso_domain_not_allowed:
    "Ihre E-Mail-Adresse gehört zu keiner Domain, über die sich Personen bei dieser Organisation anmelden.",
  sso_not_invited:
    "Diese Organisation lässt nur eingeladene Personen hinein. Bitten Sie die Administration um eine Einladung.",
  sso_discovery_failed:
    "Die OpenID-Konfiguration des Anbieters konnte nicht gelesen werden. Prüfen Sie Verzeichnis-ID bzw. Issuer-URL.",
  company_sign_in: "Diese Organisation meldet Sie mit Ihrem Firmenkonto an. Nutzen Sie „Mit Firmenkonto anmelden“.",
  no_administrator_left:
    "Keine Administratorin und kein Administrator hätte dann noch Zugang. Melden Sie sich einmal mit Ihrem eigenen Firmenkonto an oder testen Sie die Verbindung damit, bevor „Nur Firmenanmeldung“ gilt.",
  knowledge_disabled: "Wissensquellen sind für Ihre Organisation nicht freigeschaltet.",
  malware_found: "Der Virenscanner hat Schadcode in der Datei gefunden. Sie wurde nicht übernommen.",
  scan_unavailable: "Der Virenscanner ist gerade nicht erreichbar. Versuchen Sie es in ein paar Minuten noch einmal.",
  scanner_missing:
    "Da ist etwas schiefgelaufen: Die Datei konnte nicht auf Schadsoftware geprüft werden und wurde deshalb nicht hochgeladen. Bitte versuchen Sie es in ein paar Minuten noch einmal. Wenn es wieder passiert, wenden Sie sich bitte an den Support.",
  too_large_to_scan:
    "Die Datei ist größer, als der Virenscanner liest (100 MB). Nur Aufnahmen und Filme dürfen größer sein.",
  upload_in_person: "Dateien lädt eine Person in der Web-App hoch, nicht ein Agent oder ein Zugriffstoken.",
  copy_protected:
    "Diese PDF ist verschlüsselt und kopiergeschützt; auf aktive Inhalte lässt sie sich nicht prüfen. Bestätigen Sie, dass Ihre Organisation ihren Inhalt nutzen darf, dann wird sie gelesen.",
  not_copy_protected: "Dieses Dokument wurde nicht als kopiergeschützt abgewiesen.",
  upload_send_again:
    "Eine hochgeladene Datei bestätigen Sie, indem Sie sie erneut hochladen: Die Academy behält keine Dateien.",
  upload_exists: "Eine Datei mit diesem Namen ist schon vorhanden. Die Administration kann sie ersetzen.",
  upload_received: "Diese Datei ist schon angekommen. Laden Sie sie für eine neue Version erneut hoch.",
  upload_approved: "Ein freigegebener Upload gehört der Organisation; die Administration löscht ihn.",
  upload_not_read: "Die Datei wird noch eingelesen. Versuchen Sie es gleich noch einmal.",
  batch_too_large: "Zu viele Dateien oder zu viel auf einmal. Teilen Sie den Upload auf.",
  knowledge_not_allowed: "Die Plattform hat Wissensquellen für Ihre Organisation nicht freigegeben.",
  connector_offline: "Der Connector ist gerade nicht verbunden. Prüfen Sie, ob er läuft und das Portal erreicht.",
  connector_timeout: "Der Connector hat nicht rechtzeitig geantwortet. Versuchen Sie es erneut.",
  connector_not_ready:
    "Der Connector hat sich noch nicht verbunden, seine Einstellungen sind daher unbekannt. Starten Sie ihn zuerst.",
  connector_not_hostable:
    "Das Portal kann diesen Connector nicht betreiben. Installieren Sie ihn dort, wo Ihre Quellen sind.",
  connector_fetch_failed: "Der Connector hat das Original nicht geliefert.",
  settings_invalid: "Einige Einstellungen fehlen oder passen nicht. Prüfen Sie die Felder.",
  class_not_found: "Eine gewählte Klasse existiert nicht.",
  path_outside_root: "Dieser Pfad liegt außerhalb dessen, was der Connector lesen darf.",
  source_unreachable: "Der Connector hat die Quelle nicht erreicht. Details: {detail}",
  source_denied:
    "Die Quelle hat den Zugriff des Connectors abgelehnt. Prüfen Sie Zugangsdaten und Berechtigungen. Details: {detail}",
  not_supported: "Das kann dieser Connector nicht.",
  personal_data: "Dokumente mit personenbezogenen Daten bleiben aus den Wissensquellen heraus.",
  reanalyse_first: "Lassen Sie das Dokument zuerst neu analysieren.",
  not_analysed: "Das Dokument wurde noch nicht analysiert.",
  upload_again: "Ein Upload wird neu eingelesen, indem du ihn erneut hochlädst.",
  awaiting_approval: "Gib den Upload frei oder lehne ihn ab, bevor er neu eingelesen wird.",
  topic_exists: "Ein Thema mit diesem Namen gibt es schon.",
  topic_parent_invalid: "Themen lassen sich nur eine Ebene tief verschachteln, nicht unter sich selbst.",
  topic_merge_invalid: "Ein Thema lässt sich nicht mit sich selbst zusammenführen.",
  job_running: "Ein Vorschlag wird gerade erstellt.",
  team_exists: "Ein Team mit diesem Namen gibt es schon.",
  team_has_records:
    "Dieses Team hat Schulungsnachweise. Entfernen Sie stattdessen Mitglieder und Schulungen; die Nachweise bleiben.",
  requirement_exists: "Dieses Team hat den Kurs schon.",
  not_microsoft: "Wählen Sie eine Microsoft-Entra-Firmenanmeldung.",
  graph_failed:
    "Microsoft Graph konnte nicht gelesen werden. Prüfen Sie die Berechtigungen der App: GroupMember.Read.All und User.Read.All als Anwendungsberechtigungen (nicht delegiert), mit Administratorzustimmung. Antwort von Microsoft: {detail}",
  company_account: "Ihre Organisation verwaltet dieses Konto; bitten Sie deren Administration, es zu löschen.",
  voucher_invalid: "Dieser Gutscheincode ist nicht gültig.",
  voucher_expired: "Dieser Gutschein ist abgelaufen.",
  voucher_used_up: "Dieser Gutschein ist aufgebraucht.",
  offer_not_subscribed: "Es gibt kein laufendes Kurs-Abo, in das sich ein Gutschein eintragen lässt.",
  voucher_redeemed: "Diesen Gutschein haben Sie schon eingelöst.",
  voucher_active:
    "In diesem Abo läuft schon ein Gutschein. Ein neuer lässt sich einlösen, sobald dieser ausgelaufen ist.",
  voucher_audience:
    "Dieser Gutschein gilt nicht für Sie: Organisationen kaufen Pläne; Lernende kaufen Pro, Kurse und Punkte.",
  voucher_not_for_this: "Dieser Gutschein gilt für etwas anderes.",
  voucher_currency: "Dieser Gutschein ist in einer anderen Währung.",
  voucher_minimum: "Mit diesem Gutschein bliebe zu wenig, um online zu bezahlen.",
  voucher_code_taken: "Einen Gutschein mit diesem Code gibt es schon.",
  invoice_unavailable: "Diese Organisation bietet keine Zahlung auf Rechnung an.",
  klarna_unavailable: "Für diesen Kauf wird Klarna nicht angeboten. Bitte bezahlen Sie auf der Zahlungsseite.",
  own_stripe_required: "Verbinden Sie zuerst Ihr eigenes Stripe-Konto.",
  own_stripe_not_allowed: "Diese Plattform erlaubt Ihrer Organisation kein eigenes Stripe-Konto.",
  own_provider_unavailable: "Verbinden Sie zuerst Ihr Konto bei diesem Anbieter.",
  offers_need_stripe:
    "Für Kurspakete und Abonnements benötigen Sie ein eigenes Stripe- oder Mollie-Konto als Anbieter für Ihre Verkäufe.",
  own_mollie_required:
    "Verbinden Sie zunächst Ihr eigenes Mollie-Konto und wählen Sie es als Anbieter für Ihre Verkäufe aus.",
  mollie_reconnect_required:
    "Verbinden Sie Mollie erneut, um Kursabonnements darüber zu verkaufen: Mollie fordert Sie auf, Abonnements zuzulassen.",
  mollie_in_use: "In Ihrem Mollie-Konto laufen noch Kurskäufe oder Abonnements. Diese müssen zunächst beendet werden.",
  billing_portal_unavailable:
    "Mollie verfügt über kein Abrechnungsportal. Ihre Rechnungen werden im Rahmen des Kaufs aufgeführt.",
  own_not_allowed: "Diese Plattform erlaubt es Ihrer Organisation nicht, über ein eigenes Konto zu verkaufen.",
  viva_credentials:
    "Viva hat diese Zugangsdaten nicht akzeptiert. Prüfen Sie die Händler-ID, den API-Schlüssel, die ID und den geheimen Schlüssel des Smart-Checkout-Clients sowie die Einstellung für die Demo.",
  viva_currency:
    "Diese Zahlung kann nicht über Viva abgewickelt werden: Viva akzeptiert hier ausschließlich Zahlungen in Euro.",
  adyen_credentials:
    "Adyen hat diese Anmeldedaten nicht akzeptiert. Überprüfen Sie den API-Schlüssel und das Händlerkonto sowie, ob es sich um ein Live- oder ein Testkonto handelt.",
  adyen_currency:
    "Diese Zahlung kann nicht über Adyen abgewickelt werden: Adyen akzeptiert hier ausschließlich Zahlungen in Euro.",
  payment_route_not_allowed: "Diese Plattform erlaubt diesen Verkaufsweg für Ihre Organisation nicht.",
  marketplace_acknowledgement_required:
    "Bestätigen Sie zuerst die Hinweise zu den rechtlichen und steuerlichen Pflichten.",
  sale_model_required: "Wählen Sie zuerst, wer verkauft.",
  exception_empty: "Eine Ausnahme muss mindestens eine Vorgabe ändern.",
  payout_run_open: "Ein Auszahlungslauf wartet auf Freigabe; geben Sie ihn frei oder brechen Sie ihn zuerst ab.",
  payout_run_not_prepared: "Nur ein Lauf, der auf Freigabe wartet, kann freigegeben oder abgebrochen werden.",
  payout_run_not_released: "Geben Sie den Lauf zuerst frei.",
  payout_not_released: "Nur eine freigegebene Auszahlung kann als bezahlt oder fehlgeschlagen markiert werden.",
  payout_account_missing: "Tragen Sie in den Auszahlungseinstellungen das Bankkonto ein, von dem ausgezahlt wird.",
  claim_amount_too_high: "Der Betrag ist höher als das, was die Organisation schuldet.",
  tax_rate_twice: "Jedes Land und jede Art darf nur einen Satz haben.",
  commission_invoice_unavailable: "Für diesen Monat gibt es (noch) keine Provisionsrechnung.",
  stripe_payouts_not_allowed: "Die Plattform zahlt Ihre Organisation nicht über Stripe aus.",
  seller_country_missing: "Tragen Sie zuerst das Land Ihrer Organisation in den Verkäuferdaten ein.",
  stripe_dashboard_unavailable: "Das Stripe-Dashboard lässt sich für dieses Konto nicht öffnen.",
  payout_provider_not_allowed: "Die Plattform zahlt Ihre Organisation nicht auf diesem Weg aus.",
  no_access: "Dieses Konto kann seine Organisation gerade nicht betreten. Wenden Sie sich an deren Administration.",
  organisation_account:
    "Dieses Konto gehört allein zu seiner Organisation. Um anderswo zu lernen, nutzen Sie ein Plattformkonto.",
  no_sign_in: "Diese Person kommt aus Ihrer Lernplattform (LMS) und hat hier keine eigene Anmeldung.",
  choose_account:
    "Zu dieser Adresse gibt es mehrere Konten. Melden Sie sich mit Ihrem Passwort an und wählen Sie eines; verbinden Sie diese Anmeldung dann unter Mein Konto.",
  two_factor_required:
    "Für Administratoren ist die Zwei-Schritt-Anmeldung Pflicht: Richten Sie eine Authenticator-App oder einen Passkey ein, um Ihre Admin-Rechte wieder zu nutzen.",
  invalid_key: "Laden Sie die JSON-Schlüsseldatei des Dienstkontos hoch.",
  not_google: "Nur eine Google-Workspace-Anmeldung liest Gruppen mit einem Dienstkonto.",
  knowledge_access_missing:
    "Diese Personen dürfen die Quellen des Kurses nicht lesen, deshalb kann er ihnen nicht zugewiesen werden:",
  knowledge_restricted:
    "Dieser Kurs beruht auf Quellen, die nicht alle lesen dürfen: Weisen Sie ihn den berechtigten Personen zu, statt ihn für alle zu öffnen.",
  premium_limit: "Die KI-Anfragen für heute sind aufgebraucht. Versuchen Sie es morgen wieder.",
  platform_ai_budget: "Die KI der Plattform hat ihre Grenze für heute erreicht. Versuchen Sie es morgen wieder.",
  person_signed_in:
    "Diese Person hat sich schon angemeldet. Schicken Sie ihr stattdessen einen Link zum Zurücksetzen des Passworts.",
  company_sign_in_only:
    "Diese Adresse meldet sich nur über Ihre Firmenanmeldung an. Senden Sie statt eines Startpassworts eine Einladung.",
  invite_quota:
    "Eine neue Organisation darf nur wenige Einladungen am Tag verschicken. Versuchen Sie es morgen wieder, oder bestätigen Sie eine eigene Domain unter Firmenanmeldung.",
  premium_past: "Das Enddatum liegt in der Vergangenheit.",
  community_translate_off: "Übersetzen ist für Sie hier nicht freigeschaltet.",
  class_course: "Treten Sie dieser Klasse über die Einschreibung in ihren Kurs bei.",
  class_course_public: "Nur öffentliche Klassen gehören zu einem Kurs.",
  kit_limit: "Die Grenze für Pakete ist erreicht.",
  kit_item_not_in_catalog:
    "Dieses Paket enthält Dinge, die nicht im Materialkatalog Ihrer Organisation stehen. Wählen Sie sie aus dem Katalog.",
  kit_self_sourced: "Die Teilnehmenden besorgen dieses Material selbst; dafür gibt es keine Pakete.",
  mascot_deepl_not_connected:
    "Ihre Organisation hat DeepL noch nicht verbunden. Ein Administrator kann dies unter „Verwalten“ → „Integrationen“ → „KI“ nachholen; danach werden die Maskottchen-Texte über das DeepL-Konto Ihrer Organisation übersetzt.",
  mascot_translate_invalid:
    "Dieser Text kann nicht übersetzt werden: Geben Sie zunächst einfachen Text in der Ausgangssprache ein.",
  mascot_alt_too_long:
    "Ein Alternativtext darf mit dem Namen Ihrer Figur höchstens 200 Zeichen lang sein. Kürzen Sie ihn in den Sprachen, die zu lang sind.",
  kit_deepl_not_connected:
    "Ihre Organisation hat DeepL noch nicht verbunden. Ein Administrator kann die Verbindung unter „Verwalten“ → „Integrationen“ → „KI“ herstellen; das Thema wird dann über das DeepL-Konto Ihrer Organisation übersetzt.",
  platform_openai_missing: "Die Plattform hat noch keinen OpenAI-Anbieter. Richten Sie ihn unter Plattform → KI ein.",
  material_catalog_empty: "Nehmen Sie zuerst Einträge in den Katalog auf, bevor Sie die freie Eingabe abschalten.",
  material_limit: "Die Grenze für Einträge im Materialkatalog ist erreicht.",
  material_exists: "Der Katalog hat schon einen Eintrag mit diesem Namen.",
  minor_purchase: "Personen unter 18 Jahren können hier keine Kurse buchen. Ihre Organisation bucht Kurse für Sie.",
  organisation_contract: "Den Vertrag einer Organisation kündigen Sie unter „Finanzen“.",
  premium_unavailable: "Pro kann derzeit nicht gebucht werden.",
  premium_subscribed: "Sie haben Pro bereits.",
  premium_not_eligible: "Mitglieder einer Organisation bekommen diese Funktionen von ihr.",
  premium_not_subscribed: "Es gibt kein Abo, das sich ändern ließe.",
  premium_stripe_failed: "Stripe hat nicht wie erwartet geantwortet. Bitte versuchen Sie es gleich noch einmal.",
  termly_id_invalid:
    "Keine Termly-Richtlinien-ID gefunden: Fügen Sie den Einbettungscode oder die Adresse der Richtlinie ein.",
  lab_language_unavailable: "Code in dieser Sprache kann dieser Server noch nicht ausführen.",
  lab_external_learners: "Code ausführen ist für freie Lernende noch nicht verfügbar.",
  lab_daily_limit: "Sie haben heute schon sehr oft Code ausgeführt. Morgen geht es weiter.",
  too_many_runs: "Warten Sie, bis Ihr laufender Code fertig ist.",
  plan_quota_media: "Der Medienspeicher der Organisation ist voll. Erweitern Sie den Plan oder entfernen Sie Dateien.",
  plan_quota_creative:
    "Der Plan der Organisation hat keine weiteren Creative-Räume. Archivieren Sie einen Raum oder erweitern Sie den Plan.",
  plan_quota_live: "Dieser Live-Raum ist für den Plan der Organisation voll.",
  plan_unavailable: "Dieser Plan kann gerade nicht gebucht werden.",
  plan_subscribed: "Die Organisation hat bereits einen Plan; wechseln Sie ihn stattdessen.",
  plan_not_subscribed: "Es gibt kein Abo, das sich ändern ließe.",
  plan_stripe_failed: "Stripe hat nicht wie erwartet geantwortet. Bitte versuchen Sie es gleich noch einmal.",
  payments_setup_incomplete:
    "Zahlungen sind gerade nicht möglich, weil die Zahlungseinstellungen der Plattform nicht vollständig sind. Bitte wenden Sie sich an das Team der Plattform.",
  plan_manual:
    "Das Team der Plattform hat den Plan dieser Organisation vergeben; wenden Sie sich für Änderungen an das Team.",
  plan_quota_factory_runs:
    "Die Läufe der Kursfabrik für diesen Monat sind aufgebraucht. Kaufen Sie ein Paket mit Läufen oder wechseln Sie zu einem größeren Plan.",
  addon_unavailable: "Diese Erweiterung kann mit dem Plan der Organisation gerade nicht gebucht werden.",
  addon_quantity: "So viele dieser Erweiterung kann die Organisation nicht buchen.",
  addon_needs_subscription: "Diese Erweiterung gibt es nur zu einem bezahlten Plan. Buchen Sie zuerst einen Plan.",
  plan_ending: "Der Plan ist gekündigt. Behalten Sie den Plan zuerst, dann können Sie Erweiterungen buchen.",
  addon_not_ending: "Diese Erweiterung ist nicht gekündigt, es gibt nichts zu behalten.",
  addon_blocks_plan: "Die Erweiterungen der Organisation passen nicht zu diesem Plan. Kündigen Sie sie zuerst.",
  pro_required: "Das gehört zu Pro.",
  pro_limit: "Hier ist die Grenze erreicht.",
  pro_document_unreadable: "Das Dokument konnte nicht gelesen werden.",
  empty_file: "Die Datei ist leer.",
  lab_runs_in_browser: "Webseiten laufen in der Vorschau, nicht auf dem Server.",
  lab_entry_missing: "Die Programmdatei fehlt; legen Sie sie wieder an.",
  lab_project_changed: "Das Projekt wurde inzwischen anderswo gespeichert. Laden Sie den gespeicherten Stand.",
  lab_project_limit: "Sie haben die höchste Zahl an Projekten. Löschen Sie zuerst eines.",
  lab_task_project: "Die Kopie einer Klassenaufgabe bleibt bei der Aufgabe.",
  lab_running: "Das Labor dieses Projekts läuft gerade. Beenden Sie es bitte zuerst.",
  lab_task_no_project: "Öffnen Sie die Aufgabe und arbeiten Sie daran, bevor Sie abgeben.",
  lab_submission_open: "Über Ihre letzte Abgabe ist noch nicht entschieden.",
  lab_task_passed: "Sie haben diese Aufgabe schon bestanden.",
  lab_project_shared: "Dieses Projekt wird gemeinsam bearbeitet. Laden Sie die Seite neu.",
  lab_sessions_unavailable: "Dieser Server führt noch keine Labor-Sitzungen aus.",
  lab_sessions_full: "Gerade ist kein Platz für eine Sitzung frei. Versuchen Sie es in einer Minute wieder.",
  lab_session_elsewhere: "Sie haben eine Sitzung in einem anderen Projekt offen. Beenden Sie sie dort zuerst.",
  lab_session_failed: "Die Sitzung konnte nicht gestartet werden. Versuchen Sie es noch einmal.",
  lab_session_starting: "Die Sitzung startet gerade. Versuchen Sie es gleich noch einmal.",
  lab_session_node_gone: "Der Server der Sitzung ist weg. Starten Sie die Sitzung neu.",
  lab_environment_not_ready: "Diese Umgebung wird noch vorbereitet.",
  lab_no_environment: "Dieses Projekt läuft ohne Sitzung.",
  lab_session_not_running: "Starten Sie zuerst die Sitzung.",
  lab_action_unknown: "Diese Umgebung hat keinen solchen Knopf.",
  lab_shell_failed: "Die Befehlszeile konnte nicht geöffnet werden.",
  lab_preview_unavailable: "Dieser Server hat noch keine Vorschau für Sitzungen.",
  lab_preview_certificate_pending:
    "Das Zertifikat der Vorschau für dieses Projekt wird gerade erstellt. Versuchen Sie es in einer Minute noch einmal; die Sitzung läuft weiter.",
  lab_preview_certificate_unavailable:
    "Die Vorschau hat für dieses Projekt noch kein Zertifikat. Die Sitzung läuft weiter; versuchen Sie die Vorschau später noch einmal.",
  lab_no_preview: "Diese Umgebung hat keine Vorschau.",
  lab_share_organisation: "Projekte werden innerhalb einer Organisation geteilt.",
  lab_share_unknown: "Niemand in Ihrer Organisation hat diese E-Mail-Adresse.",
  lab_share_limit: "Ein Projekt lässt sich mit höchstens 30 Personen teilen.",
  lab_comment_file: "Diese Datei gehört nicht zur Abgabe.",
  lab_terminal_unavailable: "Dieser Server hat noch keine Terminals für das Labor.",
  lab_terminal_open: "Sie haben schon ein Terminal offen. Schließen Sie es zuerst.",
  lab_terminal_failed: "Das Terminal konnte nicht gestartet werden. Bitte versuchen Sie es noch einmal.",
  git_off: "Git ist auf dieser Installation noch nicht eingerichtet.",
  git_repo_limit: "Sie haben so viele Repositories, wie Sie behalten dürfen. Löschen Sie zuerst eines.",
  git_repo_exists: "Sie haben schon ein Repository mit diesem Namen.",
  git_repo_in_trash:
    "Ein Repository mit diesem Namen befindet sich im Papierkorb. Stellen Sie es wieder her oder löschen Sie es dort endgültig.",
  choice_full: "Diese Wahl hat schon so viele Wege, wie sie braucht. Wählen Sie zuerst einen ab.",
  deepening_has_way: "Eine Vertiefung hat einen Weg. Fügen Sie ihr stattdessen Lektionen hinzu.",
  anchor_not_main_path: "Eine Abzweigung hängt an einem Modul des Hauptpfads.",
  anchor_not_in_module: "Die Lektion, nach der abgezweigt wird, gehört zu diesem Modul.",
  not_a_way: "Nur ein Weg einer Vertiefung oder Wahl hat eine Einladung.",
  not_a_choice: "Nur eine Wahl verlangt eine Anzahl von Wegen.",
  module_has_branches: "Von diesem Modul zweigen Vertiefungen oder Wahlen ab. Verschieben Sie sie zuerst.",
  already_main_path: "Dieses Modul ist schon im Hauptpfad.",
  already_a_way: "Dieses Modul ist schon ein Weg einer Vertiefung oder Wahl.",
  anchor_is_itself: "Ein Modul kann nicht von sich selbst abzweigen.",
  link_not_allowed:
    "Verknüpfen lässt sich nur ein veröffentlichter Kurs Ihrer Organisation ohne Preis und in keinem Angebot.",
  link_up_to_date: "Der Weg zeigt schon die neueste Version seines Kurses.",
  not_linked: "Dieser Weg hat eigene Lektionen.",
  way_is_linked: "Dieser Weg zeigt einen anderen Kurs: Er hat keine eigenen Lektionen und bleibt ein Weg.",
  proposals_open: "Entscheiden Sie zuerst über die vorgeschlagenen Vertiefungen: jede übernehmen oder verwerfen.",
  choice_needs_ways:
    "Diese Wahl hätte weniger Wege, als sie verlangt – insgesamt oder für eine Klasse. Senken Sie zuerst ihre Anzahl, schalten Sie einen anderen Weg ein oder löschen Sie die ganze Wahl.",
  personal_course: "Aus einem persönlichen Kurs und in ihn wird nichts kopiert.",
  trash_section_first:
    "Das zugehörige Modul befindet sich ebenfalls im Papierkorb. Stellen Sie zuerst das Modul wieder her: Was darin war, kommt mit ihm zurück.",
  git_repo_empty: "Das Repository hat noch keine Commits.",
  git_branch_moved:
    "Der Zweig hat sich inzwischen geändert. Laden Sie ihn neu und machen Sie Ihre Änderung auf dem neuen Stand.",
  git_push_refused:
    "Die Prüfungen der Plattform haben die Änderung abgelehnt, wie sie auch den Push ablehnen würden (Größe, Dateien oder Refs).",
  git_nothing_to_commit: "Die Dateien sind wie vorher: Es gibt nichts zu committen.",
  git_branch_exists: "Es gibt schon einen Zweig mit diesem Namen.",
  git_branch_default: "Der Standardzweig bleibt.",
  git_change_twice: "Jede Datei nur einmal je Commit.",
  git_merge_conflicts: "Einige Dateien haben noch Konflikte. Lösen Sie zuerst jede davon.",
  git_merge_up_to_date: "Der Zweig hat alle diese Commits schon.",
  git_conflict_markers:
    "Eine Datei hat noch Konfliktmarken (<<<<<<<, =======, >>>>>>>). Wählen Sie eine Seite oder entfernen Sie sie.",
  plan_quota_lab_places:
    "Alle Laborplätze der Organisation sind belegt. Versuchen Sie es wieder, wenn eine Sitzung endet.",
  lab_time_used_up: "Ihre Laborzeit für diesen Kurs oder diese Klasse ist aufgebraucht.",
  lab_sessions_course_only: "Das erweiterte Labor gehört zu Kursen und Klassen.",
  lab_environment_course_only: "Projekte in einer Labor-Umgebung kommen mit Kursen.",
  lab_milestones_from_course: "Die Meilensteine dieses Projekts kommen aus seinem Kurs.",
  plan_quota_lab_storage:
    "Der Laborspeicher der Organisation ist voll. Löschen Sie alte Projekte oder erweitern Sie den Plan.",
  lab_own_projects_platform_only:
    "In der Organisation arbeiten Sie im Labor in Kursen, Klassen und Aufgaben. Eigene Projekte legen Sie in Ihrem Plattformkonto an.",
  lab_env_block_not_allowed: "Ihre Organisation erlaubt diesen Baustein nicht.",
  lab_env_resources_not_allowed: "Ihre Organisation erlaubt diese Ressourcenklasse nicht.",
  own_content: "Sie können Ihre eigenen Inhalte nicht melden.",
  report_needs_account:
    "Für die Berichterstellung wird ein Academy-Konto benötigt. Wenden Sie sich an die Administratoren Ihrer Organisation oder nutzen Sie die auf der Website angegebene Kontaktadresse.",
  reason_required: "Geben Sie den Grund an (mindestens 10 Zeichen): Die betroffene Person wird darüber informiert.",
  account_restricted:
    "Ihr Konto ist derzeit eingeschränkt: Sie können keine Beiträge veröffentlichen oder Nachrichten versenden. In der E-Mail mit den Gründen erfahren Sie, wie Sie eine Überprüfung beantragen können.",
  account_suspended:
    "Ihr Konto wurde gesperrt. Die Begründung finden Sie in der E-Mail und erfahren dort, wie Sie eine Überprüfung beantragen können.",
  account_deletion_pending:
    "Dieses Konto wird gelöscht. Der Link in der Bestätigungs-E-Mail nimmt die Löschung innerhalb von 48 Stunden zurück; danach können Sie sich wieder anmelden.",
  notice_decided: "Über diesen Bericht wurde bereits entschieden.",
  notice_escalated:
    "Das Plattform-Team entscheidet jetzt über diesen Bericht: Er war länger offen, als die Entscheidungsfrist Ihrer Organisation erlaubt.",
  platform_decision: "Maßnahmen in Bezug auf ein Konto obliegen dem Plattformteam.",
  decision_not_possible: "Diese Einstellung kann hier nicht vorgenommen werden.",
  ground_required: "Eine Maßnahme erfordert eine Grundlage sowie die zugehörige Bestimmung oder Klausel.",
  item_gone: "Der gemeldete Inhalt ist nicht mehr vorhanden.",
  archived: "Dieser Kurs ist archiviert. Stelle ihn zuerst aus dem Archiv wieder her.",
  course_deactivated:
    "Dieser Kurs ist deaktiviert. Reaktiviere ihn, bevor du ihn zuweist oder neue Personen hineinlässt.",
  course_in_use: "Dieser Kurs wird noch verwendet. Beende zuerst, was ihn hält: Das Fenster listet es auf.",
  archived_by_moderation: "Eine Moderationsentscheidung hat diesen Kurs entfernt: Er bleibt archiviert.",
  not_your_course: "Das darf nur, wer den Kurs erstellt hat, oder die Verwaltung der Organisation.",
  not_archived: "Dieser Kurs ist nicht archiviert.",
} satisfies Widen<typeof en>;
