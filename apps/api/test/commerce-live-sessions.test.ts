// Paid live sessions and the waiver of the right of withdrawal. One part of the commerce tests (see commerce.test.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  publishOrganisation,
  setMarketplace,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { signWebhook } from "../src/payments/stripe.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

// ── A fake Stripe: records Checkout Session requests ──
const sessions: { form: URLSearchParams; auth: string; idempotency: string }[] = [];
let stripeDown = false;
/** Checkout Sessions read back for their invoice and receipt. */
// oxlint-disable-next-line eslint/no-unused-vars -- the fake Stripe counts them; only commerce.test.ts reads the count.
let lookups = 0;
/** Coupons made for vouchers. */
const coupons: URLSearchParams[] = [];
/** Calls for invoices to pay by transfer: customers, invoices, their lines, finalising and sending. */
const invoiceCalls: { path: string; form: URLSearchParams }[] = [];
const fakeStripe: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const json = (status: number, v: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (stripeDown) return json(500, { error: { message: "boom" } });
    if (req.method === "GET" && req.url === "/v1/account") {
      if (String(req.headers.authorization).includes("bad"))
        return json(401, { error: { message: "Invalid API Key provided" } });
      return json(200, { id: "acct_org1", settings: { dashboard: { display_name: "Sunrise Stripe" } } });
    }
    if (req.method === "GET" && req.url?.startsWith("/v1/checkout/sessions/")) {
      lookups++;
      const id = req.url.split("/").pop()!.split("?")[0];
      return json(200, {
        id,
        amount_subtotal: 12900,
        total_details: { amount_discount: 0, amount_tax: 2059 },
        invoice: { id: "in_123", number: "INV-0001", hosted_invoice_url: "https://invoice.stripe.test/i/in_123" },
        payment_intent: { id: "pi_123", latest_charge: { receipt_url: "https://pay.stripe.test/receipts/ch_1" } },
      });
    }
    if (req.method === "POST" && /^\/v1\/(customers|invoices|invoiceitems)/.test(req.url ?? "")) {
      invoiceCalls.push({ path: req.url!, form: new URLSearchParams(body) });
      const n = invoiceCalls.length;
      if (req.url === "/v1/customers") return json(200, { id: `cus_${n}` });
      if (req.url === "/v1/invoiceitems") return json(200, { id: `ii_${n}` });
      if (req.url === "/v1/invoices") return json(200, { id: `in_inv_${n}`, status: "draft" });
      const id = req.url!.split("/")[3];
      return json(200, {
        id,
        status: "open",
        number: `INV-T-${n}`,
        hosted_invoice_url: `https://invoice.stripe.test/i/${id}`,
      });
    }
    if (req.method === "POST" && req.url === "/v1/coupons") {
      const n = coupons.push(new URLSearchParams(body));
      return json(200, { id: `co_test_${n}` });
    }
    if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
      const n = sessions.push({
        form: new URLSearchParams(body),
        auth: String(req.headers.authorization),
        idempotency: String(req.headers["idempotency-key"]),
      });
      // Checkout session ids are unique in the database, which the commerce test files share on a worker:
      // each part's fake numbers its own (this one from 1, as a test here expects).
      return json(200, { id: `cs_test_${n}`, url: `https://checkout.stripe.test/pay/cs_test_${n}` });
    }
    json(404, { error: { message: "not found" } });
  });
});

const WHSEC = "whsec_test_secret";
let ctx: TestContext;
let catalogSlug: string;

beforeAll(async () => {
  await new Promise<void>((r) => fakeStripe.listen(0, "127.0.0.1", r));
  const port = (fakeStripe.address() as AddressInfo).port;
  catalogSlug = uniqueSlug("shop");
  ctx = await createTestApp({
    publicCatalogOrg: catalogSlug,
    webUrl: "https://academy.example.com",
    stripe: {
      secretKey: "sk_test_123",
      webhookSecret: WHSEC,
      apiUrl: `http://127.0.0.1:${port}`,
      automaticTax: false,
      invoices: true,
    },
  });
  // Organisations here sell through the platform's account (the double): a marketplace only (ADR 0200).
  await setMarketplace(ctx, { enabled: true, allowOwn: false, allowMarketplace: true });
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
  fakeStripe.close();
});

const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });

