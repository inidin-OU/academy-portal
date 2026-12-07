import { createPublicCommerceTestApp } from "./public-fixtures.js";
import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, ContractAcceptancesView, ContractDocumentTextView, OrderView } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { clearLimit } from "../src/auth/ratelimit.js";
import {
  bearer,
  catalogLearner,
  draftCourse,
  platformAccountSession,
  LEGAL_TEXTS,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
  companionHomeOf,
} from "./helpers.js";

/**
 * Which versions of the contract texts a purchase was made under, the voucher preview and the
 * sales list's two statements (ADR 0286).
 */

/** One Stripe double for the platform's account and the organisations' own: accounts, coupons and Checkout Sessions. */
const sessions = new Map<string, { id: string; url: string; metadata: Record<string, string> }>();
const fakeStripe: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const path = req.url!.split("?")[0]!;
    const send = (status: number, value: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (path === "/v1/account")
      return send(200, { id: "acct_acceptances", settings: { dashboard: { display_name: "Acceptances" } } });
    if (req.method === "POST" && path === "/v1/coupons") return send(200, { id: `co_${randomUUID()}` });
    if (req.method === "POST" && path === "/v1/checkout/sessions") {
      const f = new URLSearchParams(body);
      const id = `cs_${randomUUID()}`;
      const metadata: Record<string, string> = {};
      for (const [k, v] of f) if (k.startsWith("metadata[")) metadata[k.slice(9, -1)] = v;
      const s = {
        id,
        url: `https://checkout.stripe.test/${id}`,
        metadata,
        status: "open",
        payment_status: "unpaid",
        mode: f.get("mode"),
      };
      sessions.set(id, s);
      return send(200, s);
    }
    if (path.startsWith("/v1/checkout/sessions/")) {
      const s = sessions.get(path.split("/")[4]!);
      return s ? send(200, s) : send(404, { error: { message: "missing" } });
    }
    send(404, { error: { message: "unhandled" } });
  });
});

let ctx: TestContext;
const TERMLY = randomUUID();
const TERMS_HTML = "<h1>Terms of use</h1><p>Version one.</p>";
const SALES_HTML = "<h1>Terms of sale</h1><p>Sold by {company}.</p>";
let termsTextId: string;
let premiumTermsBefore: string | null = null;

const call = (who: AuthResponse | null, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(who ? { headers: bearer(who.token) } : {}), ...(payload ? { payload } : {}) });
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

