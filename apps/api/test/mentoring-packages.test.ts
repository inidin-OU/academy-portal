import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthResponse, Booking, MentoringPackage, MentoringWorkspace } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { signWebhook } from "../src/payments/stripe.js";
import { addUser, bearer, createTestApp, setMarketplace, signup, type TestContext } from "./helpers.js";

// A fake Stripe that answers Checkout Session requests.
let made = 0;
const fakeStripe: Server = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
      made++;
      return res
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify({ id: `cs_mentoring_${made}`, url: `https://checkout.stripe.test/pay/cs_mentoring_${made}` }),
        );
    }
    res.writeHead(404).end();
  });
});

const WHSEC = "whsec_mentoring";
let ctx: TestContext;
beforeAll(async () => {
  await new Promise<void>((r) => fakeStripe.listen(0, "127.0.0.1", r));
  const port = (fakeStripe.address() as AddressInfo).port;
  ctx = await createTestApp({
    webUrl: "https://academy.example.com",
    stripe: {
      secretKey: "sk_test_m",
      webhookSecret: WHSEC,
      apiUrl: `http://127.0.0.1:${port}`,
      automaticTax: false,
      invoices: false,
    },
  });
  // Organisations sell through the platform's account (the double): a marketplace only (ADR 0200).
  await setMarketplace(ctx, { enabled: true, allowOwn: false });
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
  fakeStripe.close();
});

const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const webhook = (type: string, object: Record<string, unknown>) => {
  const payload = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
  return ctx.app.inject({
    method: "POST",
    url: "/v1/payments/stripe/webhook",
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, WHSEC) },
    payload,
  });
};
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

async function org() {
  const owner = await signup(ctx.app);
  const admin = await addUser(ctx.app, owner, "accounting");
  const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const mentee = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  await call(mentor, "PUT", "/v1/mentors/me", { headline: "Coach", requiresPackage: true });
  const slots = (
    await call(mentor, "POST", "/v1/mentors/me/slots", { startsAt: inHours(24), durationMinutes: 60, count: 4 })
  ).json().slots as { id: string }[];
  return { owner, admin, mentor, mentee, other, slots };
}

