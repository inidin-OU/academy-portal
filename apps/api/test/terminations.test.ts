import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { confirmOfferCancellation } from "../src/modules/commerce/confirmation.js";
import {
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://academy.example.com" });
}, 120000);
afterAll(async () => {
  await ctx.close();
});

const mails = () => ctx.services.mailer as MemoryMailer;
const declare = (who: AuthResponse, payload: Record<string, unknown>) =>
  ctx.app.inject({ method: "POST", url: "/v1/contracts/terminate", headers: bearer(who.token), payload });

/** An organisation selling a course, with its name. */
async function seller() {
  const owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  const { course } = await draftCourse(ctx.app, owner.token, "Selling course");
  const [t] = await ctx.services.sql<{ name: string }[]>`select name from tenants where id = ${owner.user.tenantId}`;
  return { owner, course, name: t!.name };
}

/** A learner with a platform account who joined the organisations and bought from each (a paid order). */
async function buyer(shops: Awaited<ReturnType<typeof seller>>[]) {
  const email = `${uniqueSlug("buyer")}@terminate.test`;
  const session = await operatorSession(ctx, email);
  for (const s of shops) {
    const inside = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/public/orgs/${s.owner.slug}/join`,
        headers: bearer(session.token),
      })
    ).json() as AuthResponse;
    await ctx.services
      .sql`insert into orders (tenant_id, course_id, user_id, amount_cents, currency, customer_email, status, paid_at)
      values (${s.owner.user.tenantId}, ${s.course.id}, ${inside.user.id}, 4900, 'eur', ${email}, 'paid', now())`;
  }
  const [a] = await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`;
  return { email, accountId: a!.id, session };
}

const row = async (email: string) =>
  (
    await ctx.services.sql<
      {
        contract: string;
        reference: string;
        outcome: string;
        needsReview: boolean;
        forwarded: { tenantId: string; ticketId: string }[];
      }[]
    >`
  select contract, reference, outcome, needs_review, forwarded from premium_terminations where email = ${email} order by received_at desc limit 1`
  )[0];

describe("cancelling and withdrawing from every contract (ADR 0277, 0281)", () => {
  it("passes a signed-in declaration about a purchase on to the organisation it names, as a ticket, and confirms it by email", async () => {
    const a = await seller(),
      b = await seller();
    const p = await buyer([a, b]);
    // Not without signing in.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/contracts/terminate",
          payload: { kind: "withdraw", contract: "organisation" },
        })
      ).statusCode,
    ).toBe(401);
    const res = await declare(p.session, {
      kind: "withdraw",
      contract: "organisation",
      reference: `Selling course at ${a.name}`,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      kind: "withdraw",
      contract: "organisation",
      outcome: "received",
      review: false,
    });
    const r = (await row(p.email))!;
    expect(r).toMatchObject({ contract: "organisation", outcome: "forwarded", needsReview: false });
    expect(r.forwarded.map((f) => f.tenantId)).toEqual([a.owner.user.tenantId]);
    const [ticket] = await ctx.services.sql<{ tenantId: string; queue: string; category: string; subject: string }[]>`
      select tenant_id, queue, category, subject from support_tickets where id = ${r.forwarded[0]!.ticketId}`;
    expect(ticket).toMatchObject({ tenantId: a.owner.user.tenantId, queue: "organisation", category: "billing" });
    expect(ticket!.subject).toContain("Widerruf");
    const [msg] = await ctx.services.sql<
      { body: string }[]
    >`select body from support_ticket_messages where ticket_id = ${r.forwarded[0]!.ticketId}`;
    expect(msg!.body).toContain(`Selling course at ${a.name}`);
    const mail = mails().last(p.email)!;
    expect(mail.subject).toContain("Erklärung");
    expect(mail.text).toContain(`an ${a.name} weitergegeben`);

    // Two sellers and neither named: nobody guesses, the platform's team passes it on.
    const tickets = (
      await ctx.services
        .sql`select 1 from support_tickets where tenant_id in ${ctx.services.sql([a.owner.user.tenantId, b.owner.user.tenantId])}`
    ).length;
    await declare(p.session, { kind: "cancel", contract: "organisation", reference: "my course subscription" });
    expect(await row(p.email)).toMatchObject({ outcome: "received", needsReview: true, forwarded: [] });
    expect(
      (
        await ctx.services
          .sql`select 1 from support_tickets where tenant_id in ${ctx.services.sql([a.owner.user.tenantId, b.owner.user.tenantId])}`
      ).length,
    ).toBe(tickets);
    expect(mails().last(p.email)!.text).toContain("Unser Team bearbeitet sie");

    // An organisation's own account is a business: its contract is the plan.
    expect((await declare(a.owner, { kind: "cancel", contract: "organisation" })).json().error).toBe(
      "organisation_contract",
    );
  });

  it("keeps a declaration about a course on request or its features for the platform's team", async () => {
    const p = await buyer([]);
    await declare(p.session, { kind: "withdraw", contract: "academy" });
    expect(await row(p.email)).toMatchObject({ contract: "academy", outcome: "not_found", needsReview: true });
    expect(mails().last(p.email)!.text).toContain("keinen passenden Vertrag gefunden");
    const home = await signup(ctx.app);
    const [course] = await ctx.services.sql<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${home.user.tenantId}, ${uniqueSlug("own")}, 'Own course', '', ${home.user.id}, ${p.accountId}) returning id`;
    await ctx.services
      .sql`insert into course_feature_orders (account_id, course_id, pay, amount_cents, currency, status, paid_at) values (${p.accountId}, ${course!.id}, 'money', 590, 'eur', 'paid', now())`;
    await declare(p.session, { kind: "withdraw", contract: "academy", reference: "Hörfassung" });
    expect(await row(p.email)).toMatchObject({ outcome: "received", reference: "Hörfassung", needsReview: true });
    expect((await declare(p.session, { kind: "cancel", contract: "elsewhere" })).statusCode).toBe(400);
  });

  it("confirms a course subscription cancelled in the portal by email", async () => {
    const a = await seller();
    const p = await buyer([a]);
    await confirmOfferCancellation(
      { sql: ctx.services.sql, config: { ...ctx.config, webUrl: "https://academy.example.com" }, mailer: mails() },
      a.owner.user.tenantId,
      p.accountId,
      { title: "Monthly German", until: new Date("2026-12-31T12:00:00Z"), org: a.name },
    );
    const mail = mails().last(p.email)!;
    expect(mail.text).toContain("Ihr Kursabo „Monthly German“");
    expect(mail.text).toContain("31. Dezember 2026");
    expect(mail.text).toContain("https://academy.example.com/purchases");
  });
});