async function listedCourse(owner: AuthResponse, title: string, settings: object) {
  await publishOrganisation(ctx.app, owner);
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const res = await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, {
    listedPublicly: true,
    ...settings,
  });
  expect(res.statusCode).toBe(200);
  return { course, lo };
}

function webhook(type: string, object: Record<string, unknown>, secret = WHSEC) {
  const payload = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
  return ctx.app.inject({
    method: "POST",
    url: "/v1/payments/stripe/webhook",
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, secret) },
    payload,
  });
}

describe("paid live sessions", () => {
  it("books a place through checkout, holds it while paying, and gives it back on refund", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const start = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    const session = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Erste-Hilfe-Workshop",
        scheduledStart: start,
        visibility: "public",
        capacity: 1,
        priceCents: 2500,
        currency: "eur",
      })
    ).json().session;
    // Prices are the organisation's decision.
    expect(
      (
        await call("POST", "/v1/live-sessions", instructor.token, {
          title: "Bezahlt durch Trainer",
          scheduledStart: start,
          priceCents: 900,
        })
      ).json().error,
    ).toBe("price_admin_only");
    expect(
      (await call("PATCH", `/v1/live-sessions/${session.id}`, instructor.token, { priceCents: 100 })).statusCode,
    ).toBe(403);
    expect(session).toMatchObject({ priceCents: 2500, currency: "eur" });
    const detail = (await call("GET", `/v1/public/orgs/${owner.slug}/events/${session.id}`, owner.token)).json();
    expect(detail).toMatchObject({ priceCents: 2500, currency: "eur", payments: true, seatsLeft: 1 });

    const paula = await catalogLearner(ctx, owner.slug, {
      name: "Paula Zahlerin",
      email: "paula@example.com",
      locale: "de",
    });
    const res = await call("POST", `/v1/live-sessions/${session.id}/checkout`, paula.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ checkoutUrl: expect.stringContaining("checkout.stripe.test") });
    const sent = sessions.at(-1)!;
    expect(Object.fromEntries(sent.form)).toMatchObject({
      "line_items[0][price_data][unit_amount]": "2500",
      "line_items[0][price_data][product_data][name]": "Erste-Hilfe-Workshop",
      customer_email: "paula@example.com",
    });
    expect(sent.form.get("success_url")).toContain(`/o/${owner.slug}/events/${session.id}?checkout=success&order=`);
    const token = paula.token;
    expect((await call("GET", `/v1/live-sessions/${session.id}/registration`, token)).json()).toEqual({
      registered: false,
    });
    // No free way in, and the only place is held for the open checkout.
    expect((await call("POST", `/v1/live-sessions/${session.id}/register`, token, {})).json().error).toBe(
      "payment_required",
    );
    const late = await catalogLearner(ctx, owner.slug, { name: "Zu spät", email: "spaet@example.com" });
    const second = await call("POST", `/v1/live-sessions/${session.id}/checkout`, late.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(second.json().error).toBe("full");

    const sessionId = `cs_test_${sessions.length}`;
    expect(
      (
        await webhook("checkout.session.completed", {
          id: sessionId,
          payment_status: "paid",
          payment_intent: "pi_live_1",
        })
      ).json().outcome,
    ).toBe("paid");
    expect((await call("GET", `/v1/live-sessions/${session.id}/registration`, token)).json()).toEqual({
      registered: true,
    });
    expect((await call("POST", `/v1/live-sessions/${session.id}/join`, token)).statusCode).toBe(200);
    const orders = (await call("GET", "/v1/admin/orders", owner.token)).json().orders;
    expect(orders[0]).toMatchObject({
      liveSessionId: session.id,
      courseId: null,
      courseTitle: "Erste-Hilfe-Workshop",
      amountCents: 2500,
      status: "paid",
    });

    expect(
      (await webhook("charge.refunded", { id: "ch_live", payment_intent: "pi_live_1", refunded: true })).json().outcome,
    ).toBe("refunded");
    expect((await call("GET", `/v1/live-sessions/${session.id}/registration`, token)).json()).toEqual({
      registered: false,
    });
  });

  it("lets signed-in people book, and keeps free sessions free", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const start = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    const paid = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Bezahlt",
        scheduledStart: start,
        visibility: "public",
        priceCents: 900,
      })
    ).json().session;
    const free = (
      await call("POST", "/v1/live-sessions", instructor.token, {
        title: "Frei",
        scheduledStart: start,
        visibility: "public",
      })
    ).json().session;
    const booked = await call("POST", `/v1/live-sessions/${paid.id}/checkout`, learner.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(booked.json().checkoutUrl).toContain("checkout.stripe.test");
    expect(
      (
        await call("POST", `/v1/live-sessions/${free.id}/checkout`, learner.token, {
          waiver: true,
          waiverAcknowledged: true,
        })
      ).json().error,
    ).toBe("free_session");
  });
});

