/** The mail texts in it, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const IT_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} prosegue un trattamento dei Suoi dati`,
    intro: (v) =>
      `Ha limitato il trattamento dei Suoi dati. ${v.organisation} ha registrato un'eccezione per ${purposeName("it", v.topic)}: questo trattamento prosegue nonostante la limitazione (art. 18, par. 2, GDPR). Motivazione indicata:`,
    button: "Vedi i miei dati",
    expiry: "Tutto il resto compreso nella Sua limitazione resta limitato.",
    ignore:
      "Riceve questa e-mail perché ha limitato il trattamento dei Suoi dati. Se non è d'accordo, lo comunichi, ad esempio in un ticket di assistenza.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} revocherà la limitazione dei Suoi dati il ${v.when ?? ""}`,
    intro: (v) =>
      `Ha limitato il trattamento dei Suoi dati. ${v.organisation} ha esaminato la Sua richiesta e revocherà la limitazione il ${v.when ?? ""}, per i trattamenti di cui è titolare (art. 18, par. 3, GDPR). Motivazione indicata:`,
    button: "Vedi i miei dati",
    expiry:
      "Fino ad allora la limitazione resta in vigore. Se non è d'accordo, lo comunichi prima di tale data; può anche modificare o revocare personalmente la limitazione in Il mio account → I miei dati.",
    ignore: "Riceve questa e-mail perché la legge impone di informarLa prima di revocare una limitazione.",
  },
  notice_received: {
    subject: (v) => `La Sua segnalazione n. ${v.count ?? ""}: ricevuta`,
    intro: (v) =>
      `Abbiamo ricevuto la Sua segnalazione su «${v.topic ?? ""}» il ${v.when ?? ""}. ${v.organisation} la esamina e Le comunicherà la decisione.`,
    button: "Apri l'Academy",
    expiry: "Conservi il numero: indica la Sua segnalazione se ci scrive al riguardo.",
    ignore: "Riceve questa e-mail perché ha segnalato un contenuto. Se non è stato Lei, può ignorarla.",
  },
  notice_decided: {
    subject: (v) => `La Sua segnalazione n. ${v.count ?? ""}: decisione`,
    intro: (v) => `${v.organisation} ha deciso sulla Sua segnalazione su «${v.topic ?? ""}» (${v.when ?? ""}).`,
    button: "Chiedere un riesame",
    expiry: "Indichi il numero se ci scrive al riguardo.",
    ignore: "Riceve questa e-mail perché ha segnalato un contenuto.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation}: una decisione su «${v.topic ?? ""}»`,
    intro: (v) =>
      `${v.organisation} ha ${statementActionName("it", v.inviter)} (${v.when ?? ""}). Questi sono i motivi (art. 17 del regolamento sui servizi digitali):`,
    button: "Chiedere un riesame",
    expiry: "Conservi questa motivazione.",
    ignore: "Riceve questa e-mail perché la decisione riguarda Lei o il Suo contenuto.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation}: nuova segnalazione su un contenuto`,
    intro: (v) =>
      `Qualcuno ha segnalato un contenuto di ${v.organisation} il ${v.when ?? ""}. La preghiamo di esaminarlo nell'Academy e di decidere che cosa farne. Se la segnalazione è ancora aperta dopo ${v.count ?? ""} giorni, decide il team della piattaforma.`,
    button: "Vedi i contenuti segnalati",
    expiry:
      "Per tutelare la privacy, questa e-mail non riporta i dettagli; li vede nell'Academy dopo aver effettuato l'accesso.",
    ignore: "Riceve questa e-mail perché è amministratore della Sua organizzazione nell'Academy.",
  },
  support_action: {
    subject: (v) => `${v.organisation}: il nostro supporto ha ${supportActionName("it", v.topic)}`,
    intro: (v) =>
      `Il supporto della piattaforma ha ${supportActionName("it", v.topic)} il ${v.when ?? ""} (il Suo account su ${v.organisation}). La informiamo di ogni modifica di questo tipo, affinché noti quella che non ha richiesto.`,
    button: "Segnalare, se non è stato Lei",
    expiry: "Se l'ha richiesto Lei, non serve altro.",
    ignore:
      "Se non l'ha richiesto, ce lo segnali subito con il pulsante qui sopra (acceda, cambi la password, configuri di nuovo il secondo passaggio). Se non riesce ad accedere, usi il modulo di contatto del nostro sito.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation}: il supporto della piattaforma è intervenuto sull'account di un membro`,
    intro: (v) =>
      `Il ${v.when ?? ""} il team di supporto della piattaforma è intervenuto sull'account di ${v.inviter ?? ""} in ${v.organisation}: ${supportAdminActionName("it", v.topic)}. È la Sua organizzazione a decidere sulle sue persone; informiamo i suoi amministratori globali di ogni intervento.`,
    button: "Apri il registro di audit",
    expiry: "Il registro di audit della Sua organizzazione conserva l'intervento con il suo riferimento.",
    ignore:
      "Riceve questa email perché è amministratore globale della Sua organizzazione. Se nessuno nella Sua organizzazione lo ha chiesto, risponda subito al ticket o presenti un reclamo.",
  },
  unsubscribe: {
    line: "Riceve questa e-mail perché ha dato il Suo consenso. Per non riceverla più, annulli l'iscrizione con un clic, senza accedere:",
    link: "Annulla l'iscrizione",
  },
  companion_news: {
    subject: () => "Il Suo compagno di apprendimento ha qualcosa di nuovo per Lei",
    intro: () =>
      "Il Suo compagno di apprendimento ha qualcosa di nuovo per Lei. Lo apra per vederlo; per proteggere i Suoi dati questa email non lo dice.",
    button: "Apri il compagno",
    expiry: "Riceve al massimo una email di questo tipo al giorno.",
    ignore: "Può disattivare queste email in «Cosa sa di me il compagno».",
  },
  hr_sync_failed: {
    subject: () => "La sincronizzazione HR richiede attenzione",
    intro: () =>
      "La sincronizzazione HR non ha potuto concludersi in sicurezza. I dati dell’esecuzione fallita non sono stati applicati. Controlli il registro in Amministrazione e crei una nuova anteprima se richiesto.",
    button: "Apri impostazioni HR",
    expiry: "Riceve al massimo un avviso al giorno fino a un’esecuzione riuscita.",
    ignore: "Riceve questo messaggio come amministratore dell’organizzazione.",
  },
  purchase_confirmed: {
    subject: (v) => `Il Suo acquisto: ${v.topic ?? ""}`,
    intro: (v) =>
      `Grazie: ha acquistato «${v.topic ?? ""}» da ${v.organisation}. Questa e-mail conferma il Suo acquisto; La preghiamo di conservarla.`,
    button: "Apri",
    expiry: "Fatture e ricevute si trovano in «Acquisti e fatture».",
    ignore: "Riceve questa e-mail perché ha effettuato questo acquisto.",
  },
  contract_new_version: {
    subject: (v) => `Nuova versione: ${v.topic ?? ""}`,
    intro: (v) =>
      `«${v.topic ?? ""}» tra ${v.organisation} e noi ha una nuova versione. Entra in vigore il ${v.when ?? ""}. La legga e la accetti in Organizzazione → Contratti.`,
    button: "Apri i contratti",
    expiry: "Fino ad allora può invece recedere (Condizioni per le organizzazioni, § 14).",
    ignore: "Riceve questa e-mail come amministratore globale dell’organizzazione.",
  },
  contract_to_accept: {
    subject: (v) => `Da accettare: ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} usa l’Academy secondo «${v.topic ?? ""}». Un amministratore globale lo accetta in Organizzazione → Contratti.`,
    button: "Apri i contratti",
    expiry: "Per vendere tramite il marketplace occorre aver accettato le Condizioni per le organizzazioni.",
    ignore: "Riceve questa e-mail come amministratore globale dell’organizzazione.",
  },
  restriction_notice: {
    subject: (v) => `Una decisione su ${v.organisation}: ${v.topic ?? ""}`,
    intro: (v) =>
      `Abbiamo preso una decisione su ${v.organisation}: ${v.topic ?? ""}, dal ${v.when ?? ""}. Queste sono le nostre motivazioni:`,
    button: "Rispondere o reclamare",
    expiry: "Può chiarire i fatti e presentare reclamo contro la decisione; rispondiamo entro 14 giorni.",
    ignore:
      "Riceve questa e-mail come amministratore globale dell’organizzazione (Condizioni per le organizzazioni, § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Revocata: ${v.topic ?? ""}`,
    intro: (v) => `Abbiamo revocato la nostra decisione su ${v.organisation}: ${v.topic ?? ""}.`,
    button: "Apri i contratti",
    expiry: "Non cambia nient’altro.",
    ignore: "Riceve questa e-mail come amministratore globale dell’organizzazione.",
  },
  mascot_block_lifted: {
    subject: (v) => `Blocco revocato: ${v.topic ?? ""}`,
    intro: (v) =>
      `Abbiamo revocato il nostro blocco della mascotte di ${v.organisation}: ${v.topic ?? ""}. Le persone della Sua organizzazione la vedono di nuovo come l’ha configurata.`,
    button: "Apri la mascotte",
    expiry: "Non cambia nient’altro.",
    ignore: "Riceve questa e-mail come amministratore globale dell’organizzazione.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} sarà cancellata il ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} ha lasciato l’Academy e il periodo per recuperare i suoi dati è terminato. Il ${v.when ?? ""} cancelliamo l’organizzazione con tutti i suoi dati: gli account dei suoi membri, i corsi, i media, le attestazioni e le impostazioni. I video IA che l’Academy ha creato presso HeyGen o Synthesia, e i contesti LiveAvatar, vengono cancellati lì nella misura in cui la loro API lo consente.`,
    button: "Esporta ora i dati",
    expiry:
      "Fino ad allora può ancora accedere ed esportare tutto in Organizzazione → Contratti. Le fatture e le ricevute di pagamento che la legge ci obbliga a conservare vengono conservate per quel periodo.",
    ignore:
      "Riceve questa e-mail come amministratore globale dell’organizzazione (Condizioni per le organizzazioni, § 11 e § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation}: le condizioni del marketplace cambiano il ${v.when ?? ""}`,
    intro: (v) =>
      `Le condizioni di vendita tramite il marketplace della piattaforma cambiano per ${v.organisation}. La modifica ha effetto dal ${v.when ?? ""} e si applica alle vendite effettuate da quel momento. Che cosa cambia:`,
    button: "Apri vendite e pagamenti",
    expiry:
      "Fino ad allora può smettere di vendere tramite il marketplace oppure recedere dalle Condizioni per le organizzazioni con effetto dalla modifica (§ 14).",
    ignore: "Riceve questa e-mail come amministratore globale dell'organizzazione.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation}: la modifica annunciata delle condizioni del marketplace è ritirata`,
    intro: (v) =>
      `La modifica delle condizioni del marketplace che avevamo annunciato per ${v.organisation}, con effetto dal ${v.when ?? ""}, non avverrà. Le Sue condizioni restano invariate.`,
    button: "Apri vendite e pagamenti",
    expiry: "Per le Sue vendite non cambia nulla.",
    ignore: "Riceve questa e-mail come amministratore globale dell'organizzazione.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} è stata cancellata`,
    intro: (v) =>
      `Abbiamo cancellato ${v.organisation} dall’Academy il ${v.when ?? ""}, con i suoi dati, i suoi file e gli account dei suoi membri.`,
    button: "Apri l’Academy",
    expiry:
      "Le fatture e le ricevute di pagamento che la legge ci obbliga a conservare vengono conservate per quel periodo. Ciò che HeyGen o Synthesia non hanno potuto cancellare tramite la loro API resta nel Suo account presso di loro finché non lo cancella.",
    ignore:
      "Riceve questa e-mail come ex amministratore globale dell’organizzazione; conferma la cancellazione (Condizioni per le organizzazioni, § 11, comma 3).",
  },
  export_ready: {
    subject: (v) => `L’esportazione di ${v.organisation} è pronta`,
    intro: (v) =>
      `L’esportazione di tutti i dati di ${v.organisation} nell’Academy è pronta per il download. Resta disponibile fino al ${v.when ?? ""}.`,
    button: "Scarica l’esportazione",
    expiry: "La conservi al sicuro: contiene dati personali dei Suoi membri.",
    ignore: "Riceve questa e-mail perché ha richiesto l’esportazione.",
  },
  maintenance_announced: {
    subject: (v) => `Manutenzione programmata dell’Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Il ${v.when ?? ""} effettuiamo la manutenzione dell’Academy. In questo periodo non è disponibile: non è possibile accedere, e tutte le persone collegate vengono disconnesse automaticamente all’inizio della manutenzione.`,
    button: "Apri l’Academy",
    expiry: "Le scriveremo se la data cambia. Se finiamo prima, potrà accedere di nuovo subito.",
    ignore:
      "Riceve questa e-mail perché ha un account nell’Academy. Gli avvisi sul funzionamento del servizio le arrivano indipendentemente dalle impostazioni di notifica.",
  },
  maintenance_changed: {
    subject: (v) => `Nuova data per la manutenzione dell’Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Abbiamo spostato la manutenzione dell’Academy che le avevamo annunciato. Ora si svolge il ${v.when ?? ""}. In questo periodo l’Academy non è disponibile, e tutte le persone collegate vengono disconnesse automaticamente all’inizio.`,
    button: "Apri l’Academy",
    expiry: "Le scriveremo se la data cambia. Se finiamo prima, potrà accedere di nuovo subito.",
    ignore:
      "Riceve questa e-mail perché ha un account nell’Academy. Gli avvisi sul funzionamento del servizio le arrivano indipendentemente dalle impostazioni di notifica.",
  },
  maintenance_cancelled: {
    subject: () => "Manutenzione dell’Academy annullata",
    intro: (v) =>
      `La manutenzione dell’Academy prevista per il ${v.when ?? ""} non avrà luogo. Può usare l’Academy come sempre.`,
    button: "Apri l’Academy",
    expiry: "Nient’altro cambia.",
    ignore:
      "Riceve questa e-mail perché ha un account nell’Academy. Gli avvisi sul funzionamento del servizio le arrivano indipendentemente dalle impostazioni di notifica.",
  },
  maintenance_live_affected: {
    subject: (v) => `La Sua sessione dal vivo e la manutenzione dell’Academy: ${v.when ?? ""}`,
    intro: (v) =>
      `Il ${v.when ?? ""} l’Academy è in manutenzione. Queste sessioni dal vivo a cui partecipa cadono in quel periodo, e la loro sala dal vivo non sarà disponibile:`,
    button: "Apri l’Academy",
    expiry: "Le scriveremo di nuovo se l’orario della manutenzione cambia.",
    ignore:
      "Riceve questa e-mail perché conduce queste sessioni, vi presenta o vi partecipa. Gli avvisi sul funzionamento del servizio Le arrivano indipendentemente dalle impostazioni delle notifiche.",
  },
  maintenance: {
    save: (start) =>
      `Salvi il suo lavoro per tempo ed esca prima delle ${start}. Ciò che non è salvato all’inizio della manutenzione (un testo aperto nell’editor, una risposta in un test, una conversazione in corso) va perso.`,
    courses:
      "I corsi in fase di creazione si fermano e riprendono da soli dopo; quelli nuovi partono dopo la manutenzione.",
    lab: "Lo stato del suo ambiente di lab viene salvato all’inizio della manutenzione.",
    live: "Le sessioni e gli appuntamenti dal vivo in questo periodo non si svolgono.",
    liveHost:
      "Lei conduce o presenta almeno una di esse: la sposti a un altro momento o la annulli, così che i partecipanti lo sappiano per tempo. L’Academy li informerà.",
    liveGuest:
      "Chi conduce la sessione decide se spostarla; in tal caso l’Academy La avviserà. Nel frattempo tenga conto della manutenzione nei Suoi piani.",
    payments: "In questo periodo non è possibile effettuare pagamenti.",
    note: (n) => `Dal team dell’Academy: ${n}`,
  },
  hello: (n) => `Buongiorno ${n},`,
  fallback: "Se il pulsante non funziona, copi questo link nel browser:",
  replyByMail: "Risponda a questa email per rispondere nel ticket; scriva sopra il testo citato.",
  calendar: {
    attached: "La voce di calendario è allegata; il Suo calendario la aggiorna se qualcosa cambia.",
    outlook: "L’appuntamento è nel Suo calendario di Outlook.",
    removed: "Il file di calendario allegato toglie l’appuntamento dal Suo calendario.",
    removed_outlook: "L’appuntamento è stato tolto dal Suo calendario di Outlook.",
  },
  rescheduled: {
    subject: (v) => `Modificata: ${v.topic ?? ""}`,
    intro: (v) => `«${v.topic ?? ""}» con ${v.organisation} è cambiata. Ora si tiene: ${v.when ?? ""}.`,
    button: "Apri la sessione",
    expiry: "La Sua iscrizione resta valida.",
    ignore: "Riceve questa email perché è iscritto.",
  },
  mentoring_booked: {
    subject: (v) => `Mentoring prenotato: ${v.when ?? ""}`,
    intro: (v) =>
      `Un appuntamento di mentoring con ${v.inviter ?? ""} è prenotato per ${v.when ?? ""}${v.topic ? `: «${v.topic}»` : "."}`,
    button: "Apri il mentoring",
    expiry: "All’ora di inizio il link La porta nella chiamata.",
    ignore: "Non può? Annulli l’appuntamento nello spazio di mentoring.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentoring annullato: ${v.when ?? ""}`,
    intro: (v) => `L’appuntamento di mentoring con ${v.inviter ?? ""} del ${v.when ?? ""} è stato annullato.`,
    button: "Apri il mentoring",
    expiry: "Può prenotare un nuovo appuntamento nello spazio.",
    ignore: "Riceve questa email perché l’appuntamento era Suo.",
  },
  magic: {
    subject: (v) => `Il Suo link di accesso a ${v.organisation}`,
    intro: (v) => `Faccia clic sul pulsante qui sotto per accedere a ${v.organisation}. Non serve la password.`,
    button: "Accedi",
    expiry: "Il link funziona una sola volta e scade tra 15 minuti.",
    ignore: "Se non l'ha richiesto Lei, può ignorare questa email.",
  },
  reset: {
    subject: () => "Scelga una nuova password",
    intro: (v) => `Qualcuno (speriamo Lei) ha chiesto di reimpostare la Sua password per ${v.organisation}.`,
    button: "Scegli una nuova password",
    expiry: "Il link funziona una sola volta e scade tra 1 ora.",
    ignore: "Se non l'ha richiesto Lei, ignori questa email: la Sua password resta invariata.",
  },
  invite: {
    subject: (v) => `Invito a ${v.organisation}`,
    intro: (v) => `${v.inviter ?? "La Sua organizzazione"} La invita a imparare con ${v.organisation} su Academy.`,
    button: "Accetta l'invito",
    expiry: "L'invito è valido per 7 giorni.",
    ignore: "Se non si aspettava questo invito, può ignorare questa email.",
  },
  message: {
    subject: (v) => `Nuovo messaggio da ${v.inviter ?? v.organisation}`,
    intro: (v) => `${v.inviter ?? "Qualcuno"} Le ha scritto su ${v.organisation}${v.topic ? `: «${v.topic}»` : "."}`,
    button: "Leggi il messaggio",
    expiry: "Risponda in Academy: le risposte a questa email non arrivano.",
    ignore: "Riceve un'email per conversazione finché non l'ha letta.",
  },
  registered: {
    subject: (v) => `È iscritto: ${v.topic ?? ""}`,
    intro: (v) => `È iscritto a «${v.topic ?? ""}» con ${v.organisation}: ${v.when ?? ""}.`,
    button: "Apri la sessione",
    expiry: "Dall'ora di inizio il link La porta nella sessione; prima, alla sua pagina di attesa.",
    ignore: "Non può partecipare? Annulli l'iscrizione nella pagina della sessione.",
  },
  sso_expiry: {
    subject: (v) => `Accesso aziendale di ${v.organisation}: il segreto client scade il ${v.when ?? ""}`,
    intro: (v) =>
      `Il segreto client dell'accesso aziendale «${v.topic ?? ""}» di ${v.organisation} scade il ${v.when ?? ""}. Dopo, il Suo personale non potrà più accedere con l'account aziendale. Crei un nuovo segreto nella registrazione dell'app e lo inserisca in Amministrazione → Accesso.`,
    button: "Apri l'accesso",
    expiry: "Riceve questo promemoria una volta per segreto.",
    ignore: "Lo riceve come amministratore dell'organizzazione.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation}: un webhook è stato messo in pausa`,
    intro: (v) =>
      `Gli invii al webhook ${v.topic ?? ""} di ${v.organisation} non sono riusciti per tre giorni, quindi la piattaforma lo ha messo in pausa. Per lui non viene più messo in coda nulla. Controlli il server ricevente, poi riattivi il webhook in Amministrazione → Integrazioni → Webhook; lì può inviare di nuovo gli invii non riusciti.`,
    button: "Apri i webhook",
    expiry: "Riceve questo messaggio una volta per ogni pausa.",
    ignore: "Lo riceve come amministratore dell'organizzazione.",
  },
} satisfies Partial<Lang>;
