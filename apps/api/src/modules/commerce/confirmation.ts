import {
  organisationLegalPageUrl,
  textLocale,
  websiteOfPortal,
  WITHDRAWAL_DAYS,
  type Locale,
  type OrganisationLegalDocument,
  type OrganisationLegalLinks,
  type TextLocale,
  type WithdrawalWaiver,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { moment } from "../../premium/texts.js";

export { confirmOfferCancellation } from "./cancellation-confirmation.js";
import { siteNameOf } from "../../auth/invitations.js";
import { operatorSettings } from "../../operator/operator.js";
import { isListed, onWebsite, profileOf } from "../organisation/repo.js";
import type * as live from "../live/repo.js";

/** What a fulfilled order hands on to be confirmed after its transaction: the order, and a live session's registration mail. */
export type Confirm = { tenantId: string; orderId: string; userId: string; session: live.SessionRecord | null };

const money = (cents: number, currency: string, locale: Locale) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

/**
 * The confirmation on a durable medium (Art. 8(7) Consumer Rights Directive, ADR 0254): what was
 * bought, from whom, the waiver the buyer gave and when, and where the seller's terms of sale and
 * withdrawal information are. Kept here, by language, because the server writes the email.
 */
const W: Record<
  TextLocale,
  {
    price: (p: string) => string;
    onInvoice: string;
    seller: (o: string) => string;
    sellerPlatform: (o: string) => string;
    /** A course on request (ADR 0278): the Academy sells it itself. */
    sellerAcademy: (o: string) => string;
    courseRequest: string;
    waiver: Record<WithdrawalWaiver, (when: string) => string>;
    /**
     * The two statements for digital content (ADR 0285), word for word as the buyer ticked them: the
     * line saying when, the express consent naming the seller, and the acknowledgement.
     */
    statements: { intro: (when: string) => string; consent: (seller: string) => string; acknowledgement: string };
    noWaiver: string;
    labels: { sales: string; withdrawal: string; imprint: string; legal: string };
  }
> = {
  en: {
    price: (p) => `Price: ${p}`,
    onInvoice: "to pay by invoice",
    seller: (o) => `Seller: ${o}`,
    sellerPlatform: (o) => `Seller: the Academy, on behalf of ${o}, which provides it.`,
    sellerAcademy: (o) => `Seller: ${o}, which runs the Academy.`,
    courseRequest: "Course on request",
    waiver: {
      content: (w) =>
        `On ${w} you asked for access to start at once, before the withdrawal period ends, and acknowledged that you lose your right of withdrawal when it does.`,
      service: (w) =>
        `On ${w} you asked for the service to start before the withdrawal period ends. If you withdraw, you pay for what was provided until then; once it has been provided in full, your right of withdrawal ends.`,
    },
    statements: {
      intro: (w) => `On ${w} you gave these two statements:`,
      consent: (s) =>
        `“I expressly consent to ${s} beginning to supply the purchased digital course content before the end of the 14-day withdrawal period.”`,
      acknowledgement:
        "“I acknowledge that I will lose my right of withdrawal once supply of the digital content begins.”",
    },
    noWaiver: `You may withdraw from this contract within ${WITHDRAWAL_DAYS} days without giving a reason; the withdrawal information says how.`,
    labels: { sales: "Terms of sale", withdrawal: "Withdrawal information", imprint: "Imprint", legal: "Legal texts" },
  },
  de: {
    price: (p) => `Preis: ${p}`,
    onInvoice: "zahlbar per Rechnung",
    seller: (o) => `Verkäufer: ${o}`,
    sellerPlatform: (o) => `Verkäufer: die Academy, im Auftrag von ${o}, die das Angebot erbringt.`,
    sellerAcademy: (o) => `Verkäufer: ${o}, Betreiberin der Academy.`,
    courseRequest: "Kurs auf Anfrage",
    waiver: {
      content: (w) =>
        `Sie haben am ${w} verlangt, dass der Zugang sofort und vor Ablauf der Widerrufsfrist beginnt, und bestätigt, dass Sie damit Ihr Widerrufsrecht verlieren.`,
      service: (w) =>
        `Sie haben am ${w} verlangt, dass die Leistung vor Ablauf der Widerrufsfrist beginnt. Widerrufen Sie, zahlen Sie für das bis dahin Erbrachte; ist die Leistung vollständig erbracht, erlischt Ihr Widerrufsrecht.`,
    },
    statements: {
      intro: (w) => `Sie haben am ${w} diese beiden Erklärungen abgegeben:`,
      consent: (s) =>
        `„Ich stimme ausdrücklich zu, dass ${s} vor Ablauf der 14-tägigen Widerrufsfrist mit der Bereitstellung der gekauften digitalen Kursinhalte beginnt.“`,
      acknowledgement:
        "„Mir ist bekannt, dass ich mein Widerrufsrecht verliere, sobald mit der Bereitstellung der digitalen Inhalte begonnen wird.“",
    },
    noWaiver: `Sie können diesen Vertrag binnen ${WITHDRAWAL_DAYS} Tagen ohne Angabe von Gründen widerrufen; wie, steht in der Widerrufsbelehrung.`,
    labels: {
      sales: "Verkaufsbedingungen",
      withdrawal: "Widerrufsbelehrung",
      imprint: "Impressum",
      legal: "Rechtstexte",
    },
  },
  fr: {
    price: (p) => `Prix : ${p}`,
    onInvoice: "payable sur facture",
    seller: (o) => `Vendeur : ${o}`,
    sellerPlatform: (o) => `Vendeur : l’Academy, pour le compte de ${o}, qui fournit la prestation.`,
    sellerAcademy: (o) => `Vendeur : ${o}, qui exploite l'Academy.`,
    courseRequest: "Cours sur demande",
    waiver: {
      content: (w) =>
        `Le ${w}, vous avez demandé que l’accès commence immédiatement, avant la fin du délai de rétractation, et reconnu perdre ainsi votre droit de rétractation.`,
      service: (w) =>
        `Le ${w}, vous avez demandé que la prestation commence avant la fin du délai de rétractation. Si vous vous rétractez, vous payez ce qui a été fourni jusque-là ; une fois la prestation entièrement fournie, votre droit de rétractation prend fin.`,
    },
    statements: {
      intro: (w) => `Le ${w}, vous avez fait ces deux déclarations :`,
      consent: (s) =>
        `« Je consens expressément à ce que ${s} commence la fourniture des contenus de cours numériques achetés avant la fin du délai de rétractation de 14 jours. »`,
      acknowledgement:
        "« Je reconnais que je perdrai mon droit de rétractation dès que la fourniture des contenus numériques aura commencé. »",
    },
    noWaiver: `Vous pouvez vous rétracter de ce contrat dans un délai de ${WITHDRAWAL_DAYS} jours sans donner de motif ; les informations sur la rétractation expliquent comment.`,
    labels: {
      sales: "Conditions de vente",
      withdrawal: "Informations sur la rétractation",
      imprint: "Mentions légales",
      legal: "Textes juridiques",
    },
  },
  es: {
    price: (p) => `Precio: ${p}`,
    onInvoice: "a pagar por factura",
    seller: (o) => `Vendedor: ${o}`,
    sellerPlatform: (o) => `Vendedor: la Academy, por cuenta de ${o}, que presta el servicio.`,
    sellerAcademy: (o) => `Vendedor: ${o}, que gestiona la Academy.`,
    courseRequest: "Curso a petición",
    waiver: {
      content: (w) =>
        `El ${w} solicitó que el acceso empezara de inmediato, antes de que termine el plazo de desistimiento, y reconoció que con ello pierde su derecho de desistimiento.`,
      service: (w) =>
        `El ${w} solicitó que el servicio empezara antes de que termine el plazo de desistimiento. Si desiste, paga lo prestado hasta entonces; una vez prestado por completo, su derecho de desistimiento termina.`,
    },
    statements: {
      intro: (w) => `El ${w} realizó estas dos declaraciones:`,
      consent: (s) =>
        `«Consiento expresamente que ${s} comience el suministro de los contenidos digitales del curso adquiridos antes de que finalice el plazo de desistimiento de 14 días.»`,
      acknowledgement:
        "«Reconozco que perderé mi derecho de desistimiento en cuanto comience el suministro de los contenidos digitales.»",
    },
    noWaiver: `Puede desistir de este contrato en un plazo de ${WITHDRAWAL_DAYS} días sin indicar el motivo; la información sobre el desistimiento explica cómo.`,
    labels: {
      sales: "Condiciones de venta",
      withdrawal: "Información sobre el desistimiento",
      imprint: "Aviso legal",
      legal: "Textos legales",
    },
  },
  it: {
    price: (p) => `Prezzo: ${p}`,
    onInvoice: "da pagare con fattura",
    seller: (o) => `Venditore: ${o}`,
    sellerPlatform: (o) => `Venditore: l’Academy, per conto di ${o}, che fornisce la prestazione.`,
    sellerAcademy: (o) => `Venditore: ${o}, che gestisce l'Academy.`,
    courseRequest: "Corso su richiesta",
    waiver: {
      content: (w) =>
        `Il ${w} ha chiesto che l’accesso iniziasse subito, prima della fine del periodo di recesso, e ha riconosciuto che così perde il Suo diritto di recesso.`,
      service: (w) =>
        `Il ${w} ha chiesto che il servizio iniziasse prima della fine del periodo di recesso. Se recede, paga quanto fornito fino ad allora; una volta fornito interamente, il Suo diritto di recesso termina.`,
    },
    statements: {
      intro: (w) => `Il ${w} ha reso queste due dichiarazioni:`,
      consent: (s) =>
        `«Acconsento espressamente che ${s} inizi la fornitura dei contenuti digitali del corso acquistati prima della scadenza del periodo di recesso di 14 giorni.»`,
      acknowledgement:
        "«Prendo atto che perderò il mio diritto di recesso non appena sarà iniziata la fornitura dei contenuti digitali.»",
    },
    noWaiver: `Può recedere da questo contratto entro ${WITHDRAWAL_DAYS} giorni senza indicarne il motivo; le informazioni sul recesso spiegano come.`,
    labels: {
      sales: "Condizioni di vendita",
      withdrawal: "Informazioni sul recesso",
      imprint: "Note legali",
      legal: "Testi legali",
    },
  },
  et: {
    price: (p) => `Hind: ${p}`,
    onInvoice: "tasumisele arve alusel",
    seller: (o) => `Müüja: ${o}`,
    sellerPlatform: (o) => `Müüja: Academy, organisatsiooni ${o} nimel, kes teenust osutab.`,
    sellerAcademy: (o) => `Müüja: ${o}, Academy haldaja.`,
    courseRequest: "Tellimuskursus",
    waiver: {
      content: (w) =>
        `Palusite ${w}, et juurdepääs algaks kohe, enne taganemistähtaja lõppu, ja kinnitasite, et kaotate sellega oma taganemisõiguse.`,
      service: (w) =>
        `Palusite ${w}, et teenuse osutamine algaks enne taganemistähtaja lõppu. Kui taganete, tasute seni osutatu eest; kui teenus on täielikult osutatud, lõpeb teie taganemisõigus.`,
    },
    statements: {
      intro: (w) => `Andsite ${w} need kaks kinnitust:`,
      consent: (s) =>
        `„Annan sõnaselge nõusoleku, et ${s} alustab ostetud digitaalse kursusesisu edastamist enne 14-päevase taganemistähtaja lõppu.“`,
      acknowledgement:
        "„Olen teadlik, et kaotan oma taganemisõiguse niipea, kui digitaalse sisu edastamist alustatakse.“",
    },
    noWaiver: `Võite sellest lepingust ${WITHDRAWAL_DAYS} päeva jooksul põhjust esitamata taganeda; kuidas, on kirjas taganemisteabes.`,
    labels: {
      sales: "Müügitingimused",
      withdrawal: "Taganemisteave",
      imprint: "Ettevõtte andmed",
      legal: "Õigustekstid",
    },
  },
};

/** Repeated at Stripe's pay button (as for the companion's single purchase, ADR 0148). */
const AT_PAY: Record<TextLocale, Record<WithdrawalWaiver, string>> = {
  en: {
    content: "You asked for access to start at once and acknowledged that your right of withdrawal ends when it does.",
    service:
      "You asked for the service to start within the withdrawal period: if you withdraw, you pay for what was provided; once provided in full, the right ends.",
  },
  de: {
    content:
      "Sie haben verlangt, dass der Zugang sofort beginnt, und bestätigt, dass Ihr Widerrufsrecht damit erlischt.",
    service:
      "Sie haben verlangt, dass die Leistung innerhalb der Widerrufsfrist beginnt: Bei Widerruf zahlen Sie das bis dahin Erbrachte; nach vollständiger Erbringung erlischt das Recht.",
  },
  fr: {
    content:
      "Vous avez demandé que l’accès commence immédiatement et reconnu que votre droit de rétractation prend fin à ce moment.",
    service:
      "Vous avez demandé que la prestation commence pendant le délai de rétractation : en cas de rétractation, vous payez ce qui a été fourni ; une fois la prestation entièrement fournie, le droit prend fin.",
  },
  es: {
    content:
      "Solicitó que el acceso empezara de inmediato y reconoció que su derecho de desistimiento termina con ello.",
    service:
      "Solicitó que el servicio empezara dentro del plazo de desistimiento: si desiste, paga lo prestado; una vez prestado por completo, el derecho termina.",
  },
  it: {
    content:
      "Ha chiesto che l’accesso iniziasse subito e ha riconosciuto che il Suo diritto di recesso termina con esso.",
    service:
      "Ha chiesto che il servizio iniziasse durante il periodo di recesso: se recede, paga quanto fornito; una volta fornito interamente, il diritto termina.",
  },
  et: {
    content: "Palusite, et juurdepääs algaks kohe, ja kinnitasite, et teie taganemisõigus lõpeb sellega.",
    service:
      "Palusite, et teenuse osutamine algaks taganemistähtaja jooksul: taganemisel tasute osutatu eest; kui teenus on täielikult osutatud, õigus lõpeb.",
  },
};
export const waiverAtPayButton = (kind: WithdrawalWaiver, locale: string | null) =>
  AT_PAY[textLocale((locale ?? "en") as Locale)][kind];

interface Purchase {
  tenantId: string;
  /** The buyer's zone when they bought (migration 0543): the waiver's moment is named there. */
  zone: string;
  userId: string;
  title: string;
  amountCents: number;
  currency: string;
  onInvoice: boolean;
  waiverAt: Date | null;
  waiverKind: WithdrawalWaiver | null;
  /** Digital content bought with the two separate statements (ADR 0285): the email quotes both. */
  waiverTwoStep: boolean;
  /** The platform resells through its marketplace (ADR 0250): then it is the seller. */
  resale: boolean;
  /** The seller the statements named when the platform resells: the operator's company (else the product's name). */
  platformSeller?: string;
  /** Where the buyer opens what they bought. */
  link: string;
}

/** The waiver the buyer gave and when: both statements word for word where there were two (ADR 0285), else the single one, or the right of withdrawal. */
function waiverLines(
  w: (typeof W)[TextLocale],
  p: Pick<Purchase, "waiverAt" | "waiverKind" | "waiverTwoStep" | "zone">,
  seller: string,
  locale: Locale,
): string[] {
  if (!p.waiverAt || !p.waiverKind) return [w.noWaiver];
  if (p.waiverKind === "content" && p.waiverTwoStep)
    return [
      w.statements.intro(moment(p.waiverAt, locale, p.zone)),
      w.statements.consent(seller),
      w.statements.acknowledgement,
    ];
  return [w.waiver[p.waiverKind](moment(p.waiverAt, locale, p.zone))];
}

/** The seller the platform's statements name (ADR 0285): the operator's company, else the product's name. */
export const platformSellerName = async (sql: Sql) => {
  const o = await operatorSettings(sql);
  return o.companyName ?? o.productName;
};

/**
 * The lines of the confirmation: price, seller, the waiver (or the right of withdrawal) and links
 * to the seller's texts — the organisation's own (ADR 0250), the Academy's when it resells. A Termly
 * policy or own text links its page: on the website while the organisation is listed there and
 * the installation has one (`site`), else in the portal (ADR 0350).
 */
export function confirmationDetails(
  p: Purchase,
  o: { slug: string; name: string; legal: OrganisationLegalLinks; listed?: boolean },
  webUrl: string,
  locale: Locale,
  site: string | null = null,
): string[] {
  const w = W[textLocale(locale)];
  const doc = (d: OrganisationLegalDocument) => {
    const source = o.legal[d];
    return !source
      ? null
      : "url" in source
        ? source.url
        : organisationLegalPageUrl({ slug: o.slug, listed: o.listed ?? false }, d, { site, portal: webUrl });
  };
  const links: [string, string | null][] = p.resale
    ? [
        [w.labels.sales, `${webUrl}/legal/sales`],
        [w.labels.withdrawal, `${webUrl}/widerrufsbelehrung`],
        [w.labels.imprint, `${webUrl}/impressum`],
      ]
    : [
        [w.labels.sales, doc("sales")],
        [w.labels.withdrawal, doc("withdrawal")],
        [w.labels.imprint, doc("imprint")],
      ];
  const shown = links.filter((l): l is [string, string] => l[1] !== null);
  return [
    w.price(`${money(p.amountCents, p.currency, locale)}${p.onInvoice ? ` (${w.onInvoice})` : ""}`),
    p.resale ? w.sellerPlatform(o.name) : w.seller(o.name),
    ...waiverLines(w, p, p.resale && p.platformSeller ? p.platformSeller : o.name, locale),
    ...shown.map(([label, url]) => `${label}: ${url}`),
    // An organisation without these texts: at least its Legal page, where they would be.
    ...(!p.resale && !doc("sales") && !doc("withdrawal")
      ? [`${w.labels.legal}: ${webUrl}/o/${encodeURIComponent(o.slug)}/legal`]
      : []),
  ];
}

/**
 * Sends the purchase confirmation once per order (`confirmed_at`): the claim comes first, so a
 * redelivered payment event never mails twice; a failed send gives the claim back.
 */
async function sendOnce(
  deps: { sql: Sql; config: Config; mailer: Mailer },
  table: "orders" | "course_offer_purchases",
  id: string,
  p: Purchase,
) {
  const { sql, config, mailer } = deps;
  const claimed = await withTenant(sql, { tenantId: p.tenantId }, async (tx) => {
    const rows =
      table === "orders"
        ? await tx`update orders set confirmed_at = now() where id = ${id} and confirmed_at is null returning id`
        : await tx`update course_offer_purchases set confirmed_at = now() where id = ${id} and confirmed_at is null returning id`;
    if (!rows.length) return null;
    const [u] = await tx<
      { email: string; name: string; locale: Locale | null }[]
    >`select email, name, locale from users where id = ${p.userId} and erased_at is null`;
    return u ? { user: u, org: await profileOf(tx, p.tenantId) } : null;
  });
  if (!claimed) return;
  const { user, org } = claimed;
  const locale = user.locale ?? "en";
  try {
    const listed = await onWebsite(sql, await isListed(sql, p.tenantId));
    const site = listed ? websiteOfPortal(config.webUrl) : null;
    const mail = renderMail("purchase_confirmed", locale, user.email, {
      tenantId: p.tenantId,
      name: user.name,
      organisation: org.name,
      link: p.link,
      topic: p.title,
      details: confirmationDetails(p, { ...org, listed }, config.webUrl, locale, site).join("\n"),
    });
    await mailer.send(mail);
  } catch (err) {
    await withTenant(sql, { tenantId: p.tenantId }, (tx) =>
      table === "orders"
        ? tx`update orders set confirmed_at = null where id = ${id}`
        : tx`update course_offer_purchases set confirmed_at = null where id = ${id}`,
    );
    throw err;
  }
}

/** The confirmation of an order of a course, live session or mentoring package, once it gave access. */
export async function confirmOrder(
  deps: { sql: Sql; config: Config; mailer: Mailer },
  c: { tenantId: string; orderId: string; userId: string },
) {
  const [o] = await withTenant(
    deps.sql,
    { tenantId: c.tenantId },
    (tx) => tx<
      {
        courseId: string | null;
        liveSessionId: string | null;
        title: string;
        amountCents: number;
        currency: string;
        paymentMethod: string | null;
        paidAt: Date | null;
        waiverAt: Date | null;
        waiverKind: WithdrawalWaiver | null;
        waiverTwoStep: boolean;
        saleModel: string | null;
        zone: string;
      }[]
    >`
    select o.course_id, o.live_session_id, coalesce(c.title, s.title, mp.title) as title, o.amount_cents, o.currency, o.payment_method,
      o.paid_at, o.waiver_at, o.waiver_kind, o.waiver_two_step, o.sale_model, o.customer_time_zone as zone
    from orders o left join courses c on c.id = o.course_id left join live_sessions s on s.id = o.live_session_id
      left join mentoring_packages mp on mp.id = o.mentoring_package_id
    where o.id = ${c.orderId}
  `,
  );
  if (!o) return;
  const web = deps.config.webUrl;
  await sendOnce(deps, "orders", c.orderId, {
    tenantId: c.tenantId,
    zone: o.zone,
    userId: c.userId,
    title: o.title,
    amountCents: o.amountCents,
    currency: o.currency,
    onInvoice: o.paymentMethod === "invoice" && !o.paidAt,
    waiverAt: o.waiverAt,
    waiverKind: o.waiverKind,
    waiverTwoStep: o.waiverTwoStep,
    resale: o.saleModel === "resale",
    ...(o.saleModel === "resale" ? { platformSeller: await platformSellerName(deps.sql) } : {}),
    link: o.courseId
      ? `${web}/courses/${o.courseId}`
      : o.liveSessionId
        ? `${web}/live/${o.liveSessionId}`
        : `${web}/mentoring`,
  });
}

/** The confirmation of a course offer (ADR 0155), once it is first active; it is always sold with the organisation's own Stripe. */
export async function confirmOfferPurchase(
  deps: { sql: Sql; config: Config; mailer: Mailer },
  tenantId: string,
  purchaseId: string,
) {
  const [p] = await withTenant(
    deps.sql,
    { tenantId },
    (tx) => tx<
      {
        userId: string | null;
        title: string;
        amountCents: number;
        currency: string;
        discountCents: number;
        waiverAt: Date | null;
        waiverTwoStep: boolean;
        status: string;
        zone: string;
      }[]
    >`
    select p.user_id, o.snapshot->>'title' as title, (o.snapshot->>'amountCents')::int as amount_cents, o.snapshot->>'currency' as currency,
      p.discount_cents, p.waiver_at, p.waiver_two_step, p.status, p.customer_time_zone as zone
    from course_offer_purchases p join course_offers o on o.id = p.offer_id where p.id = ${purchaseId}
  `,
  );
  if (!p?.userId || p.status !== "active") return;
  await sendOnce(deps, "course_offer_purchases", purchaseId, {
    tenantId,
    zone: p.zone,
    userId: p.userId,
    title: p.title,
    amountCents: Math.max(0, p.amountCents - p.discountCents),
    currency: p.currency,
    onInvoice: false,
    waiverAt: p.waiverAt,
    waiverKind: p.waiverAt ? "content" : null,
    waiverTwoStep: p.waiverTwoStep,
    resale: false,
    link: `${deps.config.webUrl}/purchases`,
  });
}

/**
 * The confirmation of a course on request bought with money (ADR 0278): the Academy is the seller.
 * Once per order (`confirmed_at`), when its course starts being made: the price, the seller, the
 * waiver the buyer gave and when, and the Academy's terms of sale, withdrawal information and imprint.
 */
export async function confirmCourseOrder(deps: { sql: Sql; config: Config; mailer: Mailer }, orderId: string) {
  const { sql, config, mailer } = deps;
  const [o] = await sql<
    {
      accountId: string;
      amountCents: number;
      currency: string;
      waiverAt: Date | null;
      waiverTwoStep: boolean;
      zone: string;
    }[]
  >`
    update course_orders set confirmed_at = now() where id = ${orderId} and pay = 'money' and confirmed_at is null and account_id is not null
    returning account_id, amount_cents, currency, waiver_at, waiver_two_step, customer_time_zone as zone`;
  if (!o) return;
  const [a] = await sql<
    { email: string; name: string; locale: Locale | null }[]
  >`select email, name, locale from accounts where id = ${o.accountId}`;
  if (!a) return;
  const operator = await operatorSettings(sql);
  const locale = a.locale ?? "en",
    w = W[textLocale(locale)],
    web = config.webUrl;
  const lines = [
    w.price(money(o.amountCents, o.currency, locale)),
    w.sellerAcademy(operator.companyName ?? siteNameOf(config)),
    // The statements name the operator's company, as the boxes did (else the product's name).
    ...waiverLines(
      w,
      { waiverAt: o.waiverAt, waiverKind: o.waiverAt ? "content" : null, waiverTwoStep: o.waiverTwoStep, zone: o.zone },
      operator.companyName ?? operator.productName,
      locale,
    ),
    `${w.labels.sales}: ${web}/legal/sales`,
    `${w.labels.withdrawal}: ${web}/withdrawal`,
    `${w.labels.imprint}: ${web}/imprint`,
  ];
  try {
    await mailer.send(
      renderMail("purchase_confirmed", locale, a.email, {
        name: a.name || a.email,
        organisation: siteNameOf(config),
        link: `${web}/mentor`,
        topic: w.courseRequest,
        details: lines.join("\n"),
      }),
    );
  } catch (err) {
    await sql`update course_orders set confirmed_at = null where id = ${orderId}`;
    throw err;
  }
}
