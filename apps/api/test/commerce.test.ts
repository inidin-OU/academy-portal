// The Stripe helpers and the public catalogue: listing, joining a free course and buying a paid one. One part of
// the commerce tests; checkout, own Stripe accounts and live sessions are in the commerce-*.test.ts files.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  AuthResponse,
  LearnerDetail,
  LearnerStats,
  LearnerSummary,
  MyPurchase,
  PublicCatalog,
} from "@academy/contracts";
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
import { formEncode, signWebhook, verifyWebhook } from "../src/payments/stripe.js";

// ── A fake Stripe: records Checkout Session requests ──
const sessions: { form: URLSearchParams; auth: string; idempotency: string }[] = [];
let stripeDown = false;
/** Checkout Sessions read back for their invoice and receipt. */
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
      // each part's fake numbers its own.
      return json(200, { id: `cs_test_${100 + n}`, url: `https://checkout.stripe.test/pay/cs_test_${100 + n}` });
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

describe("stripe helpers", () => {
  it("encodes nested parameters the way Stripe expects", () => {
    const f = formEncode({
      a: 1,
      line_items: [{ price_data: { currency: "eur" }, quantity: 1 }],
      metadata: { order_id: "x" },
      skip: undefined,
    });
    expect([...f.entries()]).toEqual([
      ["a", "1"],
      ["line_items[0][price_data][currency]", "eur"],
      ["line_items[0][quantity]", "1"],
      ["metadata[order_id]", "x"],
    ]);
  });

  it("verifies signatures and rejects tampering and replays", () => {
    const body = '{"id":"evt_1","type":"x","data":{"object":{}}}';
    expect(verifyWebhook(Buffer.from(body), signWebhook(body, WHSEC), WHSEC).id).toBe("evt_1");
    expect(() => verifyWebhook(Buffer.from(body.replace("x", "y")), signWebhook(body, WHSEC), WHSEC)).toThrow(
      /does not match/,
    );
    expect(() => verifyWebhook(Buffer.from(body), signWebhook(body, "whsec_other"), WHSEC)).toThrow(/does not match/);
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(() => verifyWebhook(Buffer.from(body), signWebhook(body, WHSEC, old), WHSEC)).toThrow(/tolerance/);
    expect(() => verifyWebhook(Buffer.from(body), undefined, WHSEC)).toThrow(/missing/);
  });
});

