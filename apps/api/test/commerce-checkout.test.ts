// Checkout in the public catalogue: bank payments, expired sessions, vouchers, their limit and Stripe being down,
// and a platform without payments. One part of the commerce tests (see commerce.test.ts).
import { CONSENT_TEXTS } from "@academy/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthResponse, MyPurchase, MyVoucher, VoucherView } from "@academy/contracts";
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
      // each part's fake numbers its own.
      return json(200, { id: `cs_checkout_${n}`, url: `https://checkout.stripe.test/pay/cs_checkout_${n}` });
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

describe("public catalog", () => {
  it("existing members buy from inside; bank payments confirm later; sessions expire", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Bank course", { priceCents: 5000, access: "restricted" });
    const member = await addUser(ctx.app, owner, "student");
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, member.token)).json().error).toBe("payment_required");

    const first = (
      await call("POST", `/v1/courses/${course.id}/checkout`, member.token, { waiver: true, waiverAcknowledged: true })
    ).json().checkoutUrl as string;
    const firstId = first.split("/").pop()!;
    expect((await webhook("checkout.session.expired", { id: firstId })).json().outcome).toBe("expired");

    const second = (
      await call("POST", `/v1/courses/${course.id}/checkout`, member.token, { waiver: true, waiverAcknowledged: true })
    ).json().checkoutUrl as string;
    const secondId = second.split("/").pop()!;
    expect(
      (
        await webhook("checkout.session.completed", {
          id: secondId,
          payment_status: "unpaid",
          payment_intent: "pi_sepa",
        })
      ).json().outcome,
    ).toBe("awaiting payment");
    expect((await call("GET", `/v1/courses/${course.id}/access`, member.token)).json().access).toBe(false);
    expect(
      (await webhook("checkout.session.async_payment_succeeded", { id: secondId, payment_status: "paid" })).json()
        .outcome,
    ).toBe("paid");
    expect((await call("GET", `/v1/courses/${course.id}/access`, member.token)).json().access).toBe(true);
    expect(
      (await webhook("checkout.session.completed", { id: "cs_unknown", payment_status: "paid" })).json().outcome,
    ).toBe("unknown order");
  });

  it("takes vouchers off at checkout: a Stripe coupon, or no payment when all of it is off", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Voucher course", { priceCents: 10000, access: "restricted" });
    const member = await addUser(ctx.app, owner, "student");
    const other = await addUser(ctx.app, owner, "student");
    const create = (body: object) => call("POST", "/v1/admin/vouchers", owner.token, body);
    expect((await create({ percentOff: 20 })).statusCode).toBe(201);
    expect((await create({ percentOff: 20, amountOffCents: 500, currency: "eur" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/admin/vouchers", member.token, { percentOff: 20 })).statusCode).toBe(403);

    // A code for everyone: 20 % off courses, through a coupon in the organisation's Stripe, made once.
    const spring = (await create({ code: "spring-20", percentOff: 20, appliesTo: "course" })).json()
      .voucher as VoucherView;
    expect(spring).toMatchObject({ code: "SPRING-20", learner: null, active: true, redeemed: 0 });
    const before = coupons.length;
    await call("POST", `/v1/courses/${course.id}/checkout`, member.token, {
      waiver: true,
      waiverAcknowledged: true,
      voucher: "spring-20",
    });
    expect(coupons.length).toBe(before + 1);
    expect(Object.fromEntries(coupons.at(-1)!)).toMatchObject({
      percent_off: "20",
      duration: "once",
      "metadata[voucher_id]": spring.id,
    });
    expect(sessions.at(-1)!.form.get("discounts[0][coupon]")).toBe(`co_test_${coupons.length}`);
    await call("POST", `/v1/courses/${course.id}/checkout`, other.token, {
      waiver: true,
      waiverAcknowledged: true,
      voucher: "SPRING-20",
    });
    expect(coupons.length).toBe(before + 1);
    expect(sessions.at(-1)!.form.get("discounts[0][coupon]")).toBe(`co_test_${coupons.length}`);
    expect(
      (
        await call("POST", `/v1/courses/${course.id}/checkout`, member.token, {
          waiver: true,
          waiverAcknowledged: true,
          voucher: "NOPE-1234",
        })
      ).json().error,
    ).toBe("voucher_invalid");

    // A personal voucher for all of it: Stripe takes no payment and issues an invoice of 0, the course opens, and it works once.
    const gift = (await create({ userId: member.user.id, percentOff: 100, note: "Thank you" })).json()
      .voucher as VoucherView;
    expect(gift).toMatchObject({ learner: { id: member.user.id }, maxRedemptions: 1, emailed: false });
    expect(
      (
        await call("POST", `/v1/courses/${course.id}/checkout`, other.token, {
          waiver: true,
          waiverAcknowledged: true,
          voucher: gift.code,
        })
      ).json().error,
    ).toBe("voucher_invalid");
    const mine = (await call("GET", "/v1/me/vouchers", member.token)).json().vouchers as MyVoucher[];
    expect(mine).toEqual([
      expect.objectContaining({
        code: gift.code,
        percentOff: 100,
        organisation: { slug: owner.slug, name: `Org ${owner.slug}` },
      }),
    ]);
    const free = (
      await call("POST", `/v1/courses/${course.id}/checkout`, member.token, {
        waiver: true,
        waiverAcknowledged: true,
        voucher: gift.code,
      })
    ).json().checkoutUrl as string;
    expect(free).toContain("checkout.stripe.test");
    expect(sessions.at(-1)!.form.get("discounts[0][coupon]")).toBeTruthy();
    const [zero] = await ctx.services.sql<
      { id: string; checkoutSessionId: string }[]
    >`select id, checkout_session_id from orders where voucher_id = ${gift.id}`;
    const done = await webhook("checkout.session.completed", {
      id: zero!.checkoutSessionId,
      payment_status: "no_payment_required",
      amount_total: 0,
      amount_subtotal: 10000,
      total_details: { amount_discount: 10000, amount_tax: 0 },
      metadata: { order_id: zero!.id, tenant_id: owner.user.tenantId },
    });
    expect(done.statusCode, done.body).toBe(200);
    expect((await call("GET", `/v1/courses/${course.id}/access`, member.token)).json()).toMatchObject({
      access: true,
      order: { status: "paid" },
    });
    expect((await call("GET", "/v1/me/vouchers", member.token)).json().vouchers).toEqual([]);
    const purchases = (await call("GET", "/v1/me/purchases", member.token)).json().purchases as MyPurchase[];
    expect(purchases.find((x) => x.status === "paid")).toMatchObject({
      amountCents: 0,
      subtotalCents: 10000,
      discountCents: 10000,
    });

    // Once the learner agreed to hear from the organisation, a personal voucher goes out by email too; withdrawn, it doesn't.
    expect(
      (
        await call("PUT", "/v1/me/contact-consent", member.token, {
          consent: true,
          version: CONSENT_TEXTS.organisation_offers.version,
        })
      ).json(),
    ).toEqual({ consent: true });
    const mailed = (await create({ userId: member.user.id, percentOff: 10 })).json().voucher as VoucherView;
    expect(mailed.emailed).toBe(true);
    expect((ctx.services.mailer as MemoryMailer).last(member.user.email)?.text).toContain(mailed.code);
    await call("PUT", "/v1/me/contact-consent", member.token, { consent: false });
    expect(((await create({ userId: member.user.id, percentOff: 5 })).json().voucher as VoucherView).emailed).toBe(
      false,
    );
    expect(
      (
        await call("PUT", "/v1/me/contact-consent", member.token, {
          consent: true,
          organisation: "no-such-org",
          version: CONSENT_TEXTS.organisation_offers.version,
        })
      ).statusCode,
    ).toBe(404);

    // Revoked: no more.
    expect((await call("DELETE", `/v1/admin/vouchers/${spring.id}`, owner.token)).json().voucher.active).toBe(false);
    expect(
      (
        await call("POST", `/v1/courses/${course.id}/checkout`, other.token, {
          waiver: true,
          waiverAcknowledged: true,
          voucher: "SPRING-20",
        })
      ).json().error,
    ).toBe("voucher_invalid");
  });

  it("holds a voucher's limit when several buyers use it at the same moment", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Race course", { priceCents: 10000, access: "restricted" });
    const buyers = await Promise.all([1, 2, 3].map(() => addUser(ctx.app, owner, "student")));
    const once = (
      await call("POST", "/v1/admin/vouchers", owner.token, {
        code: "ONCE-ONLY",
        percentOff: 20,
        appliesTo: "course",
        maxRedemptions: 1,
      })
    ).json().voucher as VoucherView;
    const tries = await Promise.all(
      buyers.map((b) =>
        call("POST", `/v1/courses/${course.id}/checkout`, b.token, {
          waiver: true,
          waiverAcknowledged: true,
          voucher: "ONCE-ONLY",
        }),
      ),
    );
    expect(tries.filter((r) => r.json().checkoutUrl)).toHaveLength(1);
    expect(tries.filter((r) => r.statusCode === 409).map((r) => r.json().error)).toEqual([
      "voucher_used_up",
      "voucher_used_up",
    ]);
    const [n] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from orders where voucher_id = ${once.id}`;
    expect(n!.n).toBe(1);
  });

  it("fails cleanly when Stripe is down", async () => {
    const owner = await signup(ctx.app);
    const { course } = await listedCourse(owner, "Down course", { priceCents: 900 });
    const learner = await catalogLearner(ctx, owner.slug, { name: "Ola", email: "ola@example.com" });
    stripeDown = true;
    try {
      const token = learner.token;
      expect(
        (
          await call("POST", `/v1/courses/${course.id}/checkout`, token, { waiver: true, waiverAcknowledged: true })
        ).json().error,
      ).toBe("payment_provider");
    } finally {
      stripeDown = false;
    }
    expect(
      (await call("GET", "/v1/admin/orders", owner.token))
        .json()
        .orders.every((o: { status: string }) => o.status === "failed"),
    ).toBe(true);
  });
});

describe("without payments", () => {
  it("refuses paid checkouts and hides the webhook", async () => {
    const plain = await createTestApp();
    try {
      const owner = await signup(plain.app);
      await publishOrganisation(plain.app, owner);
      const { course } = await draftCourse(plain.app, owner.token, "Paid, no Stripe");
      await plain.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
      await plain.app.inject({
        method: "PATCH",
        url: `/v1/courses/${course.id}/settings`,
        headers: bearer(owner.token),
        payload: { listedPublicly: true, priceCents: 1000 },
      });
      expect(
        (
          await plain.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) })
        ).json().payments,
      ).toBe(false);
      const learner = await catalogLearner(plain, owner.slug, { name: "N", email: "n@example.com" });
      const res = await plain.app.inject({
        method: "POST",
        url: `/v1/courses/${course.id}/checkout`,
        headers: bearer(learner.token),
        payload: { waiver: true, waiverAcknowledged: true },
      });
      expect(res.json().error).toBe("payments_unavailable");
      // Without PUBLIC_CATALOG_ORG the main page still shows a catalog: the organisation with the most public courses.
      const home = await plain.app.inject({ method: "GET", url: "/v1/public/home", headers: bearer(owner.token) });
      expect(home.statusCode).toBe(200);
      expect(home.json().organisation.slug).toEqual(expect.any(String));
      expect(home.json().courses.length).toBeGreaterThan(0);
      expect(
        (
          await plain.app.inject({
            method: "POST",
            url: "/v1/payments/stripe/webhook",
            headers: { "content-type": "application/json" },
            payload: "{}",
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await plain.close();
    }
  });
});
