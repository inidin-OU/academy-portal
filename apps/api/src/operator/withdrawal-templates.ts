/**
 * The portal's template of the withdrawal information (ADR 0563), in German, English and Estonian:
 * the model withdrawal information of Annex I of the Consumer Rights Directive (Anlage 1 and 2 zu
 * Art. 246a § 1 EGBGB in German), with the ways of ADR 0281 (the online function of Art. 11a under
 * My account → Contracts) and when the right ends early for digital content and for services
 * (Art. 16 (m) and (a) as amended by Directive (EU) 2019/2161; § 356 (5) and (4) BGB). The texts are
 * drafts: review with counsel. {company}, {address}, {email}, {phone} and {cancelUrl} are filled in
 * where the text is shown.
 *
 * The admin console keeps this file as an exact copy, the starting point for an own text (its
 * copies.json, checked by its scripts/copy-check.mjs). So it imports nothing; after a change here,
 * take it over there with `node scripts/copy-check.mjs --from <portal checkout>`.
 */

/** A heading and its grouped paragraphs in a localized withdrawal notice. */
export interface TemplateBlock {
  heading?: string;
  paragraphs: string[][];
}

/** The dated notice title and ordered blocks used to render a withdrawal template. */
export interface WithdrawalTemplate {
  title: string;
  stand: string;
  blocks: TemplateBlock[];
}

const DE: WithdrawalTemplate = {
  title: "Widerrufsbelehrung",
  stand: "Stand: Dezember 2026",
  blocks: [
    {
      heading: "Widerrufsrecht",
      paragraphs: [
        ["Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen."],
        ["Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses."],
        [
          "Um Ihr Widerrufsrecht auszuüben, müssen Sie uns",
          "{company}, {address}, E-Mail: {email}, Tel.: {phone},",
          "mittels einer eindeutigen Erklärung (z. B. ein mit der Post versandter Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das unten stehende Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.",
        ],
        [
          "Sie können den Widerruf auch angemeldet unter „Mein Konto“ → „Verträge“ ({cancelUrl}), über ein Support-Ticket unter „Hilfe“ oder über das Kontaktformular der Website erklären. Erklären Sie ihn unter „Mein Konto“ → „Verträge“, übermitteln wir Ihnen unverzüglich auf einem dauerhaften Datenträger (per E-Mail) eine Eingangsbestätigung mit dem Inhalt Ihrer Widerrufserklärung sowie Datum und Uhrzeit ihres Eingangs.",
        ],
        [
          "Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.",
        ],
      ],
    },
    {
      heading: "Folgen des Widerrufs",
      paragraphs: [
        [
          "Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.",
        ],
        [
          "Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen soll, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.",
        ],
      ],
    },
    {
      heading: "Vorzeitiges Erlöschen des Widerrufsrechts",
      paragraphs: [
        [
          "Bei einem Vertrag über die Bereitstellung von digitalen Inhalten, die sich nicht auf einem körperlichen Datenträger befinden (etwa ein Kurs), erlischt Ihr Widerrufsrecht, wenn wir mit der Vertragserfüllung begonnen haben, nachdem Sie ausdrücklich zugestimmt haben, dass wir vor Ablauf der Widerrufsfrist damit beginnen, Sie Ihre Kenntnis davon bestätigt haben, dass durch Ihre Zustimmung mit Beginn der Vertragserfüllung Ihr Widerrufsrecht erlischt, und wir Ihnen den Vertrag auf einem dauerhaften Datenträger bestätigt haben.",
        ],
        [
          "Bei einem Vertrag über Dienstleistungen erlischt Ihr Widerrufsrecht, wenn wir die Dienstleistung vollständig erbracht haben und mit der Ausführung erst begonnen haben, nachdem Sie dazu Ihre ausdrückliche Zustimmung gegeben und gleichzeitig Ihre Kenntnis davon bestätigt haben, dass Sie Ihr Widerrufsrecht bei vollständiger Vertragserfüllung durch uns verlieren.",
        ],
      ],
    },
    {
      heading: "Muster-Widerrufsformular",
      paragraphs: [
        [
          "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)",
        ],
        ["– An {company}, {address}, E-Mail: {email}:"],
        [
          "– Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung der folgenden Dienstleistung (*)",
        ],
        ["– Bestellt am (*)/erhalten am (*)"],
        ["– Name des/der Verbraucher(s)"],
        ["– Anschrift des/der Verbraucher(s)"],
        ["– Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)"],
        ["– Datum"],
        ["(*) Unzutreffendes streichen."],
      ],
    },
  ],
};

