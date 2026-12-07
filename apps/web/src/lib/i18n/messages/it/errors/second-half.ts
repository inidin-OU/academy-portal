// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/errors/second-half";
import type { Widen } from "../../../types";

export default {
  wrong_code:
    "Il codice non è corretto. Controlli che l’ora del Suo telefono sia giusta, oppure usi un codice di recupero.",
  mfa_expired: "Ci è voluto troppo tempo. Ricominci.",
  two_factor_on: "L’accesso in due passaggi è già attivo.",
  two_factor_off: "Attivi prima l’accesso in due passaggi.",
  passkey_failed: "Non è stato possibile verificare la passkey. Riprovi.",
  passkey_expired: "La richiesta della passkey ha impiegato troppo tempo. Riprovi.",
  passkey_unknown: "Questa passkey non è registrata qui. Acceda in un altro modo e la aggiunga in «Il mio account».",
  passkey_exists: "Questa passkey è già stata aggiunta.",
  method_disabled: "Questo metodo di accesso è disattivato. Ne usi un altro.",
  no_organisation: "Passi prima a un’organizzazione (nel menu sotto la Sua foto).",
  agents_off:
    "La Sua organizzazione ha disattivato gli agenti IA. Gli amministratori possono impostare questa opzione in Gestisci → Sicurezza → Agenti IA.",
  last_admin:
    "Deve sempre esserci almeno un amministratore globale. Renda prima amministratore globale un’altra persona.",
  rule_team_grants_role:
    "Questo team assegna un ruolo: solo gli amministratori dell'organizzazione decidono chi ne fa parte.",
  global_admin_only:
    "Solo un amministratore globale assegna o toglie i ruoli amministratore globale, contabilità e risorse umane, o modifica le persone che li hanno.",
  sign_in_again: "Acceda di nuovo.",
  org_sign_in_disabled: "L’accesso aziendale è disattivato su questa piattaforma.",
  connection_exists: "Questa directory o questo emittente è già collegato a un’organizzazione.",
  not_tested: "Acceda una volta con «Prova» prima di attivare la connessione.",
  no_proven_domain: "Dimostri la proprietà di almeno un dominio email prima di attivare la connessione.",
  too_many_domains: "Una connessione comprende al massimo 50 domini.",
  domain_exists: "Questo dominio fa già parte della connessione.",
  dns_record_missing:
    "Il record TXT non è ancora stato trovato. Le modifiche DNS possono richiedere tempo; riprovi più tardi.",
  domain_taken: "Un’altra organizzazione gestisce già l’accesso di questo dominio.",
  no_company_sign_in:
    "Non esiste un accesso aziendale per questo indirizzo. Acceda invece con la Sua password o con un link via email.",
  sso_unavailable:
    "Questo accesso aziendale al momento non è disponibile. Si rivolga all’amministratore della Sua organizzazione.",
  sso_failed: "L’accesso con il Suo account aziendale non è riuscito. Riprovi o si rivolga al Suo amministratore.",
  sso_expired: "L’accesso ha richiesto troppo tempo. Ricominci.",
  sso_cancelled: "L’accesso è stato annullato.",
  sso_wrong_directory: "Questo account non appartiene alla directory aziendale collegata qui.",
  sso_no_email: "Il Suo account aziendale non ha fornito un indirizzo email.",
  sso_email_unverified:
    "Il Suo account aziendale non ha confermato questo indirizzo email, quindi non può accedere a un account esistente. Si rivolga al Suo amministratore.",
  sso_domain_not_allowed: "Il Suo indirizzo email non appartiene a un dominio gestito da questa organizzazione.",
  sso_not_invited: "Questa organizzazione fa entrare solo le persone invitate. Chieda un invito al suo amministratore.",
  sso_discovery_failed:
    "Non è stato possibile leggere la configurazione OpenID del fornitore. Controlli l’ID della directory o l’URL dell’emittente.",
  company_sign_in:
    "Questa organizzazione La fa accedere con il Suo account aziendale. Usi «Accedi con l’account aziendale».",
  no_administrator_left:
    "Nessun amministratore manterrebbe l’accesso. Acceda una volta con il Suo account aziendale, o testi la connessione con esso, prima che valga solo l’accesso aziendale.",
  knowledge_disabled: "Le fonti di conoscenza non sono attivate per la Sua organizzazione.",
  malware_found: "L'antivirus ha trovato malware nel file. Non è stato conservato.",
  scan_unavailable: "L'antivirus non è disponibile al momento. Riprovi tra qualche minuto.",
  scanner_missing:
    "Qualcosa è andato storto: non è stato possibile controllare il file alla ricerca di malware, quindi non è stato caricato. Riprovi tra qualche minuto. Se succede di nuovo, contatti l'assistenza.",
  too_large_to_scan:
    "Il file è più grande di quanto legge l'antivirus (100 MB). Solo registrazioni e filmati possono essere più grandi.",
  upload_in_person: "I file li carica una persona nell'app web, non un agente o un token di accesso.",
  copy_protected:
    "Questo PDF è cifrato e protetto da copia; i contenuti attivi non possono essere controllati. Confermi che la Sua organizzazione può usarne il contenuto e verrà letto.",
  not_copy_protected: "Questo documento non è stato rifiutato come protetto da copia.",
  upload_send_again: "Un file caricato si conferma caricandolo di nuovo: l’Academy non conserva i file.",
  upload_exists: "Esiste già un file con questo nome. Un amministratore può sostituirlo.",
  upload_received: "Questo file è già stato ricevuto. Lo carichi di nuovo per una nuova versione.",
  upload_approved: "Un caricamento approvato appartiene all'organizzazione; lo elimina un amministratore.",
  upload_not_read: "Il file è ancora in lettura. Riprovi tra un momento.",
  batch_too_large: "Troppi file o troppi dati in una volta. Suddivida il caricamento.",
  knowledge_not_allowed: "La piattaforma non ha autorizzato le fonti di conoscenza per la Sua organizzazione.",
  connector_offline:
    "Il connettore non è connesso in questo momento. Verifichi che sia in esecuzione e che raggiunga il portale.",
  connector_timeout: "Il connettore non ha risposto in tempo. Riprovi.",
  connector_not_ready:
    "Il connettore non si è ancora connesso, quindi le sue impostazioni non sono note. Lo avvii prima.",
  connector_not_hostable: "Il portale non può eseguire questo connettore. Lo installi dove si trovano le Sue fonti.",
  connector_fetch_failed: "Il connettore non ha consegnato l’originale.",
  settings_invalid: "Alcune impostazioni mancano o non sono valide. Controlli i campi.",
  class_not_found: "Una classe scelta non esiste.",
  path_outside_root: "Quel percorso è al di fuori di ciò che il connettore può leggere.",
  source_unreachable: "Il connettore non ha raggiunto la fonte. Dettagli: {detail}",
  source_denied:
    "La fonte ha rifiutato l’accesso del connettore. Controlli credenziali e autorizzazioni. Dettagli: {detail}",
  not_supported: "Questo connettore non può farlo.",
  personal_data: "I documenti con dati personali restano fuori dalle fonti di conoscenza.",
  reanalyse_first: "Faccia prima analizzare di nuovo il documento.",
  not_analysed: "Il documento non è ancora stato analizzato.",
  upload_again: "Un caricamento si rilegge caricandolo di nuovo.",
  awaiting_approval: "Approva o rifiuta il caricamento prima di rileggerlo.",
  topic_exists: "Esiste già un argomento con questo nome.",
  topic_parent_invalid: "Gli argomenti si annidano su un solo livello e non sotto sé stessi.",
  topic_merge_invalid: "Un argomento non può essere unito a sé stesso.",
  job_running: "È già in corso una proposta.",
  team_exists: "Esiste già un team con questo nome.",
  team_has_records:
    "Questo team ha registrazioni di formazione. Rimuova invece membri e formazioni; le registrazioni restano.",
  requirement_exists: "Questo team ha già questo corso.",
  not_microsoft: "Scelga un accesso aziendale Microsoft Entra.",
  graph_failed:
    "Non è stato possibile leggere Microsoft Graph. Controlli le autorizzazioni dell’app: GroupMember.Read.All e User.Read.All come autorizzazioni dell’applicazione (non delegate), con consenso dell’amministratore. Risposta di Microsoft: {detail}",
  company_account: "La Sua organizzazione gestisce questo account; chieda ai suoi amministratori di eliminarlo.",
  voucher_invalid: "Questo codice del buono non è valido.",
  voucher_expired: "Questo buono è scaduto.",
  voucher_used_up: "Questo buono è esaurito.",
  offer_not_subscribed: "Non c’è nessun abbonamento a corsi attivo su cui inserire un buono.",
  voucher_redeemed: "Ha già riscattato questo buono.",
  voucher_active: "Su questo abbonamento vale già un buono. Uno nuovo è possibile quando sarà scaduto.",
  voucher_audience:
    "Questo buono non corrisponde al destinatario: le organizzazioni acquistano piani; gli studenti acquistano Pro, corsi e punti.",
  voucher_not_for_this: "Questo buono vale per altro.",
  voucher_currency: "Questo buono è in un’altra valuta.",
  voucher_minimum: "Con questo buono resterebbe troppo poco da pagare online.",
  voucher_code_taken: "Esiste già un buono con questo codice.",
  invoice_unavailable: "Questa organizzazione non offre il pagamento con fattura.",
  klarna_unavailable: "Klarna non è disponibile per questo acquisto. Effettui il pagamento nella pagina dedicata.",
  own_stripe_required: "Colleghi prima il Suo account Stripe.",
  own_stripe_not_allowed: "Questa piattaforma non consente alla Sua organizzazione di usare un proprio account Stripe.",
  own_provider_unavailable: "Colleghi innanzitutto il Suo account a questo fornitore.",
  offers_need_stripe:
    "I pacchetti di corsi e gli abbonamenti richiedono un Suo account Stripe o Mollie come fornitore per le Sue vendite.",
  own_mollie_required: "Colleghi innanzitutto il Suo account Mollie e lo scelga come fornitore per le Sue vendite.",
  mollie_reconnect_required:
    "Colleghi di nuovo Mollie per vendere abbonamenti ai corsi: Mollie Le chiederà di autorizzare gli abbonamenti.",
  mollie_in_use:
    "Il Suo account Mollie presenta ancora acquisti di corsi o abbonamenti in corso. È necessario che questi giungano prima a termine.",
  billing_portal_unavailable:
    "Mollie non dispone di un portale di fatturazione. Le Sue fatture sono elencate insieme all’acquisto.",
  own_not_allowed:
    "Questa piattaforma non consente alla Sua organizzazione di effettuare vendite tramite un proprio account.",
  viva_credentials:
    "Viva non ha accettato queste credenziali. Verifichi l’ID commerciante, la chiave API, l’ID e il segreto del client Smart Checkout e l’impostazione della demo.",
  viva_currency: "Questo acquisto non può essere pagato tramite Viva: Viva accetta pagamenti solo in euro.",
  adyen_credentials:
    "Adyen non ha accettato queste credenziali. Verifichi la chiave API e l’account commerciante, e se l’account è di produzione o di test.",
  adyen_currency: "Questo acquisto non può essere pagato tramite Adyen: qui Adyen accetta solo pagamenti in euro.",
  payment_route_not_allowed: "Questa piattaforma non consente questo modo di vendere alla Sua organizzazione.",
  marketplace_acknowledgement_required: "Confermi prima le indicazioni sugli obblighi legali e fiscali.",
  sale_model_required: "Scelga prima chi vende.",
  exception_empty: "Un’eccezione deve modificare almeno uno dei valori predefiniti.",
  payout_run_open: "Un ciclo di pagamento attende lo sblocco; lo sblocchi o lo annulli prima.",
  payout_run_not_prepared: "Solo un ciclo in attesa di sblocco può essere sbloccato o annullato.",
  payout_run_not_released: "Sblocchi prima il ciclo.",
  payout_not_released: "Solo un pagamento sbloccato può essere segnato come pagato o non riuscito.",
  payout_account_missing:
    "Inserisca nelle impostazioni dei pagamenti il conto bancario da cui vengono effettuati i pagamenti.",
  claim_amount_too_high: "L’importo supera quanto deve l’organizzazione.",
  tax_rate_twice: "Ogni paese e tipo può avere una sola aliquota.",
  commission_invoice_unavailable: "Non c’è (ancora) una fattura di commissione per questo mese.",
  stripe_payouts_not_allowed: "La piattaforma non paga la Sua organizzazione tramite Stripe.",
  seller_country_missing: "Inserisca prima il paese della Sua organizzazione nei dati del venditore.",
  stripe_dashboard_unavailable: "La dashboard di Stripe non si può aprire per questo account.",
  payout_provider_not_allowed: "La piattaforma non paga la Sua organizzazione in questo modo.",
  no_access: "Questo account al momento non può accedere alla sua organizzazione. Si rivolga ai suoi amministratori.",
  organisation_account:
    "Questo account appartiene solo alla sua organizzazione. Per studiare altrove, usi un account della piattaforma.",
  no_sign_in: "Questa persona proviene dalla Sua piattaforma di apprendimento (LMS) e qui non ha un accesso proprio.",
  choose_account:
    "Questo indirizzo ha più account. Acceda con la Sua password e ne scelga uno; poi colleghi questo accesso in «Il mio account».",
  two_factor_required:
    "L’accesso in due passaggi è obbligatorio per gli amministratori: configuri un’app di autenticazione o una passkey per usare di nuovo i Suoi diritti di amministratore.",
  invalid_key: "Carichi il file della chiave JSON dell’account di servizio.",
  not_google: "Solo un accesso Google Workspace legge i gruppi con un account di servizio.",
  knowledge_access_missing:
    "Queste persone non possono leggere le fonti del corso, quindi il corso non può essere assegnato loro:",
  knowledge_restricted:
    "Questo corso si basa su fonti che non tutti possono leggere: lo assegni alle persone autorizzate invece di aprirlo a tutti.",
  premium_limit: "Le richieste di IA di oggi sono esaurite. Riprovi domani.",
  platform_ai_budget: "L’IA della piattaforma ha raggiunto il limite di oggi. Riprovi domani.",
  person_signed_in: "Questa persona ha già effettuato l’accesso. Le invii invece un link per reimpostare la password.",
  company_sign_in_only:
    "Questo indirizzo accede solo tramite l’accesso aziendale. Invii un invito invece di una password iniziale.",
  invite_quota:
    "Una nuova organizzazione può inviare solo pochi inviti al giorno. Riprovi domani, oppure verifichi un Suo dominio in «Accesso aziendale».",
  premium_past: "La data di fine è già passata.",
  community_translate_off: "Qui la traduzione non è disponibile per Lei.",
  class_course: "Si unisca a questa classe iscrivendosi al suo corso.",
  class_course_public: "Solo le classi pubbliche seguono un corso.",
  kit_limit: "È stato raggiunto il limite di kit.",
  kit_item_not_in_catalog:
    "Questo kit contiene articoli che non sono nel catalogo dei materiali della Sua organizzazione. Li scelga dal catalogo.",
  kit_self_sourced: "I partecipanti si procurano da sé questo materiale; non ci sono pacchi.",
  mascot_deepl_not_connected:
    "La Sua organizzazione non ha ancora collegato DeepL. Un amministratore può effettuare il collegamento in Gestire → Integrazioni → IA; i testi della mascotte verranno quindi tradotti utilizzando l’account DeepL della Sua organizzazione.",
  mascot_translate_invalid:
    "Questo testo non può essere tradotto: inserisci prima il testo in chiaro nella lingua di riferimento.",
  mascot_alt_too_long:
    "Un testo alternativo può avere al massimo 200 caratteri con il nome della figura. Accorcialo nelle lingue in cui è troppo lungo.",
  kit_deepl_not_connected:
    "La Sua organizzazione non ha ancora collegato DeepL. Un amministratore può effettuare il collegamento in Gestire → Integrazioni → IA; l’argomento verrà quindi tradotto utilizzando l’account DeepL della Sua organizzazione.",
  platform_openai_missing: "La piattaforma non ha ancora un fornitore OpenAI. Lo configuri in Platform → AI.",
  material_catalog_empty: "Aggiunga prima delle voci al catalogo, poi disattivi l’inserimento libero.",
  material_limit: "È stato raggiunto il limite di voci del catalogo dei materiali.",
  material_exists: "Il catalogo ha già una voce con questo nome.",
  minor_purchase:
    "I minori di 18 anni non possono effettuare acquisti su questa piattaforma. È l'organizzazione a prenotare i corsi per Lei.",
  organisation_contract: "Il contratto di un'organizzazione è il suo piano: lo disdica in «Finanze».",
  premium_unavailable: "Al momento non è possibile prenotare Pro.",
  premium_subscribed: "Ha già Pro.",
  premium_not_eligible: "I membri di un’organizzazione ricevono queste funzioni da essa.",
  premium_not_subscribed: "Non c’è nessun abbonamento da modificare.",
  premium_stripe_failed: "Stripe non ha risposto come previsto. Riprovi tra un momento.",
  termly_id_invalid:
    "Nessun ID di policy Termly trovato: incolli il codice di incorporamento o l’indirizzo della policy.",
  lab_language_unavailable: "Questo server non può ancora eseguire codice in questo linguaggio.",
  lab_external_learners: "L’esecuzione del codice non è ancora disponibile per gli studenti senza organizzazione.",
  lab_daily_limit: "Oggi ha già eseguito codice molte volte. Potrà continuare domani.",
  too_many_runs: "Attenda che il Suo codice in esecuzione finisca.",
  plan_quota_media: "Lo spazio media dell’organizzazione è pieno. Passi a un piano superiore o rimuova dei file.",
  plan_quota_creative:
    "Il piano dell’organizzazione non prevede altre stanze di Creative Space. Archivi una stanza o passi a un piano superiore.",
  plan_quota_live: "Questa sala delle sessioni dal vivo è al completo per il piano dell’organizzazione.",
  plan_unavailable: "Questo piano non si può acquistare al momento.",
  plan_subscribed: "L’organizzazione ha già un piano; lo modifichi invece.",
  plan_not_subscribed: "Non c’è nessun abbonamento da modificare.",
  plan_stripe_failed: "Stripe non ha risposto come previsto. Riprovi tra un momento.",
  payments_setup_incomplete:
    "Al momento non è possibile effettuare pagamenti perché le impostazioni di pagamento della piattaforma non sono complete. Contatti il team della piattaforma.",
  plan_manual: "Il team della piattaforma ha assegnato il piano di questa organizzazione; lo contatti per cambiarlo.",
  plan_quota_factory_runs:
    "Le esecuzioni della fabbrica dei corsi per questo mese sono esaurite. Acquisti un pacchetto di esecuzioni o passi a un piano superiore.",
  addon_unavailable: "Al momento questa estensione non può essere prenotata con il piano dell’organizzazione.",
  addon_quantity: "L’organizzazione non può prenotare così tante unità di questa estensione.",
  addon_needs_subscription: "Questa estensione è disponibile solo con un piano a pagamento. Prenoti prima un piano.",
  plan_ending: "Il piano è disdetto. Mantenga prima il piano, poi prenoti le estensioni.",
  addon_not_ending: "Questa estensione non è disdetta, quindi non c’è nulla da mantenere.",
  addon_blocks_plan: "Le estensioni dell’organizzazione non sono adatte a quel piano. Le disdica prima.",
  pro_required: "Fa parte di Pro.",
  pro_limit: "Ha raggiunto il limite.",
  pro_document_unreadable: "Non è stato possibile leggere il documento.",
  empty_file: "Il file è vuoto.",
  lab_runs_in_browser: "Le pagine web vengono eseguite nell’anteprima, non sul server.",
  lab_entry_missing: "Manca il file del programma; lo aggiunga di nuovo.",
  lab_project_changed: "Il progetto è stato salvato altrove nel frattempo. Carichi la versione salvata.",
  lab_project_limit: "Ha il numero massimo di progetti. Ne elimini prima uno.",
  lab_task_project: "La copia di un compito di classe resta con il compito.",
  lab_running: "Il laboratorio di questo progetto è in esecuzione. Interromperlo prima.",
  lab_task_no_project: "Apra il compito e ci lavori prima di consegnarlo.",
  lab_submission_open: "La Sua ultima consegna non è ancora stata valutata.",
  lab_task_passed: "Ha già superato questo compito.",
  lab_project_shared: "Questo progetto si modifica insieme. Ricarichi la pagina.",
  lab_sessions_unavailable: "Questo server non esegue ancora sessioni di laboratorio.",
  lab_sessions_full: "Al momento non c’è posto per una sessione. Riprovi tra un minuto.",
  lab_session_elsewhere: "Ha una sessione aperta in un altro progetto. La termini prima lì.",
  lab_session_failed: "Non è stato possibile avviare la sessione. Riprovi.",
  lab_session_starting: "La sessione si sta avviando. Riprovi tra un momento.",
  lab_session_node_gone: "Il server della sessione non c’è più. Avvii di nuovo la sessione.",
  lab_environment_not_ready: "Questo ambiente è ancora in preparazione.",
  lab_no_environment: "Questo progetto funziona senza sessione.",
  lab_session_not_running: "Avvii prima la sessione.",
  lab_action_unknown: "Questo ambiente non ha questo pulsante.",
  lab_shell_failed: "Non è stato possibile aprire la riga di comando.",
  lab_preview_unavailable: "Questo server non ha ancora un’anteprima per le sessioni.",
  lab_preview_certificate_pending:
    "Il certificato dell’anteprima di questo progetto è in preparazione. Riprovi tra un minuto; la sessione continua.",
  lab_preview_certificate_unavailable:
    "L’anteprima non ha ancora un certificato per questo progetto. La sessione continua; riprovi l’anteprima più tardi.",
  lab_no_preview: "Questo ambiente non ha un’anteprima.",
  lab_share_organisation: "I progetti si condividono all’interno di un’organizzazione.",
  lab_share_unknown: "Nessuno della Sua organizzazione ha questo indirizzo email.",
  lab_share_limit: "Un progetto si condivide con al massimo 30 persone.",
  lab_comment_file: "Quel file non fa parte della consegna.",
  lab_terminal_unavailable: "Questo server non ha ancora terminali per il laboratorio.",
  lab_terminal_open: "Ha già un terminale aperto. Lo chiuda prima.",
  lab_terminal_failed: "Non è stato possibile avviare il terminale. Riprovi.",
  git_off: "Git non è ancora configurato su questa installazione.",
  git_repo_limit: "Ha già il numero massimo di repository. Ne elimini prima uno.",
  git_repo_exists: "Ha già un repository con questo nome.",
  git_repo_in_trash:
    "Un repository con lo stesso nome è nel Suo cestino. Lo ripristini o lo elimini definitivamente da lì.",
  choice_full: "Questa scelta ha già tanti percorsi quanti ne servono. Ne deselezioni prima uno.",
  deepening_has_way: "Un approfondimento ha un solo percorso. Gli aggiunga invece delle lezioni.",
  anchor_not_main_path: "Una diramazione parte da un modulo del percorso principale.",
  anchor_not_in_module: "La lezione dopo cui si dirama appartiene a quel modulo.",
  not_a_way: "Solo un percorso di approfondimento o di scelta ha un invito.",
  not_a_choice: "Solo una scelta richiede un numero di percorsi.",
  module_has_branches: "Da questo modulo partono approfondimenti o scelte. Li sposti prima.",
  already_main_path: "Questo modulo è già nel percorso principale.",
  already_a_way: "Questo modulo è già un percorso di approfondimento o di scelta.",
  anchor_is_itself: "Un modulo non può diramarsi da se stesso.",
  link_not_allowed:
    "Si può collegare solo un corso pubblicato della sua organizzazione, senza prezzo e in nessuna offerta.",
  link_up_to_date: "Il percorso mostra già la versione più recente del suo corso.",
  not_linked: "Questo percorso ha lezioni proprie.",
  way_is_linked: "Questo percorso mostra un altro corso: non ha lezioni proprie e resta un percorso.",
  proposals_open: "Decida prima sugli approfondimenti proposti: adotti o scarti ciascuno.",
  choice_needs_ways:
    "Questa scelta avrebbe meno percorsi di quanti ne richiede, in tutto o per una classe. Riduca prima il numero, attivi un altro percorso o elimini l’intera scelta.",
  personal_course: "Non si copia nulla da o verso un corso personale.",
  trash_section_first:
    "Anche il relativo modulo è nel cestino. Ripristini prima il modulo: ciò che conteneva torna insieme a esso.",
  git_repo_empty: "Il repository non ha ancora commit.",
  git_branch_moved: "Il branch è cambiato nel frattempo. Lo ricarichi e apporti la modifica sullo stato nuovo.",
  git_push_refused:
    "I controlli della piattaforma hanno rifiutato la modifica, come rifiuterebbero il push (dimensione, file o ref).",
  git_nothing_to_commit: "I file sono come prima: non c’è niente da committare.",
  git_branch_exists: "Esiste già un branch con questo nome.",
  git_branch_default: "Il branch predefinito resta.",
  git_change_twice: "Ogni file una sola volta per commit.",
  git_merge_conflicts: "Alcuni file sono ancora in conflitto. Li risolva prima.",
  git_merge_up_to_date: "Il branch ha già tutti questi commit.",
  git_conflict_markers:
    "Un file ha ancora i segni di conflitto (<<<<<<<, =======, >>>>>>>). Scelga un lato o li rimuova.",
  plan_quota_lab_places:
    "Tutti i posti di laboratorio dell’organizzazione sono occupati. Riprovi quando termina una sessione.",
  lab_time_used_up: "Il Suo tempo di laboratorio per questo corso o questa classe è esaurito.",
  lab_sessions_course_only: "Il laboratorio esteso fa parte di corsi e classi.",
  lab_environment_course_only: "I progetti in un ambiente di laboratorio arrivano con i corsi.",
  lab_milestones_from_course: "Le tappe di questo progetto vengono dal suo corso.",
  plan_quota_lab_storage:
    "Lo spazio del laboratorio dell’organizzazione è pieno. Elimini vecchi progetti o passi a un piano superiore.",
  lab_own_projects_platform_only:
    "Nell’organizzazione lavora in laboratorio in corsi, classi e compiti. Crei i progetti personali nel Suo account della piattaforma.",
  lab_env_block_not_allowed: "La Sua organizzazione non consente questo componente.",
  lab_env_resources_not_allowed: "La Sua organizzazione non consente questa classe di risorse.",
  own_content: "Non è possibile segnalare i propri contenuti.",
  report_needs_account:
    "Per generare i report è necessario un account Academy. Contatti gli amministratori della Sua organizzazione o scriva al referente indicato sul sito web.",
  reason_required: "Indica il motivo (almeno 10 caratteri): l'utente ne verrà informato.",
  account_restricted:
    "Il Suo account è attualmente soggetto a restrizioni: non può pubblicare né inviare messaggi. L’e-mail contenente i motivi spiega come richiedere una revisione.",
  account_suspended:
    "Il tuo account è stato sospeso. L’e-mail con le motivazioni spiega come richiedere una revisione.",
  account_deletion_pending:
    "Questo account è in fase di eliminazione. Il link nell'email di conferma annulla l'eliminazione entro 48 ore; poi potrà accedere di nuovo.",
  notice_decided: "Questo rapporto è già stato definito.",
  notice_escalated:
    "Il team della piattaforma sta esaminando questa segnalazione: è rimasta aperta oltre il termine previsto dalla Sua organizzazione per la decisione.",
  platform_decision: "Le operazioni sull'account sono gestite dal team della piattaforma.",
  decision_not_possible: "Non è possibile definire questo contenuto in questo modo.",
  ground_required: "Una misura richiede la propria base giuridica e la disposizione o clausola su cui si fonda.",
  item_gone: "Il contenuto segnalato non esiste più.",
  archived: "Questo corso è archiviato. Ripristinalo prima dall’archivio.",
  course_deactivated: "Questo corso è disattivato. Riattivalo prima di assegnarlo o di far entrare nuove persone.",
  course_in_use: "Questo corso è ancora in uso. Concludi prima ciò che lo trattiene: la finestra lo elenca.",
  archived_by_moderation: "Una decisione di moderazione ha rimosso questo corso: resta archiviato.",
  not_your_course: "Solo il suo autore o un amministratore dell’organizzazione può farlo.",
  not_archived: "Questo corso non è archiviato.",
} satisfies Widen<typeof en>;