describe("mentoring packages", () => {
  it("lets mentors offer packages, accounting alone sets prices", async () => {
    const { admin, mentor, mentee } = await org();
    expect(
      (await call(mentor, "POST", "/v1/mentors/me/packages", { title: "Start", sessions: 3, priceCents: 24000 })).json()
        .error,
    ).toBe("price_admin_only");
    const free = (
      await call(mentor, "POST", "/v1/mentors/me/packages", { title: "Start", sessions: 3, validDays: 90 })
    ).json().package as MentoringPackage;
    expect(free).toMatchObject({ title: "Start", sessions: 3, priceCents: null, validDays: 90, active: true });
    expect(
      (
        await call(mentor, "PUT", `/v1/mentoring/packages/${free.id}`, {
          title: "Start",
          sessions: 3,
          priceCents: 9000,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await call(mentee, "PUT", `/v1/mentoring/packages/${free.id}`, { title: "Mine", sessions: 1 })).statusCode,
    ).toBe(404);
    const priced = await call(admin, "PUT", `/v1/mentoring/packages/${free.id}`, {
      title: "Start",
      sessions: 3,
      priceCents: 24000,
      currency: "eur",
      validDays: 90,
    });
    expect(priced.json().package.priceCents).toBe(24000);
    expect(
      (await call(admin, "GET", "/v1/admin/mentoring-packages")).json().packages.map((p: { id: string }) => p.id),
    ).toContain(free.id);
    // Mentees see the offer with the mentor.
    const listed = (await call(mentee, "GET", "/v1/mentors")).json().mentors[0];
    expect(listed).toMatchObject({ requiresPackage: true, credits: 0, packages: [{ id: free.id, priceCents: 24000 }] });
  });

  it("books with appointments from a free package, gives them back on cancelling", async () => {
    const { owner, admin, mentor, mentee, slots } = await org();
    const pkg = (await call(mentor, "POST", "/v1/mentors/me/packages", { title: "Two talks", sessions: 2 })).json()
      .package as MentoringPackage;

    // Without a package, this mentor can't be booked.
    expect((await call(mentee, "POST", "/v1/bookings", { slotId: slots[0]!.id, topic: "x" })).json().error).toBe(
      "package_required",
    );
    expect((await call(mentee, "GET", "/v1/mentoring/workspaces")).json().workspaces).toEqual([]);

    const { workspaceId } = (await call(mentee, "POST", `/v1/mentoring/packages/${pkg.id}/take`)).json();
    expect((await call(mentee, "GET", "/v1/mentors")).json().mentors[0].credits).toBe(2);
    const b1 = (await call(mentee, "POST", "/v1/bookings", { slotId: slots[0]!.id, topic: "First" })).json()
      .booking as Booking;
    expect(b1.workspaceId).toBe(workspaceId);
    await call(mentor, "POST", `/v1/mentoring/workspaces/${workspaceId}/bookings`, {
      slotId: slots[1]!.id,
      topic: "Second",
    });
    let ws = (await call(mentee, "GET", `/v1/mentoring/workspaces/${workspaceId}`)).json()
      .workspace as MentoringWorkspace;
    expect(ws.credits).toMatchObject({ remaining: 0, total: 2 });
    expect(ws.purchases[0]).toMatchObject({ title: "Two talks", sessionsUsed: 2, sessionsTotal: 2 });
    expect(
      (
        await call(mentee, "POST", `/v1/mentoring/workspaces/${workspaceId}/bookings`, {
          slotId: slots[2]!.id,
          topic: "Third",
        })
      ).json().error,
    ).toBe("package_required");

    // Cancelling gives the appointment back.
    await call(mentee, "POST", `/v1/bookings/${b1.id}/cancel`);
    ws = (await call(mentee, "GET", `/v1/mentoring/workspaces/${workspaceId}`)).json().workspace;
    expect(ws.credits!.remaining).toBe(1);

    // A package somebody took can't be deleted, only switched off.
    expect((await call(mentor, "DELETE", `/v1/mentoring/packages/${pkg.id}`)).statusCode).toBe(409);
    // Admins see no purchases of the two, not even in the database.
    const seen = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      (tx) =>
        tx<{ n: number }[]>`select count(*)::int as n from mentoring_purchases where workspace_id = ${workspaceId}`,
    );
    expect(seen[0]!.n).toBe(0);
  });

  it("sells a paid package through the checkout: paid, credited, refunded", async () => {
    const { admin, mentor, mentee, other, slots } = await org();
    const pkg = (await call(mentor, "POST", "/v1/mentors/me/packages", { title: "Six talks", sessions: 6 })).json()
      .package as MentoringPackage;
    await call(admin, "PUT", `/v1/mentoring/packages/${pkg.id}`, {
      title: "Six talks",
      sessions: 6,
      priceCents: 45000,
      currency: "eur",
    });

    expect((await call(mentee, "POST", `/v1/mentoring/packages/${pkg.id}/take`)).statusCode).toBe(402);
    // A service: the mentee asks for it to start within the withdrawal period (ADR 0254).
    expect((await call(mentee, "POST", `/v1/mentoring/packages/${pkg.id}/checkout`, {})).json().error).toBe(
      "waiver_required",
    );
    const res = await call(mentee, "POST", `/v1/mentoring/packages/${pkg.id}/checkout`, { waiver: true });
    expect(res.statusCode).toBe(200);
    const sessionId = (res.json().checkoutUrl as string).split("/").pop()!;
    const [order] = await ctx.services.sql<
      { id: string; amountCents: number; waiverKind: string | null }[]
    >`select id, amount_cents, waiver_kind from orders where checkout_session_id = ${sessionId}`;
    expect(order!.amountCents).toBe(45000);
    expect(order!.waiverKind).toBe("service");
    expect((await call(mentee, "GET", `/v1/mentoring/orders/${order!.id}`)).json()).toEqual({
      status: "pending",
      workspaceId: null,
    });
    expect((await call(other, "GET", `/v1/mentoring/orders/${order!.id}`)).statusCode).toBe(404);

    expect(
      (
        await webhook("checkout.session.completed", {
          id: sessionId,
          payment_status: "paid",
          payment_intent: "pi_mentoring",
        })
      ).statusCode,
    ).toBe(200);
    // Redelivery changes nothing.
    await webhook("checkout.session.completed", {
      id: sessionId,
      payment_status: "paid",
      payment_intent: "pi_mentoring",
    });
    const paid = (await call(mentee, "GET", `/v1/mentoring/orders/${order!.id}`)).json();
    expect(paid.status).toBe("paid");
    const ws = (await call(mentor, "GET", `/v1/mentoring/workspaces/${paid.workspaceId}`)).json()
      .workspace as MentoringWorkspace;
    expect(ws.credits).toMatchObject({ remaining: 6, total: 6 });
    expect(ws.purchases).toHaveLength(1);
    expect((await call(mentee, "POST", "/v1/bookings", { slotId: slots[0]!.id, topic: "Go" })).statusCode).toBe(201);

    // A full refund takes the remaining appointments away.
    await webhook("charge.refunded", { id: "ch_1", payment_intent: "pi_mentoring", refunded: true });
    const after = (await call(mentee, "GET", `/v1/mentoring/workspaces/${paid.workspaceId}`)).json()
      .workspace as MentoringWorkspace;
    expect(after.credits!.remaining).toBe(0);
    expect(after.purchases[0]!.status).toBe("refunded");
    // The admin sees the order (billing), not the workspace.
    expect(
      (await call(admin, "GET", "/v1/admin/orders")).json().orders.find((o: { id: string }) => o.id === order!.id)
        .courseTitle,
    ).toBe("Six talks");
    expect((await call(admin, "GET", `/v1/mentoring/workspaces/${paid.workspaceId}`)).statusCode).toBe(404);
  });
});