/** The same in English: the wording of Annex I of the Consumer Rights Directive. */
const EN: WithdrawalTemplate = {
  title: "Right of withdrawal",
  stand: "As of December 2026",
  blocks: [
    {
      heading: "Right of withdrawal",
      paragraphs: [
        ["You have the right to withdraw from this contract within 14 days without giving any reason."],
        ["The withdrawal period will expire after 14 days from the day of the conclusion of the contract."],
        [
          "To exercise the right of withdrawal, you must inform us",
          "{company}, {address}, email: {email}, phone: {phone},",
          "of your decision to withdraw from this contract by an unequivocal statement (e.g. a letter sent by post or an email). You may use the model withdrawal form below, but it is not obligatory.",
        ],
        [
          "You can also withdraw signed in under My account → Contracts ({cancelUrl}), through a support ticket under Help, or through the contact form on the website. If you withdraw under My account → Contracts, we will send you an acknowledgement of receipt on a durable medium (by email) without delay, with the content of your withdrawal and the date and time it was received.",
        ],
        [
          "To meet the withdrawal deadline, it is sufficient for you to send your communication concerning your exercise of the right of withdrawal before the withdrawal period has expired.",
        ],
      ],
    },
    {
      heading: "Effects of withdrawal",
      paragraphs: [
        [
          "If you withdraw from this contract, we shall reimburse to you all payments received from you, including the costs of delivery (with the exception of the supplementary costs resulting from your choice of a type of delivery other than the least expensive type of standard delivery offered by us), without undue delay and in any event not later than 14 days from the day on which we are informed about your decision to withdraw from this contract. We will carry out such reimbursement using the same means of payment as you used for the initial transaction, unless you have expressly agreed otherwise; in any event, you will not incur any fees as a result of such reimbursement.",
        ],
        [
          "If you requested to begin the performance of services during the withdrawal period, you shall pay us an amount which is in proportion to what has been provided until you have communicated us your withdrawal from this contract, in comparison with the full coverage of the contract.",
        ],
      ],
    },
    {
      heading: "When the right of withdrawal ends early",
      paragraphs: [
        [
          "For a contract for digital content not supplied on a tangible medium (such as a course), your right of withdrawal ends once we have begun to perform the contract after you expressly consented to our beginning before the withdrawal period ends and acknowledged that you thereby lose your right of withdrawal, and we have confirmed the contract to you on a durable medium.",
        ],
        [
          "For a contract for services, your right of withdrawal ends once we have performed the service in full, if we began only after you expressly consented to it and at the same time acknowledged that you lose your right of withdrawal once we have performed the contract in full.",
        ],
      ],
    },
    {
      heading: "Model withdrawal form",
      paragraphs: [
        ["(Complete and return this form only if you wish to withdraw from the contract.)"],
        ["– To {company}, {address}, email: {email}:"],
        [
          "– I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract of sale of the following goods (*)/for the provision of the following service (*)",
        ],
        ["– Ordered on (*)/received on (*)"],
        ["– Name of consumer(s)"],
        ["– Address of consumer(s)"],
        ["– Signature of consumer(s) (only if this form is notified on paper)"],
        ["– Date"],
        ["(*) Delete as appropriate."],
      ],
    },
  ],
};