describe("public catalog", () => {
  it("lists only published, publicly listed courses, and shows an outline", async () => {
    const owner = await signup(ctx.app, catalogSlug);
    const { course: free } = await listedCourse(owner, "Intro to first aid", {});
    const { course: paid } = await listedCourse(owner, "Advanced first aid", {
      priceCents: 4900,
      currency: "eur",
      access: "restricted",
    });
    const { course: internal } = await draftCourse(ctx.app, owner.token, "Internal only");
    await call("POST", `/v1/courses/${internal.id}/publish`, owner.token);

    const home = (await call("GET", "/v1/public/home", owner.token)).json() as PublicCatalog;
    expect(home.organisation).toMatchObject({
      slug: catalogSlug,
      name: `Org ${catalogSlug}`,
      logoUrl: null,
      tagline: "",
    });
    expect(home.payments).toBe(true);
    expect(home.courses.map((c) => c.id).sort()).toEqual([free.id, paid.id].sort());
    expect(home.courses.find((c) => c.id === paid.id)).toMatchObject({
      priceCents: 4900,
      currency: "eur",
      lessons: 1,
      minutes: 5,
    });
    expect((await call("GET", `/v1/public/orgs/${catalogSlug}`, owner.token)).json().courses).toHaveLength(2);

    const detail = (await call("GET", `/v1/public/orgs/${catalogSlug}/courses/${paid.id}`, owner.token)).json();
    expect(detail.outline).toEqual([
      { title: "Services", lessons: [{ title: "ClusterIP vs NodePort", type: "video", minutes: 5 }] },
    ]);
    expect((await call("GET", `/v1/public/orgs/${catalogSlug}/courses/${internal.id}`, owner.token)).statusCode).toBe(
      404,
    );
    expect((await call("GET", "/v1/public/orgs/no-such-org", owner.token)).statusCode).toBe(404);
  });

  it("joins a free course from the catalog and opens it right away", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Free course", { access: "restricted" });
    // Internal training for members of the organisation.
    const { course: internal } = await draftCourse(ctx.app, owner.token, "Staff handbook");
    await call("POST", `/v1/courses/${internal.id}/publish`, owner.token);
    // Signed in with a platform account, the learner joins the organisation and then the course (ADR 0282).
    const learner = await catalogLearner(ctx, owner.slug, { name: "Eva Neu", email: "Eva@Example.com", locale: "de" });
    expect(learner.user).toMatchObject({ email: "eva@example.com", roles: ["student"], locale: "de" });
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, learner.token)).statusCode).toBe(200);
    expect((await call("GET", "/v1/courses", learner.token)).json().courses.map((c: { id: string }) => c.id)).toEqual([
      course.id,
    ]);

    // Customers don't see organisation-wide internal courses, nor sessions outside their courses.
    expect((await call("GET", `/v1/courses/${internal.id}`, learner.token)).statusCode).toBe(404);
    const start = new Date(Date.now() + 3600_000).toISOString();
    const staffOnly = (
      await call("POST", "/v1/live-sessions", owner.token, { title: "Team meeting", scheduledStart: start })
    ).json().session;
    const forCourse = (
      await call("POST", "/v1/live-sessions", owner.token, {
        title: "Course Q&A",
        scheduledStart: start,
        courseId: course.id,
      })
    ).json().session;
    const sessionsSeen = (await call("GET", "/v1/live-sessions", learner.token))
      .json()
      .sessions.map((x: { id: string }) => x.id);
    expect(sessionsSeen).toEqual([forCourse.id]);
    expect((await call("GET", `/v1/live-sessions/${staffOnly.id}`, learner.token)).statusCode).toBe(404);
    const people = (await call("GET", "/v1/users", owner.token)).json().users as { email: string; external: boolean }[];
    expect(people.find((p) => p.email === "eva@example.com")?.external).toBe(true);

    // No public form makes the account and enrols in one step any more.
    expect(
      (
        await call("POST", `/v1/public/orgs/${owner.slug}/courses/${course.id}/register`, undefined, {
          name: "Eva",
          email: "eva@example.com",
          password: "Another-long-pass 7!",
        })
      ).statusCode,
    ).toBe(404);

    // An existing member joins a free course with one click.
    const member = await addUser(ctx.app, owner, "student");
    expect((await call("GET", "/v1/courses", member.token)).json().courses.map((c: { id: string }) => c.id)).toEqual([
      internal.id,
    ]);
    expect((await call("GET", `/v1/courses/${course.id}/access`, member.token)).json()).toMatchObject({
      access: false,
      enrolled: false,
    });
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, member.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/courses/${course.id}/access`, member.token)).json()).toMatchObject({
      access: true,
      enrolled: true,
    });
  });

  it("buys a paid course: checkout, webhook, access, refund", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Paid course", {
      priceCents: 12900,
      currency: "chf",
      access: "restricted",
    });
    const learner = await catalogLearner(ctx, owner.slug, {
      name: "Max Kauf",
      email: "max@example.com",
      locale: "fr",
      contactConsent: true,
    });
    const res = await call("POST", `/v1/courses/${course.id}/checkout`, learner.token, {
      waiver: true,
      waiverAcknowledged: true,
    });
    expect(res.statusCode).toBe(200);
    const { checkoutUrl } = res.json() as { checkoutUrl: string };
    expect(checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\/pay\/cs_test_\d+$/);
    const sessionId = checkoutUrl.split("/").pop()!;

    const sent = sessions.at(-1)!;
    expect(sent.auth).toBe("Bearer sk_test_123");
    expect(sent.idempotency).toMatch(/^checkout-/);
    expect(Object.fromEntries(sent.form)).toMatchObject({
      mode: "payment",
      "line_items[0][price_data][currency]": "chf",
      "line_items[0][price_data][unit_amount]": "12900",
      "line_items[0][price_data][product_data][name]": "Paid course",
      customer_email: "max@example.com",
      locale: "fr",
      "invoice_creation[enabled]": "true",
      billing_address_collection: "required",
      "tax_id_collection[enabled]": "true",
      cancel_url: `https://academy.example.com/o/${owner.slug}/courses/${course.id}?checkout=cancelled`,
    });
    expect(sent.form.get("success_url")).toMatch(
      new RegExp(`/o/${owner.slug}/courses/${course.id}\\?checkout=success&order=`),
    );

    const token = learner.token;
    expect((await call("GET", `/v1/courses/${course.id}`, token)).statusCode).toBe(404);
    expect((await call("GET", `/v1/courses/${course.id}/access`, token)).json()).toMatchObject({
      access: false,
      order: { status: "pending" },
    });

    // Unsigned or wrongly signed events change nothing.
    expect(
      (await webhook("checkout.session.completed", { id: sessionId, payment_status: "paid" }, "whsec_wrong"))
        .statusCode,
    ).toBe(400);
    expect((await call("GET", `/v1/courses/${course.id}/access`, token)).json().access).toBe(false);

    const paid = await webhook("checkout.session.completed", {
      id: sessionId,
      payment_status: "paid",
      payment_intent: "pi_123",
      amount_subtotal: 12900,
      total_details: { amount_discount: 0, amount_tax: 2059 },
      invoice: "in_123",
    });
    expect(paid.json()).toEqual({ received: true, outcome: "paid" });
    // Redelivery is harmless.
    await webhook("checkout.session.completed", { id: sessionId, payment_status: "paid", payment_intent: "pi_123" });
    expect((await call("GET", `/v1/courses/${course.id}/access`, token)).json()).toMatchObject({
      access: true,
      enrolled: true,
      order: { status: "paid" },
    });
    expect((await call("GET", `/v1/courses/${course.id}`, token)).statusCode).toBe(200);
    expect(
      (
        await call("POST", `/v1/courses/${course.id}/checkout`, token, { waiver: true, waiverAcknowledged: true })
      ).json().error,
    ).toBe("already_enrolled");

    const orders = (await call("GET", "/v1/admin/orders", owner.token)).json();
    expect(orders.orders).toEqual([
      expect.objectContaining({
        courseTitle: "Paid course",
        buyer: "Max Kauf",
        email: "max@example.com",
        amountCents: 12900,
        currency: "chf",
        status: "paid",
      }),
    ]);
    expect((await call("GET", "/v1/admin/orders", token)).statusCode).toBe(403);

    // The buyer finds it under Purchases & invoices, with what Stripe charged and the invoice.
    const purchases = (await call("GET", "/v1/me/purchases", token)).json().purchases as MyPurchase[];
    expect(purchases).toEqual([
      expect.objectContaining({
        item: { kind: "course", title: "Paid course" },
        organisation: { slug: owner.slug, name: `Org ${owner.slug}` },
        amountCents: 12900,
        currency: "chf",
        subtotalCents: 12900,
        discountCents: 0,
        taxCents: 2059,
        status: "paid",
        document: true,
        // Bought with both statements (ADR 0285) and access given: the right of withdrawal ended, no button.
        withdrawableUntil: null,
      }),
    ]);
    const before = lookups;
    const doc = await call("GET", `/v1/me/purchases/${purchases[0]!.id}/document`, token);
    expect(doc.json()).toEqual({ kind: "invoice", url: "https://invoice.stripe.test/i/in_123" });
    // Kept after the first lookup.
    await call("GET", `/v1/me/purchases/${purchases[0]!.id}/document`, token);
    expect(lookups).toBe(before + 1);
    expect((await call("GET", "/v1/me/purchases", token)).json().purchases[0].invoiceNumber).toBe("INV-0001");
    // Nobody else opens it.
    expect((await call("GET", `/v1/me/purchases/${purchases[0]!.id}/document`, owner.token)).statusCode).toBe(404);

    // The organisation sees the buyer under Learners, from the catalog, with what they booked and paid.
    const learners = (await call("GET", "/v1/admin/learners?kind=external", owner.token)).json()
      .learners as LearnerSummary[];
    const max = learners.find((l) => l.email === "max@example.com")!;
    expect(max).toMatchObject({
      name: "Max Kauf",
      external: true,
      courses: 1,
      bookings: 1,
      paid: [{ currency: "chf", cents: 12900 }],
      open: 0,
      contactConsent: true,
    });
    expect(
      ((await call("GET", "/v1/admin/learners?kind=internal", owner.token)).json().learners as LearnerSummary[]).some(
        (l) => l.id === max.id,
      ),
    ).toBe(false);
    const detail = (await call("GET", `/v1/admin/learners/${max.id}`, owner.token)).json() as LearnerDetail;
    expect(detail.orders).toEqual([
      expect.objectContaining({
        item: { kind: "course", title: "Paid course" },
        amountCents: 12900,
        taxCents: 2059,
        status: "paid",
        invoiceNumber: "INV-0001",
      }),
    ]);
    expect(detail.courses.map((c) => c.title)).toEqual(["Paid course"]);
    // Only the organisation's administrators.
    expect((await call("GET", "/v1/admin/learners", token)).statusCode).toBe(403);

    // Statistics: the sale this month, all time with its tax, the best seller and the course.
    const stats = (await call("GET", "/v1/admin/learners/stats", owner.token)).json() as LearnerStats;
    expect(stats.months).toHaveLength(12);
    expect(stats.months.at(-1)).toMatchObject({
      revenue: [{ currency: "chf", cents: 12900 }],
      bookings: 1,
      newBuyers: 1,
    });
    expect(stats.revenue).toEqual([
      { currency: "chf", paidCents: 12900, taxCents: 2059, discountCents: 0, refundedCents: 0 },
    ]);
    expect(stats).toMatchObject({ bookings: 1, buyers: 1, returningBuyers: 0, refunds: 0, voucherRedemptions: 0 });
    expect(stats.products).toEqual([
      { kind: "course", title: "Paid course", bookings: 1, revenue: [{ currency: "chf", cents: 12900 }] },
    ]);
    expect(stats.courses).toEqual([expect.objectContaining({ title: "Paid course", enrolled: 1, completed: 0 })]);
    expect((await call("GET", "/v1/admin/learners/stats", token)).statusCode).toBe(403);

    // A partial refund keeps access; a full refund takes it away.
    expect(
      (await webhook("charge.refunded", { id: "ch_1", payment_intent: "pi_123", refunded: false })).json().outcome,
    ).toBe("partial refund");
    expect(
      (await webhook("charge.refunded", { id: "ch_1", payment_intent: "pi_123", refunded: true })).json().outcome,
    ).toBe("refunded");
    expect((await call("GET", `/v1/courses/${course.id}/access`, token)).json()).toMatchObject({
      access: false,
      order: { status: "refunded" },
    });
  });
});