beforeAll(async () => {
  await new Promise<void>((r) => fakeStripe.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${(fakeStripe.address() as AddressInfo).port}`;
  ctx = await createPublicCommerceTestApp({
    webUrl: "https://academy.example.test",
    stripeApiUrl: api,
    stripe: {
      secretKey: "sk_test_acceptances",
      webhookSecret: "whsec_test_acceptances",
      apiUrl: api,
      automaticTax: false,
      invoices: false,
    },
  });
  const sql = ctx.services.sql;
  // The platform's texts: its terms from Termly (stored), its terms of sale its own; the withdrawal information the portal's template.
  await sql`delete from legal_documents where key in ('terms', 'sales', 'withdrawal')`;
  await sql`delete from platform_legal_texts where key in ('terms', 'sales', 'withdrawal')`;
  await sql`insert into legal_documents (key, source, termly_id) values ('terms', 'termly', ${TERMLY})`;
  const [t] = await sql<{ id: string }[]>`
    insert into legal_document_texts (termly_id, locale, name, html, content_hash, released_at)
    values (${TERMLY}, 'en', 'Terms of use', ${TERMS_HTML}, ${sha(TERMS_HTML)}, '2026-10-01T00:00:00Z') returning id::text`;
  termsTextId = t!.id;
  await sql`insert into legal_documents (key, source, default_language) values ('sales', 'own', 'en')`;
  await sql`insert into platform_legal_texts (key, language, title, markdown, html, updated_at) values ('sales', 'en', 'Terms of sale', 'x', ${SALES_HTML}, '2026-10-15T00:00:00Z')`;
  premiumTermsBefore =
    (await sql<{ termsUrl: string | null }[]>`select terms_url from premium_settings`)[0]?.termsUrl ?? null;
  await sql`update premium_settings set terms_url = 'https://academy.example.test/legal/sales'`;
}, 120000);

afterAll(async () => {
  const sql = ctx?.services.sql;
  if (sql) {
    await sql`delete from legal_documents where key in ('terms', 'sales')`;
    await sql`delete from platform_legal_texts where key = 'sales'`;
    await sql`update premium_settings set terms_url = ${premiumTermsBefore}`;
  }
  await ctx?.close();
  fakeStripe.close();
});

/** The acceptance recorded for a purchase, with its documents. */
async function recorded(kind: string, refId: string) {
  const sql = ctx.services.sql;
  const [a] = await sql<{ id: string; accountId: string | null; sellerTenantId: string | null; title: string }[]>`
    select id, account_id, seller_tenant_id, title from contract_acceptances where kind = ${kind} and ref_id = ${refId}`;
  if (!a) return null;
  const docs = await sql<
    {
      doc: string;
      party: string;
      source: string;
      textId: string | null;
      snapshotHash: string | null;
      contentHash: string | null;
      url: string | null;
      termlyId: string | null;
    }[]
  >`
    select doc, party, source, text_id::text, snapshot_hash, content_hash, url, termly_id::text from contract_acceptance_documents where acceptance_id = ${a.id} order by doc`;
  return { ...a, docs: Object.fromEntries(docs.map((d) => [d.doc, d])) };
}

/** An organisation selling on its own Stripe, with a paid public course and its own texts of sale. */
async function shop() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const configured = await call(owner, "PUT", "/v1/admin/payments", {
    secretKey: "sk_test_acceptancesabcdefghijkl",
    webhookSecret: "whsec_acceptances",
    automaticTax: false,
    invoices: true,
    smallBusiness: false,
  });
  expect(configured.statusCode, configured.body).toBe(200);
  const { course } = await draftCourse(ctx.app, owner.token, "Paid course");
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  expect(
    (
      await call(owner, "PATCH", `/v1/courses/${course.id}/settings`, {
        listedPublicly: true,
        priceCents: 4900,
        currency: "eur",
        access: "restricted",
      })
    ).statusCode,
  ).toBe(200);
  const termlyId = randomUUID();
  await ctx.services
    .sql`update organisation_profiles set legal = ${ctx.services.sql.json({ imprint: { url: LEGAL_TEXTS.imprint }, privacy: { url: LEGAL_TEXTS.privacy }, sales: { url: "https://shop.example.test/terms" }, withdrawal: { termlyId } })} where tenant_id = ${owner.user.tenantId}`;
  return { owner, course, termlyId };
}

describe("the versions of the contract texts a purchase was made under (ADR 0286)", () => {
  it("records Pro with the stored Termly text, a snapshot of the own text and the template, and shows them only to the account", async () => {
    const buyer = await platformAccountSession(ctx);
    const started = await call(buyer, "POST", "/v1/premium/checkout", { interval: "month", acceptTerms: true });
    expect(started.statusCode, started.body).toBe(200);
    const sql = ctx.services.sql;
    const [sub] = await sql<
      { id: string; accountId: string }[]
    >`select id, account_id from premium_subscriptions where checkout_url = ${started.json().url as string}`;
    const a = (await recorded("premium", sub!.id))!;
    expect(a).toMatchObject({ accountId: sub!.accountId, sellerTenantId: null, title: "Academy Pro" });
    expect(a.docs.terms).toMatchObject({
      party: "platform",
      source: "termly_text",
      textId: termsTextId,
      contentHash: sha(TERMS_HTML),
      termlyId: TERMLY,
    });
    // The own text as shown: the operator's details filled in, kept with its hash.
    const shown = SALES_HTML.replace("{company}", "Test Operator Ltd");
    expect(a.docs.sales).toMatchObject({
      party: "platform",
      source: "own_text",
      snapshotHash: sha(shown),
      contentHash: sha(shown),
    });
    expect(a.docs.withdrawal).toMatchObject({ party: "platform", source: "own_text" });

    // A checkout not paid is no contract yet.
    expect(
      ((await call(buyer, "GET", "/v1/me/contract-acceptances")).json() as ContractAcceptancesView).acceptances,
    ).toEqual([]);
    await sql`update premium_subscriptions set status = 'active' where id = ${sub!.id}`;
    const list = await call(buyer, "GET", "/v1/me/contract-acceptances");
    expect(list.statusCode).toBe(200);
    expect(list.headers["cache-control"]).toBe("no-store");
    const [shownAcceptance] = (list.json() as ContractAcceptancesView).acceptances;
    expect(shownAcceptance).toMatchObject({ kind: "premium", title: "Academy Pro", seller: null });
    expect(shownAcceptance!.documents.map((d) => d.doc)).toEqual(["terms", "sales", "withdrawal"]);
    expect(shownAcceptance!.documents[0]).toMatchObject({
      source: "termly_text",
      versionAt: "2026-10-01T00:00:00.000Z",
      url: expect.stringContaining(TERMLY),
    });
    expect(shownAcceptance!.documents[1]).toMatchObject({
      source: "own_text",
      versionAt: "2026-10-15T00:00:00.000Z",
      url: null,
    });

    // The text changes later: the purchase keeps the version it was made under.
    await sql`update platform_legal_texts set html = '<p>Changed.</p>', updated_at = now() where key = 'sales' and language = 'en'`;
    const doc = await call(buyer, "GET", `/v1/me/contract-acceptances/${shownAcceptance!.id}/documents/sales`);
    expect(doc.statusCode, doc.body).toBe(200);
    expect((doc.json() as ContractDocumentTextView).html).toBe(shown);
    const terms = (
      await call(buyer, "GET", `/v1/me/contract-acceptances/${shownAcceptance!.id}/documents/terms`)
    ).json() as ContractDocumentTextView;
    expect(terms).toMatchObject({ html: TERMS_HTML, language: "en", source: "termly_text" });
    await sql`update platform_legal_texts set html = ${SALES_HTML} where key = 'sales' and language = 'en'`;

    // Another account doesn't find it; without a session nobody does; an unknown document is not found.
    const other = await platformAccountSession(ctx);
    expect(
      (await call(other, "GET", `/v1/me/contract-acceptances/${shownAcceptance!.id}/documents/sales`)).statusCode,
    ).toBe(404);
    expect(
      ((await call(other, "GET", "/v1/me/contract-acceptances")).json() as ContractAcceptancesView).acceptances,
    ).toEqual([]);
    expect((await call(null, "GET", "/v1/me/contract-acceptances")).statusCode).toBe(401);
    expect(
      (await call(null, "GET", `/v1/me/contract-acceptances/${shownAcceptance!.id}/documents/sales`)).statusCode,
    ).toBe(401);
    expect(
      (await call(buyer, "GET", `/v1/me/contract-acceptances/${shownAcceptance!.id}/documents/privacy`)).statusCode,
    ).toBe(404);
  });

  it("records a course on request with the platform's texts", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug, { email: `${uniqueSlug("request")}@acceptances.test` });
    // A free learner's wish is in their companion's home, the platform's (ADR 0352).
    const home = await companionHomeOf(ctx, learner);
    const [wish] = await withTenant(
      ctx.services.sql,
      home,
      (tx) => tx<{ id: string }[]>`
      insert into companion_wishes (tenant_id, user_id, status, brief) values (${home.tenantId}, ${home.userId}, 'confirmed', '{}') returning id`,
    );
    const placed = await call(learner, "POST", "/v1/companion/orders", {
      wishId: wish!.id,
      size: "short",
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(placed.statusCode, placed.body).toBe(201);
    const a = (await recorded("course_order", placed.json().orderId as string))!;
    expect(a).toMatchObject({ sellerTenantId: null, title: "Course on request" });
    expect(a.accountId).toBeTruthy();
    expect(Object.keys(a.docs).sort()).toEqual(["sales", "terms", "withdrawal"]);
    expect(a.docs.sales).toMatchObject({ party: "platform", source: "own_text" });
  });

  it("records an organisation's sale with the platform's terms and the organisation's link and Termly policy, and the sales list shows both statements", async () => {
    const { owner, course, termlyId } = await shop();
    const buyer = await catalogLearner(ctx, owner.slug);
    const started = await call(buyer, "POST", `/v1/courses/${course.id}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(started.statusCode, started.body).toBe(200);
    const [order] = await ctx.services.sql<
      { id: string }[]
    >`select id from orders where course_id = ${course.id} and user_id = ${buyer.user.id}`;
    const a = (await recorded("order", order!.id))!;
    expect(a).toMatchObject({ sellerTenantId: owner.user.tenantId, title: "Paid course" });
    expect(a.docs.terms).toMatchObject({ party: "platform", source: "termly_text", textId: termsTextId });
    expect(a.docs.sales).toMatchObject({
      party: "organisation",
      source: "link",
      url: "https://shop.example.test/terms",
    });
    expect(a.docs.withdrawal).toMatchObject({
      party: "organisation",
      source: "termly_policy",
      termlyId,
      url: expect.stringContaining(termlyId),
    });

    await ctx.services.sql`update orders set status = 'paid', paid_at = now() where id = ${order!.id}`;
    const [mine] = ((await call(buyer, "GET", "/v1/me/contract-acceptances")).json() as ContractAcceptancesView)
      .acceptances;
    expect(mine).toMatchObject({ kind: "order", seller: expect.any(String), title: "Paid course" });
    // A link is shown as a link: no text of the Academy's own behind it.
    const link = (
      await call(buyer, "GET", `/v1/me/contract-acceptances/${mine!.id}/documents/sales`)
    ).json() as ContractDocumentTextView;
    expect(link).toMatchObject({ source: "link", url: "https://shop.example.test/terms", html: null });

    const orders = (await call(owner, "GET", "/v1/admin/orders")).json().orders as OrderView[];
    expect(orders.find((o) => o.id === order!.id)).toMatchObject({
      waiverKind: "content",
      waiverTwoStep: true,
      waiverAt: expect.any(String),
    });
    // In the person's own export, never in the organisation's view of them.
    const own = (await call(buyer, "GET", "/v1/me/export")).json() as { contractAcceptances?: unknown[] };
    expect(own.contractAcceptances).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: mine!.id, kind: "order" })]),
    );
    const byAdmin = (await call(owner, "GET", `/v1/admin/users/${buyer.user.id}/export`)).json() as {
      contractAcceptances?: unknown[];
    };
    expect(byAdmin.contractAcceptances).toBeUndefined();
  });

  it("records a course offer once, also when its open checkout is reopened", async () => {
    const { owner, course } = await shop();
    const made = await call(owner, "POST", "/v1/admin/course-offers", {
      title: "Bundle",
      summary: "One course",
      courseIds: [course.id],
      amountCents: 1900,
      currency: "eur",
      interval: "once",
    });
    expect(made.statusCode, made.body).toBe(201);
    const offerId = made.json().offer.id as string;
    expect(
      (await call(owner, "PUT", `/v1/admin/course-offers/${offerId}/status`, { status: "published" })).statusCode,
    ).toBe(200);
    const buyer = await catalogLearner(ctx, owner.slug);
    const first = await call(buyer, "POST", `/v1/course-offers/${offerId}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(first.statusCode, first.body).toBe(200);
    const again = await call(buyer, "POST", `/v1/course-offers/${offerId}/checkout`, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(again.json().purchaseId).toBe(first.json().purchaseId);
    const a = (await recorded("course_offer_purchase", first.json().purchaseId as string))!;
    expect(a).toMatchObject({ sellerTenantId: owner.user.tenantId, title: "Bundle" });
    expect(a.docs.sales).toMatchObject({ party: "organisation", source: "link" });
    const [count] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from contract_acceptances where kind = 'course_offer_purchase' and ref_id = ${first.json().purchaseId as string}`;
    expect(count?.n).toBe(1);
  });
});