/** The same in Estonian: the wording of the Estonian version of Annex I. */
const ET: WithdrawalTemplate = {
  title: "Taganemisõigus",
  stand: "Seisuga detsember 2026",
  blocks: [
    {
      heading: "Taganemisõigus",
      paragraphs: [
        ["Teil on õigus 14 päeva jooksul ilma põhjust avaldamata käesolevast lepingust taganeda."],
        ["Taganemistähtaeg möödub 14 päeva pärast lepingu sõlmimise päeva."],
        [
          "Taganemisõiguse kasutamiseks peate meid",
          "{company}, {address}, e-post: {email}, telefon: {phone},",
          "teavitama oma otsusest käesolevast lepingust taganeda ühemõttelise avaldusega (nt posti teel saadetud kiri või e-kiri). Võite kasutada allolevat taganemise tüüpvormi, kuid see ei ole kohustuslik.",
        ],
        [
          "Taganemisavalduse saate esitada ka sisselogituna jaotises „Minu konto“ → „Lepingud“ ({cancelUrl}), tugipäringuga jaotises „Abi“ või veebisaidi kontaktivormi kaudu. Kui esitate selle jaotises „Minu konto“ → „Lepingud“, saadame teile viivitamata püsival andmekandjal (e-postiga) kinnituse, milles on teie taganemisavalduse sisu ning selle kättesaamise kuupäev ja kellaaeg.",
        ],
        [
          "Taganemistähtajast kinnipidamiseks piisab, kui saadate teate taganemisõiguse kasutamise kohta enne taganemistähtaja möödumist.",
        ],
      ],
    },
    {
      heading: "Taganemise tagajärjed",
      paragraphs: [
        [
          "Kui te käesolevast lepingust taganete, tagastame teile kõik teilt saadud maksed, sealhulgas kättetoimetamiskulud (välja arvatud lisakulud, mis tulenevad teie valitud kättetoimetamise viisist, mis erineb meie pakutud kõige odavamast tavapärasest kättetoimetamise viisist), viivitamata, kuid mitte hiljem kui 14 päeva möödumisel päevast, mil meid teavitati teie otsusest käesolevast lepingust taganeda. Teeme tagasimaksed, kasutades sama makseviisi, mida kasutasite esialgse tehingu puhul, kui te ei ole sõnaselgelt nõustunud teistsuguse kokkuleppega; mingil juhul ei kaasne tagasimaksetega teile lisakulusid.",
        ],
        [
          "Kui te taotlesite, et teenuse osutamine algaks taganemistähtaja jooksul, maksate meile summa, mis on proportsionaalne teenuse osaga, mis osutati kuni teie poolt meile käesolevast lepingust taganemisest teatamiseni, võrreldes lepinguga ette nähtud teenuse kogumahuga.",
        ],
      ],
    },
    {
      heading: "Taganemisõiguse ennetähtaegne lõppemine",
      paragraphs: [
        [
          "Lepingu puhul, mis käsitleb füüsilisel andmekandjal mitte edastatava digitaalse sisu üleandmist (näiteks kursus), lõpeb teie taganemisõigus, kui oleme lepingu täitmist alustanud pärast seda, kui andsite sõnaselge nõusoleku, et alustame enne taganemistähtaja möödumist, ja kinnitasite, et olete teadlik, et kaotate seeläbi taganemisõiguse, ning oleme lepingu teile püsival andmekandjal kinnitanud.",
        ],
        [
          "Teenuse osutamise lepingu puhul lõpeb teie taganemisõigus, kui oleme teenuse täielikult osutanud ja alustasime selle osutamist alles pärast seda, kui andsite selleks sõnaselge nõusoleku ja kinnitasite samal ajal, et olete teadlik, et kaotate taganemisõiguse, kui oleme lepingu täielikult täitnud.",
        ],
      ],
    },
    {
      heading: "Taganemise tüüpvorm",
      paragraphs: [
        ["(Täitke ja tagastage käesolev vorm üksnes juhul, kui soovite lepingust taganeda.)"],
        ["– Kellele: {company}, {address}, e-post: {email}:"],
        [
          "– Mina/meie (*) teatan/teatame (*), et taganen/taganeme (*) minu/meie (*) poolt sõlmitud lepingust, mis käsitleb järgmiste kaupade (*) ostu / järgmiste teenuste (*) osutamist",
        ],
        ["– Tellimuse esitamise kuupäev (*) / kauba kättesaamise kuupäev (*)"],
        ["– Tarbija(te) nimi"],
        ["– Tarbija(te) aadress"],
        ["– Tarbija(te) allkiri (ainult paberil esitatava teate puhul)"],
        ["– Kuupäev"],
        ["(*) Mittevajalik maha tõmmata."],
      ],
    },
  ],
};

/** The template's languages, in the order the portal gives them. */
export const WITHDRAWAL_TEMPLATES: readonly (readonly [string, WithdrawalTemplate])[] = [
  ["de", DE],
  ["en", EN],
  ["et", ET],
];

/** The language a reader without a template in theirs gets. */
export const TEMPLATE_DEFAULT_LANGUAGE = "en";

/** The template in `language` (German, English, Estonian), else the English one. */
export function withdrawalTemplate(language: string): WithdrawalTemplate {
  return WITHDRAWAL_TEMPLATES.find(([l]) => l === language)?.[1] ?? EN;
}
