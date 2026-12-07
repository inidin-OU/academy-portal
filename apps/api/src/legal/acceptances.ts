import { createHash } from "node:crypto";
import {
  termlyPolicyUrl,
  type ContractAcceptanceDocumentView,
  type ContractAcceptanceKind,
  type ContractAcceptanceView,
  type ContractDocumentKey,
  type ContractDocumentSource,
  type ContractDocumentTextView,
  type OrganisationLegalTexts,
} from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { operatorSettings, type OperatorRow } from "../operator/operator.js";
import { legalText } from "../modules/legal/routes.js";
import { legalOf } from "../modules/organisation/repo.js";

/**
 * Which versions of the contract texts applied when a person bought (ADR 0286). The checkouts call
 * recordAcceptance as soon as the purchase exists, before the person is sent to pay: per document
 * the platform's terms, and the seller's terms of sale and withdrawal information.
 */

interface DocumentRecord {
  doc: ContractDocumentKey;
  party: "platform" | "organisation";
  source: ContractDocumentSource;
  textId: string | null;
  html: string | null;
  contentHash: string | null;
  termlyId: string | null;
  url: string | null;
  language: string | null;
  versionAt: Date | null;
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const sameLanguage = (a: string, b: string) => a.split("-")[0]!.toLowerCase() === b.split("-")[0]!.toLowerCase();

/** A platform document as it is published now: the newest stored Termly text, or the own text in the buyer's language (filled in). */
async function platformDocument(
  sql: Sql,
  doc: ContractDocumentKey,
  operator: OperatorRow,
  webUrl: string,
  locale: string | null,
): Promise<DocumentRecord | null> {
  const base = {
    doc,
    party: "platform" as const,
    textId: null,
    html: null,
    contentHash: null,
    termlyId: null,
    url: null,
    language: null,
    versionAt: null,
  };
  const [d] = await sql<
    { source: "termly" | "own"; termlyId: string | null }[]
  >`select source, termly_id from legal_documents where key = ${doc}`;
  if (d?.source === "termly" && d.termlyId) {
    const [row] = await sql<
      { id: string; contentHash: string; locale: string; releasedAt: Date | null; fetchedAt: Date }[]
    >`
      select id::text, content_hash, locale, released_at, fetched_at from legal_document_texts where termly_id = ${d.termlyId}
      order by checked_at desc, id desc limit 1`;
    const url = termlyPolicyUrl(d.termlyId);
    if (!row) return { ...base, source: "termly_policy", termlyId: d.termlyId, url };
    return {
      ...base,
      source: "termly_text",
      textId: row.id,
      contentHash: row.contentHash,
      termlyId: d.termlyId,
      url,
      language: row.locale,
      versionAt: row.releasedAt ?? row.fetchedAt,
    };
  }
  const view = await legalText(sql, doc, operator, webUrl);
  if (!view || view.source !== "own" || !view.texts.length) return null;
  // The text the buyer was shown: their language, else the document's main language, else any.
  const text =
    (locale ? view.texts.find((t) => sameLanguage(t.language, locale)) : undefined) ??
    view.texts.find((t) => t.language === view.defaultLanguage) ??
    view.texts[0]!;
  const hash = sha256(text.html);
  return {
    ...base,
    source: "own_text",
    html: text.html,
    contentHash: hash,
    language: text.language,
    versionAt: view.template ? null : new Date(text.updatedAt),
  };
}

/** An organisation's own document (ADR 0250): its address, its Termly policy or its own text (ADR 0350), as it is now. */
function organisationDocument(legal: OrganisationLegalTexts, doc: "sales" | "withdrawal"): DocumentRecord | null {
  const s = legal[doc];
  if (!s) return null;
  const base = {
    doc,
    party: "organisation" as const,
    textId: null,
    html: null,
    contentHash: null,
    language: null,
    versionAt: null,
  };
  if ("text" in s) {
    // The text as the buyer could read it, kept as a snapshot like the operator's own texts.
    return {
      ...base,
      source: "own_text",
      termlyId: null,
      url: null,
      html: s.text.html,
      contentHash: sha256(s.text.html),
      versionAt: new Date(s.text.updatedAt),
    };
  }
  return "url" in s
    ? { ...base, source: "link", termlyId: null, url: s.url }
    : { ...base, source: "termly_policy", termlyId: s.termlyId, url: termlyPolicyUrl(s.termlyId) };
}

export interface Acceptance {
  /** The buyer's account; nothing is recorded without one (a person an LMS created). */
  accountId: string | null;
  kind: ContractAcceptanceKind;
  /** The purchase's id in its table. */
  refId: string;
  /** What was bought, as named at checkout. */
  title: string;
  /** The organisation selling, and whether the platform resells for it (then the platform's texts of sale apply). Null: the platform sells. */
  seller: { tenantId: string; resale: boolean } | null;
  /** The buyer's language: which of the operator's own texts they saw. */
  locale: string | null;
  webUrl: string;
}

/**
 * Records which texts applied to this purchase, once (a purchase reopened, e.g. an open course offer
 * checkout, keeps the first record).
 */
export async function recordAcceptance(sql: Sql, a: Acceptance): Promise<void> {
  if (!a.accountId) return;
  const operator = await operatorSettings(sql);
  const docs: DocumentRecord[] = [];
  const terms = await platformDocument(sql, "terms", operator, a.webUrl, a.locale);
  if (terms) docs.push(terms);
  let sellerName: string | null = null;
  if (a.seller && !a.seller.resale) {
    const [p] = await sql<{ legal: Record<string, unknown> | null; name: string }[]>`
      select p.legal, t.name from tenants t left join organisation_profiles p on p.tenant_id = t.id where t.id = ${a.seller.tenantId}`;
    sellerName = p?.name ?? null;
    const legal = legalOf(p?.legal ?? null);
    for (const doc of ["sales", "withdrawal"] as const) {
      const d = organisationDocument(legal, doc);
      if (d) docs.push(d);
    }
  } else {
    if (a.seller)
      sellerName =
        (await sql<{ name: string }[]>`select name from tenants where id = ${a.seller.tenantId}`)[0]?.name ?? null;
    for (const doc of ["sales", "withdrawal"] as const) {
      const d = await platformDocument(sql, doc, operator, a.webUrl, a.locale);
      if (d) docs.push(d);
    }
  }
  await sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into contract_acceptances (account_id, kind, ref_id, seller_tenant_id, seller_name, title)
      values (${a.accountId}, ${a.kind}, ${a.refId}, ${a.seller?.tenantId ?? null}, ${sellerName}, ${a.title.slice(0, 300)})
      on conflict (kind, ref_id) do nothing returning id`;
    if (!row) return;
    for (const d of docs) {
      if (d.source === "own_text")
        await tx`insert into contract_text_snapshots (hash, html) values (${d.contentHash}, ${d.html}) on conflict (hash) do nothing`;
      await tx`
        insert into contract_acceptance_documents (acceptance_id, doc, party, source, text_id, snapshot_hash, content_hash, termly_id, url, language, version_at)
        values (${row.id}, ${d.doc}, ${d.party}, ${d.source}, ${d.textId}, ${d.source === "own_text" ? d.contentHash : null}, ${d.contentHash},
          ${d.termlyId}, ${d.url}, ${d.language}, ${d.versionAt})`;
    }
  });
}

/** The account a member of an organisation buys with (orders and course offers carry the member's id). */
export async function accountOfUser(sql: Sql, userId: string): Promise<string | null> {
  const [u] = await sql<{ accountId: string | null }[]>`select account_id from users where id = ${userId}`;
  return u?.accountId ?? null;
}

interface DocumentRow {
  doc: ContractDocumentKey;
  party: "platform" | "organisation";
  source: ContractDocumentSource;
  url: string | null;
  contentHash: string | null;
  versionAt: Date | null;
}

const documentView = (d: DocumentRow): ContractAcceptanceDocumentView => ({
  doc: d.doc,
  party: d.party,
  source: d.source,
  url: d.url,
  contentHash: d.contentHash,
  versionAt: d.versionAt?.toISOString() ?? null,
});

const DOC_ORDER: Record<ContractDocumentKey, number> = { terms: 0, sales: 1, withdrawal: 2 };

/**
 * The account's contracts with the texts they were made under, newest first. Only purchases that
 * came about: a checkout left unpaid, expired or failed was never a contract (an order on invoice is
 * one from its booking).
 */
export async function acceptancesOf(sql: Sql, accountId: string): Promise<ContractAcceptanceView[]> {
  const rows = await sql<
    { id: string; kind: ContractAcceptanceKind; title: string; seller: string | null; acceptedAt: Date }[]
  >`
    select a.id, a.kind, a.title, a.seller_name as seller, a.accepted_at
    from contract_acceptances a
      left join premium_subscriptions ps on a.kind = 'premium' and ps.id = a.ref_id
      left join course_orders co on a.kind = 'course_order' and co.id = a.ref_id
      left join orders o on a.kind = 'order' and o.id = a.ref_id
      left join course_offer_purchases op on a.kind = 'course_offer_purchase' and op.id = a.ref_id
    where a.account_id = ${accountId} and case a.kind
      when 'premium' then ps.status not in ('pending', 'expired')
      when 'course_order' then co.status not in ('pending', 'expired', 'failed')
      when 'order' then o.status not in ('pending', 'expired', 'failed') or (o.status = 'pending' and o.payment_method = 'invoice')
      when 'course_offer_purchase' then op.status not in ('pending', 'expired', 'failed')
    end
    order by a.accepted_at desc limit 200`;
  if (!rows.length) return [];
  const docs = await sql<(DocumentRow & { acceptanceId: string })[]>`
    select acceptance_id, doc, party, source, url, content_hash, version_at from contract_acceptance_documents
    where acceptance_id = any(${rows.map((r) => r.id)}::uuid[])`;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    seller: r.seller,
    acceptedAt: r.acceptedAt.toISOString(),
    documents: docs
      .filter((d) => d.acceptanceId === r.id)
      .sort((x, y) => DOC_ORDER[x.doc] - DOC_ORDER[y.doc])
      .map(documentView),
  }));
}

/** One document of one of the account's acceptances, with its text as kept; null when it isn't theirs or doesn't exist. */
export async function acceptedDocument(
  sql: Sql,
  accountId: string,
  acceptanceId: string,
  doc: ContractDocumentKey,
): Promise<ContractDocumentTextView | null> {
  const [row] = await sql<
    (DocumentRow & { acceptedAt: Date; title: string; language: string | null; html: string | null })[]
  >`
    select d.doc, d.party, d.source, d.url, d.content_hash, d.version_at, d.language, a.accepted_at, a.title,
      coalesce(s.html, t.html) as html
    from contract_acceptances a
      join contract_acceptance_documents d on d.acceptance_id = a.id and d.doc = ${doc}
      left join contract_text_snapshots s on d.source = 'own_text' and s.hash = d.snapshot_hash
      left join legal_document_texts t on d.source = 'termly_text' and t.id = d.text_id
    where a.id = ${acceptanceId} and a.account_id = ${accountId}`;
  if (!row) return null;
  return {
    ...documentView(row),
    acceptedAt: row.acceptedAt.toISOString(),
    title: row.title,
    language: row.language,
    html: row.html,
  };
}