describe("the waiver of the right of withdrawal (ADR 0254)", () => {
  const mailer = () => ctx.services.mailer as MemoryMailer;
  const orderOf = async (sessionId: string) =>
    (
      await ctx.services.sql<
        { id: string; waiverAt: Date | null; waiverKind: string | null; confirmedAt: Date | null }[]
      >`
      select id, waiver_at, waiver_kind, confirmed_at from orders where checkout_session_id = ${sessionId}`
    )[0]!;

  it("asks for it before a paid course, keeps it on the order and confirms it by email once", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Waived course", {
      priceCents: 4900,
      currency: "eur",
      access: "restricted",
    });
    await call("PATCH", "/v1/admin/organisation", owner.token, {
      legal: { sales: "https://example.com/terms-of-sale", withdrawal: "https://example.com/withdrawal" },
    });
    // Sold as its agent, the organisation stays the seller (ADR 0250).
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, sale_model) values (${owner.user.tenantId}, 'agency')
      on conflict (tenant_id) do update set sale_model = 'agency'`;
    const email = `waiver-${owner.slug}@example.com`;
    const learner = await catalogLearner(ctx, owner.slug, { name: "Wanda Waiver", email, locale: "de" });
    const checkout = (payload: object) => call("POST", `/v1/courses/${course.id}/checkout`, learner.token, payload);

    // Without the box: refused before any order is made.
    const refused = await checkout({});
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toBe("waiver_required");
    // Only one of the two boxes (ADR 0285): refused as well.
    expect((await checkout({ waiver: true })).json().error).toBe("waiver_required");
    expect(await ctx.services.sql`select 1 from orders where course_id = ${course.id}`).toHaveLength(0);

    const res = await checkout({ waiver: true, waiverAcknowledged: true });
    expect(res.statusCode).toBe(200);
    const sessionId = (res.json() as { checkoutUrl: string }).checkoutUrl.split("/").pop()!;
    // Repeated at Stripe's pay button, in the buyer's language.
    expect(sessions.at(-1)!.form.get("custom_text[submit][message]")).toContain("Widerrufsrecht");
    const before = await orderOf(sessionId);
    expect(before).toMatchObject({ waiverKind: "content", confirmedAt: null });
    expect(before.waiverAt).toBeInstanceOf(Date);

    await webhook("checkout.session.completed", { id: sessionId, payment_status: "paid", payment_intent: "pi_waiver" });
    await webhook("checkout.session.completed", { id: sessionId, payment_status: "paid", payment_intent: "pi_waiver" });
    await vi.waitFor(() => expect(mailer().last(email)?.subject).toBe("Ihr Kauf: Waived course"));
    const mail = mailer().last(email)!;
    expect(mail.text).toContain(`Verkäufer: Org ${owner.slug}`);
    // Both statements word for word, with the seller's name (ADR 0285).
    expect(mail.text).toContain("diese beiden Erklärungen abgegeben:");
    expect(mail.text).toContain(
      `„Ich stimme ausdrücklich zu, dass Org ${owner.slug} vor Ablauf der 14-tägigen Widerrufsfrist mit der Bereitstellung der gekauften digitalen Kursinhalte beginnt.“`,
    );
    expect(mail.text).toContain(
      "„Mir ist bekannt, dass ich mein Widerrufsrecht verliere, sobald mit der Bereitstellung der digitalen Inhalte begonnen wird.“",
    );
    expect(mail.text).toContain("Verkaufsbedingungen: https://example.com/terms-of-sale");
    expect(mail.text).toContain("Widerrufsbelehrung: https://example.com/withdrawal");
    // Once: a redelivered payment mails nothing more.
    expect(mailer().sent.filter((m) => m.to === email && m.subject.startsWith("Ihr Kauf"))).toHaveLength(1);
    expect((await orderOf(sessionId)).confirmedAt).toBeInstanceOf(Date);

    const orders = (await call("GET", "/v1/admin/orders", owner.token)).json().orders;
    expect(orders[0]).toMatchObject({
      courseTitle: "Waived course",
      waiverKind: "content",
      waiverAt: expect.any(String),
    });
  });

  it("names the seller and the organisation's texts on a live session's page, as on a course's (ADR 0250)", async () => {
    const owner = await signup(ctx.app);
    await call("PATCH", "/v1/admin/organisation", owner.token, {
      legal: { sales: "https://example.com/terms-of-sale", withdrawal: "https://example.com/withdrawal" },
    });
    const { course } = await listedCourse(owner, "Sold course", { priceCents: 2900, currency: "eur" });
    const session = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Sold session",
        scheduledStart: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        visibility: "public",
        priceCents: 900,
      })
    ).json().session;
    const pages = async () => ({
      course: (await call("GET", `/v1/public/orgs/${owner.slug}/courses/${course.id}`, owner.token)).json(),
      event: (await call("GET", `/v1/public/orgs/${owner.slug}/events/${session.id}`, owner.token)).json(),
    });

    // Without a sale model of its own, the marketplace resells: the Academy is the seller of both.
    let shown = await pages();
    expect(shown.event.seller).toBe("platform");
    expect(shown.event.seller).toBe(shown.course.seller);
    // The organisation's own texts, the same links as the course's page.
    expect(Object.keys(shown.event.legal)).toEqual(expect.arrayContaining(["sales", "withdrawal"]));
    expect(shown.event.legal).toEqual(shown.course.legal);

    // Sold as its agent, the organisation is the seller of both.
    await ctx.services
      .sql`insert into organisation_payments (tenant_id, sale_model) values (${owner.user.tenantId}, 'agency')
      on conflict (tenant_id) do update set sale_model = 'agency'`;
    shown = await pages();
    expect(shown.event.seller).toBe("organisation");
    expect(shown.event.seller).toBe(shown.course.seller);
  });

  it("names the Academy as seller and its texts when the marketplace resells", async () => {
    // Without a sale model of its own, the marketplace here resells.
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Resold course", {
      priceCents: 2900,
      currency: "eur",
      access: "restricted",
    });
    const buyer = await addUser(ctx.app, owner, "student");
    const res = await call("POST", `/v1/courses/${course.id}/checkout`, buyer.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    const sessionId = (res.json().checkoutUrl as string).split("/").pop()!;
    await webhook("checkout.session.completed", { id: sessionId, payment_status: "paid", payment_intent: "pi_resale" });
    await vi.waitFor(() => expect(mailer().last(buyer.user.email)?.subject).toBe("Your purchase: Resold course"));
    const text = mailer().last(buyer.user.email)!.text;
    expect(text).toContain(`Seller: the Academy, on behalf of Org ${owner.slug}`);
    // The platform sells: the statements name the operator's company (else the product's name), not the organisation (ADR 0285).
    expect(text).toMatch(/“I expressly consent to (?!Org ).+ beginning to supply the purchased digital course content/);
    expect(text).toContain("Terms of sale: https://academy.example.com/legal/sales");
    expect(text).toContain("Withdrawal information: https://academy.example.com/widerrufsbelehrung");
  });

  it("asks a live session within the 14 days to start early, and nothing of one after them", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const soon = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Bald",
        scheduledStart: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        visibility: "public",
        priceCents: 900,
      })
    ).json().session;
    const later = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Später",
        scheduledStart: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        visibility: "public",
        priceCents: 900,
      })
    ).json().session;
    expect((await call("POST", `/v1/live-sessions/${soon.id}/checkout`, learner.token, {})).json().error).toBe(
      "waiver_required",
    );
    const booked = await call("POST", `/v1/live-sessions/${soon.id}/checkout`, learner.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect((await orderOf((booked.json().checkoutUrl as string).split("/").pop()!)).waiverKind).toBe("service");
    const free = await call("POST", `/v1/live-sessions/${later.id}/checkout`, learner.token, {});
    expect(free.statusCode, free.body).toBe(200);
    expect(await orderOf((free.json().checkoutUrl as string).split("/").pop()!)).toMatchObject({
      waiverAt: null,
      waiverKind: null,
    });
    expect(sessions.at(-1)!.form.get("custom_text[submit][message]")).toBeNull();
  });
});