describe("the voucher preview (ADR 0286)", () => {
  it("shows what an organisation's voucher takes off, with the checkout's errors, signed in and rate-limited", async () => {
    const { owner, course } = await shop();
    const code = `PRE${randomUUID().slice(0, 6).toUpperCase()}`;
    expect(
      (await call(owner, "POST", "/v1/admin/vouchers", { percentOff: 20, appliesTo: "all", note: "", code }))
        .statusCode,
    ).toBe(201);
    const buyer = await catalogLearner(ctx, owner.slug);
    const preview = (payload: object, who: AuthResponse | null = buyer) =>
      call(who, "POST", "/v1/vouchers/preview", payload);
    const ok = await preview({ code: code.toLowerCase(), item: { kind: "course", id: course.id } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ priceCents: 4900, discountCents: 980, totalCents: 3920, currency: "eur" });
    const bad = await preview({ code: "NOSUCHCODE", item: { kind: "course", id: course.id } });
    expect(bad.statusCode).toBe(409);
    expect(bad.json().error).toBe("voucher_invalid");
    // Another organisation's code is as unknown as a made-up one.
    const elsewhere = await shop();
    const theirs = await catalogLearner(ctx, elsewhere.owner.slug);
    expect((await preview({ code, item: { kind: "course", id: elsewhere.course.id } }, theirs)).json().error).toBe(
      "voucher_invalid",
    );
    expect((await preview({ code, item: { kind: "course", id: randomUUID() } })).statusCode).toBe(404);
    expect((await preview({ code, item: { kind: "course", id: course.id } }, null)).statusCode).toBe(401);
    // 20 tries an hour per account, valid or not.
    const tries = await catalogLearner(ctx, owner.slug);
    const accountId = (
      await ctx.services.sql<{ accountId: string }[]>`select account_id from users where id = ${tries.user.id}`
    )[0]!.accountId;
    await clearLimit(ctx.services.redis, `voucher-preview:${accountId}`);
    for (let i = 0; i < 20; i++)
      expect((await preview({ code: "NOSUCHCODE", item: { kind: "course", id: course.id } }, tries)).statusCode).toBe(
        409,
      );
    const limited = await preview({ code, item: { kind: "course", id: course.id } }, tries);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error).toBe("too_many_attempts");
  });

  it("shows what a platform voucher takes off Pro", async () => {
    const code = `PRO${randomUUID().slice(0, 6).toUpperCase()}`;
    await ctx.services
      .sql`insert into platform_vouchers (code, percent_off, applies_to) values (${code}, 50, 'premium')`;
    const buyer = await platformAccountSession(ctx);
    const [s] = await ctx.services.sql<{ monthCents: number }[]>`select month_cents from premium_settings`;
    const ok = await call(buyer, "POST", "/v1/vouchers/preview", {
      code,
      item: { kind: "premium", interval: "month" },
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({
      priceCents: s!.monthCents,
      discountCents: Math.floor(s!.monthCents / 2),
      totalCents: s!.monthCents - Math.floor(s!.monthCents / 2),
      currency: "eur",
    });
    // A voucher for something else says so, as at the checkout.
    const wrong = await call(buyer, "POST", "/v1/vouchers/preview", {
      code,
      item: { kind: "course_request", size: "short" },
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().error).toBe("no_organisation");
  });
});
