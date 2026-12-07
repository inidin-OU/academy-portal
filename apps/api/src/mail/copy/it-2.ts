/** The mail texts in it, part 2 of 2 (the parts in the order the language lists them). */
import type { Lang } from "./types.js";

/** Italian subjects, messages and action labels for training, plan administration and account events. */
export const IT_2 = {
  training_assigned: {
    subject: (v) => `Formazione obbligatoria: ${v.topic ?? ""} entro il ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} Le chiede di completare la formazione «${v.topic ?? ""}» entro il ${v.when ?? ""}.`,
    button: "Inizia la formazione",
    expiry: "Glielo ricorderemo prima della scadenza.",
    ignore: "Riceve questa email perché fa parte di un team della Sua organizzazione che richiede questa formazione.",
  },
  training_suggested: {
    subject: (v) => `Formazione consigliata: ${v.topic ?? ""}`,
    intro: (v) => `${v.organisation} Le consiglia la formazione «${v.topic ?? ""}». È facoltativa.`,
    button: "Apri la formazione",
    expiry: "Per le formazioni facoltative non seguono promemoria.",
    ignore: "Riceve questa email perché fa parte di un team della Sua organizzazione.",
  },
  training_due: {
    subject: (v) => `Promemoria: ${v.topic ?? ""} scade il ${v.when ?? ""}`,
    intro: (v) =>
      `La Sua formazione obbligatoria «${v.topic ?? ""}» presso ${v.organisation} scade il ${v.when ?? ""}. La completi in tempo.`,
    button: "Continua la formazione",
    expiry: "I promemoria si fermano non appena completa il corso.",
    ignore: "Riceve questa email perché la Sua organizzazione richiede questa formazione.",
  },
  training_overdue: {
    subject: (v) => `Scaduta: ${v.topic ?? ""}`,
    intro: (v) =>
      `La Sua formazione obbligatoria «${v.topic ?? ""}» presso ${v.organisation} scadeva il ${v.when ?? ""}. La completi il prima possibile.`,
    button: "Completa la formazione",
    expiry: "Riceve questo promemoria ogni settimana finché la formazione non è fatta.",
    ignore: "Riceve questa email perché la Sua organizzazione richiede questa formazione.",
  },
  compliance_digest: {
    subject: (v) => `${v.organisation}: ${v.topic ?? "0"} formazioni obbligatorie scadute`,
    intro: (v) =>
      `In ${v.organisation} ci sono ${v.topic ?? "0"} formazioni obbligatorie scadute. La panoramica mostra chi deve ancora fare quale formazione.`,
    button: "Apri la panoramica",
    expiry: "Riceve questa panoramica il lunedì finché ci sono formazioni scadute.",
    ignore: "La riceve come amministratore dell'organizzazione.",
  },
  premium_started: {
    subject: (v) => `${v.organisation}: il Suo abbonamento Pro`,
    intro: () =>
      `grazie per aver prenotato Pro. Ecco la conferma del contratto con quanto ha prenotato; conservi questa e-mail.`,
    button: "Apri Pro",
    expiry: "Può disdire in qualsiasi momento in «Il mio account» → «Contratti»; le condizioni spiegano come.",
    ignore: "Se non ha prenotato Pro, receda con il link sopra o ci risponda.",
  },
  premium_trial_ending: {
    subject: (v) => `${v.organisation}: la Sua prova gratuita di Pro termina il ${v.when ?? ""}`,
    intro: (v) =>
      `La Sua prova gratuita di Pro termina il ${v.when ?? ""}. Poi costa ${v.topic ?? ""}. Se non vuole continuare, disdica prima; non verrà addebitato nulla.`,
    button: "Apri Pro",
    expiry: "Disdica in «Il mio account» → «Contratti»; le condizioni spiegano come.",
    ignore: "Riceve questa e-mail perché la Sua prova sta per terminare.",
  },
  premium_year_ending: {
    subject: (v) => `${v.organisation}: il Suo primo anno di Pro termina il ${v.when ?? ""}`,
    intro: (v) =>
      `Il Suo primo anno di Pro termina il ${v.when ?? ""}. Poi Pro continua ogni mese a ${v.topic ?? ""}, disdicibile in qualsiasi momento per la fine del mese. Se non vuole continuare, disdica entro il ${v.when ?? ""}.`,
    button: "Apri Pro",
    expiry: "Disdica in «Il mio account» → «Contratti»; le condizioni spiegano come.",
    ignore: "Riceve questa e-mail perché termina il primo anno del Suo piano annuale.",
  },
  premium_cancelled: {
    subject: (v) => `${v.organisation}: la Sua disdetta di Pro`,
    intro: (v) =>
      `abbiamo ricevuto la Sua disdetta di Pro il ${v.when ?? ""}. Pro termina il ${v.topic ?? ""}; dopo non verrà addebitato altro. Fino ad allora può usare tutto e ritirare la disdetta nella Sua pagina Pro.`,
    button: "Apri Pro",
    expiry: "Conservi questa e-mail come conferma della disdetta.",
    ignore: "Se non ha disdetto, ritiri la disdetta nella pagina Pro o ci risponda.",
  },
  premium_withdrawn: {
    subject: (v) => `${v.organisation}: il Suo recesso da Pro`,
    intro: (v) =>
      `abbiamo ricevuto il Suo recesso dal contratto Pro il ${v.when ?? ""}. Il Suo abbonamento è terminato.${v.topic ? ` Le rimborseremo ${v.topic} sul Suo metodo di pagamento entro 14 giorni.` : " Non è stato addebitato nulla."}`,
    button: "Apri Pro",
    expiry: "Conservi questa e-mail come conferma del recesso.",
    ignore: "Se non ha receduto, risponda a questa e-mail.",
  },
  premium_review: {
    subject: (v) => `${v.organisation}: abbiamo ricevuto la Sua dichiarazione su Pro`,
    intro: (v) =>
      `abbiamo ricevuto la Sua dichiarazione sul Suo contratto Pro il ${v.when ?? ""}. ${v.topic ?? ""} Il nostro team la esaminerà e Le risponderà.`,
    button: "Apri Pro",
    expiry: "Conservi questa e-mail come conferma di ricezione.",
    ignore: "Se non l'ha inviata, risponda a questa e-mail.",
  },
  declaration_received: {
    subject: (v) => `${v.organisation}: abbiamo ricevuto la Sua dichiarazione`,
    intro: (v) => `Abbiamo ricevuto la Sua dichiarazione sul Suo contratto il ${v.when ?? ""}. ${v.topic ?? ""}`,
    button: "Apri gli acquisti",
    expiry: "Conservi questa e-mail come conferma di ricezione.",
    ignore: "Se non è stato Lei a inviarla, risponda a questa e-mail.",
  },
  marketplace_seller_missing: {
    subject: (v) => `${v.organisation}: un pagamento del marketplace attende i Suoi dati di venditore`,
    intro: (v) =>
      `${v.organisation} ha denaro da vendite tramite il marketplace della piattaforma, ma il pagamento attende: i dati di venditore che servono alla piattaforma non sono ancora completi (o l’autofatturazione non è accettata). Li completi in Vendite e pagamenti; il prossimo pagamento lo includerà.`,
    button: "Apri i dati del venditore",
    expiry: "Riceve questa email quando un pagamento esclude la Sua organizzazione per questo motivo.",
    ignore: "La riceve come amministratore dell’organizzazione.",
  },
  plan_change_blocked: {
    subject: (v) => `${v.organisation} — Il cambio di piano programmato è stato annullato`,
    intro: (v) =>
      `Il modulo ${v.topic ?? ""} richiede ancora il piano attuale. Il cambio previsto per il ${v.when ?? ""} e le relative disdette sono stati annullati.`,
    button: "Controlla piano e moduli",
    expiry: "Scelga un’altra data o disdica il modulo prima di riprogrammare il cambio.",
    ignore: "Riceve questo messaggio in qualità di amministratore dell’organizzazione.",
  },
  plan_usage: {
    subject: (v) => `${v.organisation}: raggiunto il ${v.count ?? 0} % di una quota`,
    intro: (v) =>
      `${v.organisation} ha raggiunto questo mese il ${v.count ?? 0} % della quota «${v.topic ?? ""}» del suo piano (${v.when ?? ""}). ${(v.count ?? 0) >= 100 ? "L'apprendimento continua; nuovi file, stanze o partecipanti live oltre la quota vengono rifiutati finché non amplia il piano o libera spazio." : "Per ora non cambia nulla; al 100 % nuovi file, stanze o partecipanti live oltre la quota vengono rifiutati."}`,
    button: "Apri piano e utilizzo",
    expiry: "Riceve questo avviso una volta al mese per quota all'80 % e al 100 %.",
    ignore: "Lo riceve come amministratore dell'organizzazione.",
  },
  beta_plan_ending: {
    subject: (v) =>
      v.count !== undefined
        ? `${v.organisation}: il Suo piano beta termina tra ${v.count} giorni`
        : `${v.organisation}: il Suo piano beta termina il ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} prova ${v.topic ?? ""} nella nostra beta chiusa. La beta termina il ${v.when ?? ""}. Fino ad allora può scegliere il proprio piano in «Piano», anche uno più piccolo: sostituisce subito il piano beta. Senza un piano proprio, ${v.organisation} prosegue poi con Free; non si perde nulla e può sottoscrivere un piano in qualsiasi momento.`,
    button: "Scegliere un piano",
    expiry:
      "Riceve questo messaggio quando la fine della beta viene fissata o spostata, e ancora una volta una settimana prima.",
    ignore: "Lo riceve perché gestisce le finanze della Sua organizzazione.",
  },
  pro_monthly: {
    subject: (v) => `${v.organisation}: il Suo mese di studio`,
    intro: () => `ecco il Suo apprendimento in breve:`,
    button: "Apri la mia analisi",
    expiry: "Riceve questo messaggio una volta al mese perché ha attivato il resoconto mensile.",
    ignore: "Può disattivarlo in La mia analisi.",
  },
  account_deletion_scheduled: {
    subject: (v) => `Il Suo account ${v.organisation} verrà eliminato`,
    intro: (v) =>
      `Come richiesto, il Suo account su ${v.organisation} è ora disattivato: è stato disconnesso ovunque e non può accedere. Verrà eliminato definitivamente, con tutti i contenuti, il ${v.when ?? ""}.`,
    button: "Mantenere il mio account",
    expiry:
      "Fino ad allora questo link annulla l'eliminazione, una sola volta. Dopo, l'account non potrà essere ripristinato.",
    ignore: "Se non ha richiesto Lei l'eliminazione dell'account, apra il link e cambi la password.",
  },
  account_deleted: {
    subject: (v) => `Il Suo account ${v.organisation} è stato eliminato`,
    intro: (v) =>
      `Come richiesto, il Suo account su ${v.organisation} e tutto il suo contenuto sono stati eliminati. Le registrazioni che le Sue organizzazioni devono conservare, come le formazioni obbligatorie completate, restano senza il Suo nome.`,
    button: "Vai al sito",
    expiry: "Può creare un nuovo account in qualsiasi momento.",
    ignore: "Se non ha eliminato il Suo account, ci contatti subito.",
  },
  account_inactive: {
    subject: (v) => `Il Suo account ${v.organisation} sarà eliminato il ${v.when ?? ""}`,
    intro: (v) =>
      `Da quasi due anni nessuno accede al Suo account su ${v.organisation}. Gli account gratuiti non utilizzati per 24 mesi vengono eliminati con tutto il loro contenuto. Se non accede, elimineremo il Suo il ${v.when ?? ""}.`,
    button: "Acceda per mantenerlo",
    expiry:
      "Basta un accesso: i 24 mesi ricominciano. I documenti che la legge ci obbliga a conservare, come le fatture, restano conservati per quel periodo.",
    ignore: "Se l'account non Le serve più, non deve fare nulla.",
  },
  account_inactive_erased: {
    subject: (v) => `Il Suo account ${v.organisation} è stato eliminato`,
    intro: (v) =>
      `Per 24 mesi nessuno ha effettuato l'accesso al Suo account su ${v.organisation}. Come annunciato 30 giorni fa, lo abbiamo eliminato con tutto il suo contenuto. Le registrazioni che le Sue organizzazioni devono conservare, come le formazioni obbligatorie completate, restano senza il Suo nome.`,
    button: "Vai al sito",
    expiry:
      "Può creare un nuovo account in qualsiasi momento. Le fatture che la legge ci obbliga a conservare restano conservate per quel periodo.",
    ignore: "Riceve questa e-mail perché l'account era stato creato con questo indirizzo.",
  },
  passkey_added: {
    subject: (v) => `Nuova passkey per il Suo account su ${v.organisation}`,
    intro: (v) =>
      `Al Suo account su ${v.organisation} è appena stata aggiunta una nuova passkey, «${v.topic ?? ""}». Con essa accede da quel dispositivo con impronta, volto o PIN del dispositivo.`,
    button: "Vedi le passkey",
    expiry: "Le altre passkey restano valide.",
    ignore: "Non è stato Lei? Rimuova subito la passkey in Il mio account → Sicurezza e cambi la password.",
  },
  device_paired: {
    subject: (v) => `Nuovo dispositivo collegato al Suo account su ${v.organisation}`,
    intro: (v) =>
      `L’app Learning Companion su «${v.topic ?? ""}» è appena stata collegata al Suo account su ${v.organisation}. Ora può mostrare su quel dispositivo i Suoi corsi, messaggi e appuntamenti.`,
    button: "Vedi i dispositivi",
    expiry: "Gli altri dispositivi restano collegati.",
    ignore: "Non è stato Lei? Scolleghi subito il dispositivo in Il mio account → Dispositivi e cambi la password.",
  },
  email_change_confirm: {
    subject: (v) => `Confermi il Suo nuovo indirizzo email su ${v.organisation}`,
    intro: (v) =>
      `Ha chiesto di accedere d’ora in poi a ${v.organisation} con ${v.topic ?? "questo indirizzo"}. Lo confermi con il pulsante qui sotto mentre ha effettuato l’accesso al Suo account. Fino ad allora il Suo indirizzo attuale resta invariato.`,
    button: "Conferma l’indirizzo",
    expiry:
      "Il link funziona una sola volta, per 24 ore, e solo mentre ha effettuato l’accesso all’account che ha fatto la richiesta.",
    ignore: "Se non l’ha chiesto Lei, ignori questa email: non cambia nulla.",
  },
  email_change_taken: {
    subject: (v) => `Qualcuno voleva usare questo indirizzo email su ${v.organisation}`,
    intro: (v) =>
      `Una persona che ha effettuato l’accesso a un account su ${v.organisation} ha chiesto di accedere d’ora in poi con questo indirizzo. Questo indirizzo ha già un account su ${v.organisation}, perciò non è stato cambiato nulla.`,
    button: "Accedi",
    expiry: "Se è stato Lei: acceda con questo indirizzo, oppure elimini prima l’altro account e ripeta la richiesta.",
    ignore: "Se non è stato Lei, non deve fare nulla; il Suo account resta com’è.",
  },
  email_change_notice: {
    subject: (v) => `L’indirizzo email del Suo account su ${v.organisation} è stato cambiato`,
    intro: (v) =>
      `L’indirizzo con cui accede a ${v.organisation} è appena stato cambiato in ${v.topic ?? ""}, con conferma dal nuovo indirizzo. Se non è stato Lei, risponda subito a questa email o ci scriva${v.inviter ? ` a ${v.inviter}` : ""}: verifichiamo che sia Lei e ripristiniamo il Suo indirizzo.`,
    button: "Scriveteci",
    expiry:
      "È stato disconnesso dai Suoi dispositivi. D’ora in poi accede con il nuovo indirizzo; questo non riceverà più email sull’account.",
    ignore: "Se è stato Lei, non deve fare altro.",
  },
  email_changed: {
    subject: (v) => `Il Suo indirizzo email su ${v.organisation} è cambiato`,
    intro: (v) =>
      `${v.inviter ?? "Un amministratore"} ha cambiato l’indirizzo email con cui accede a ${v.organisation}. Ora è ${v.topic ?? ""}; la password resta la stessa.`,
    button: "Accedi",
    expiry: "È stato disconnesso dai Suoi dispositivi.",
    ignore: "Se non se lo aspettava, contatti subito gli amministratori della Sua organizzazione.",
  },
  voucher: {
    subject: (v) => `Un buono da ${v.organisation}`,
    intro: (v) =>
      `${v.organisation} Le regala un buono per la Sua prossima prenotazione. Il Suo codice: ${v.topic ?? ""}${v.when ? ` (valido fino al ${v.when})` : ""}. Lo inserisca quando prenota; lo trova anche in Il mio apprendimento.`,
    button: "Vedi le offerte",
    expiry: "Il buono è solo per Lei.",
    ignore:
      "Riceve questa email perché ha accettato i messaggi di questa organizzazione. Può revocarlo in Il mio apprendimento.",
  },
  platform_invite: {
    subject: (v) => `Invito nel team di ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Un amministratore"} ha aggiunto il Suo account al team che gestisce ${v.organisation}${v.topic ? ` come ${v.topic}` : ""}. Scelga una password per accedere.`,
    button: "Scegli una password",
    expiry: "Il link funziona una volta e scade tra 24 ore.",
    ignore: "Se non se lo aspettava, può ignorare questa email: senza il link non succede nulla.",
  },
  course_sources_changed: {
    subject: (v) => `Le fonti di «${v.topic ?? ""}» sono cambiate`,
    intro: (v) =>
      `Alcuni documenti da cui sono state redatte lezioni di «${v.topic ?? ""}» presso ${v.organisation} sono cambiati o sono stati rimossi (${v.count ?? 1} ${v.count === 1 ? "lezione" : "lezioni"}). Le verifichi, le faccia redigere di nuovo o confermi che sono ancora attuali.`,
    button: "Verifica il corso",
    expiry: "L'avviso si chiude quando ogni lezione segnalata è aggiornata o confermata.",
    ignore: "Riceve questa email perché si occupa di questo corso.",
  },
  knowledge_upload_decided: {
    subject: (v) =>
      v.when === "approved"
        ? `Il Suo file «${v.topic ?? ""}» è stato approvato`
        : v.when === "rejected"
          ? `Il Suo file «${v.topic ?? ""}» non è stato approvato`
          : `Il Suo file «${v.topic ?? ""}» è stato eliminato`,
    intro: (v) =>
      v.when === "approved"
        ? `Un amministratore di ${v.organisation} ha approvato il Suo file «${v.topic ?? ""}». Ora fa parte delle conoscenze dell'organizzazione.`
        : v.when === "rejected"
          ? `Un amministratore di ${v.organisation} non ha approvato il Suo file «${v.topic ?? ""}». Quanto letto da esso è stato eliminato.`
          : `Nessuno presso ${v.organisation} ha deciso sul Suo file «${v.topic ?? ""}» entro 30 giorni, quindi quanto letto da esso è stato eliminato. Può caricarlo di nuovo.`,
    button: "Vedi i Suoi file",
    expiry: "Il file stesso è stato eliminato subito dopo la lettura.",
    ignore: "Riceve questa email perché ha caricato questo file.",
  },
  knowledge_uploads_waiting: {
    subject: () => "Alcuni file attendono la Sua decisione",
    intro: (v) =>
      `${v.count ?? 1} ${v.count === 1 ? "file caricato" : "file caricati"} da formatori presso ${v.organisation} ${v.count === 1 ? "attende" : "attendono"} un amministratore. Finché nessuno decide non vengono usati; dopo 30 giorni vengono eliminati.`,
    button: "Decidi sui file",
    expiry: "Riceve questo messaggio al massimo una volta al giorno finché ci sono file in attesa.",
    ignore: "Riceve questa email perché amministra questa organizzazione.",
  },
  lms_guests_erasure: {
    subject: (v) => `${v.organisation}: le persone della Sua piattaforma di apprendimento saranno eliminate`,
    intro: (v) =>
      `Da oggi le persone che aprono un corso di ${v.organisation} da una piattaforma di apprendimento (cmi5, LTI) sono solo ospiti di quel corso e vengono eliminate al termine. Le ${v.count ?? ""} persone che le Sue piattaforme di apprendimento hanno creato in precedenza nell'Academy saranno eliminate con i loro progressi il ${v.when ?? ""}. I loro risultati restano nella Sua piattaforma di apprendimento.`,
    button: "Apri l'Academy",
    expiry: "Non deve fare nulla. Chi desidera conservare i propri progressi può creare un proprio account Academy.",
    ignore: "Riceve questa e-mail perché amministra la Sua organizzazione nell'Academy.",
  },
  lms_link_request: {
    subject: (v) => `${v.organisation}: richiesta esterna – è Lei?`,
    intro: (v) =>
      `Qualcuno ha aperto il corso «${v.topic ?? ""}» di ${v.organisation} da una piattaforma di apprendimento con l'identificativo che ha collegato al Suo account Academy. Solo se è stato Lei, lo confermi nell'Academy entro cinque minuti; il corso si apre allora con i Suoi progressi. Se non è stato Lei, scelga «No»: il collegamento viene bloccato.`,
    button: "Rispondi nell'Academy",
    expiry: "Senza risposta, il corso si apre come ospite.",
    ignore: "Riceve questa e-mail perché ha collegato una piattaforma di apprendimento al Suo account Academy.",
  },
  submission_graded: {
    subject: (v) =>
      v.when === "passed"
        ? `La Sua consegna «${v.topic ?? ""}» è superata`
        : v.when === "failed"
          ? `La Sua consegna «${v.topic ?? ""}» non è superata`
          : `La Sua consegna «${v.topic ?? ""}» Le è stata restituita`,
    intro: (v) =>
      v.when === "passed"
        ? `Un formatore o una formatrice di ${v.organisation} ha valutato la Sua consegna per «${v.topic ?? ""}»: superata.`
        : v.when === "failed"
          ? `Un formatore o una formatrice di ${v.organisation} ha valutato la Sua consegna per «${v.topic ?? ""}»: non superata. Può consegnarla di nuovo nella lezione.`
          : `Un formatore o una formatrice di ${v.organisation} Le ha restituito la consegna per «${v.topic ?? ""}» e chiede delle modifiche. Può consegnarla di nuovo nella lezione.`,
    button: "Apri la lezione",
    expiry: "Il riscontro è nella lezione, non in questa e-mail.",
    ignore: "Può disattivare queste e-mail in Il mio account → Notifiche e calendario.",
  },
  cancelled: {
    subject: (v) => `Annullata: ${v.topic ?? ""}`,
    intro: (v) => `«${v.topic ?? ""}» con ${v.organisation} il ${v.when ?? ""} è stata annullata.`,
    button: "Vedi le sessioni",
    expiry: "Se ha pagato, l’organizzazione La rimborsa.",
    ignore: "Riceve questa e-mail perché era iscritto.",
  },
  organisation_confirm: {
    subject: (v) => `Confermi la Sua email per creare ${v.organisation}`,
    intro: (v) =>
      `Ha chiesto di creare ${v.organisation} nell'Academy. Confermi il Suo indirizzo email: l'organizzazione, il Suo account di amministratore e il Suo accesso vengono creati solo allora.`,
    button: "Conferma e crea l'organizzazione",
    expiry: "Il link funziona una sola volta e scade dopo 24 ore. Senza di esso non viene creato nulla.",
    ignore: "Se non l'ha richiesto Lei, può ignorare questa email: senza il link non succede nulla.",
  },
  welcome: {
    subject: (v) => `Confermi la Sua email per ${v.organisation}`,
    intro: (v) =>
      `Le diamo il benvenuto su ${v.organisation}! Confermi il Suo indirizzo email e scelga una password, poi potrà trovare corsi e iniziare a imparare.`,
    button: "Conferma e scegli la password",
    expiry: "Il link funziona una volta e scade tra 24 ore.",
    ignore: "Se non si è registrato, ignori questa email: senza il link non succede nulla.",
  },
} satisfies Partial<Lang>;
