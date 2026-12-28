import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { entryOf, failureOf, recipientDomain } from "../src/mail/mail-log.js";
import { sweepMailLog } from "../src/retention/mail-log.js";
import type { Mail, Mailer } from "../src/mail/mailer.js";
import { RoutedMailer } from "../src/mail/routing.js";
import { forgetMail, sealMailSecret } from "../src/mail/settings.js";
import { renderMail } from "../src/mail/templates.js";
import { withLogContext } from "../src/logging/context.js";

/*
 * The mail log (ADR 0668, the console's ADR 0050): every message the routed mailer tries is a line of the console's
 * `platform.mail_log` (test/console-mail-log.sql), with the recipient's domain only, its kind and organisation, and
 * what came of it; a refused one is also an error event. What only the log keeps never reaches the transport.
 */
let ctx: TestContext;
const mailKey = Buffer.alloc(32, 7);
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://web.example", mail: loadConfig().mail });
});
afterEach(async () => {
  await ctx.services.sql`delete from mail_settings`;
  forgetMail(ctx.services.sql);
});
afterAll(async () => {
  await ctx.close();
});

/** A mailer whose SMTP way is a stand-in that keeps what it was given, or refuses it as `fail` says. */
function routed(fail?: Error) {
  const took: Mail[] = [];
  const stand: Mailer = {
    send: async (mail) => {
      if (fail) throw fail;
      took.push(mail);
    },
  };
  const warned: string[] = [];
  const mailer = new RoutedMailer(ctx.services.sql, mailKey, {
    keepInMemory: false,
    log: { warn: (_obj, msg) => warned.push(msg ?? "") },
    make: { smtp: () => stand },
  });
  return { mailer, took, warned };
}

/** The lines of a kind once they are there: the log is written without the send waiting for it. */
async function lines(kind: string, n: number) {
  for (let i = 0; i < 50; i++) {
    const rows = await ctx.services.sql<
      { domain: string | null; tenantId: string | null; result: string; code: string | null; route: string }[]
    >`select domain, tenant_id, result, code, route from platform.mail_log where kind = ${kind} order by id`;
    if (rows.length >= n) return rows;
    await new Promise((r) => setTimeout(r, 50));
  }
  return [];
}

describe("the mail log's entries", () => {
  it("keep the domain, never the address, and tell a passing failure from a refusal", () => {
    expect(recipientDomain("Lena@Example.COM")).toBe("example.com");
    expect(recipientDomain("nobody")).toBeNull();
    expect(failureOf(Object.assign(new Error("later"), { responseCode: 421 }))).toEqual({
      result: "deferred",
      code: "smtp:421",
    });
    expect(failureOf(Object.assign(new Error("no"), { responseCode: 554 }))).toEqual({
      result: "failed",
      code: "smtp:554",
    });
    expect(failureOf(new Error("Microsoft 365 sendMail failed (503): busy"))).toMatchObject({ result: "deferred" });
    expect(failureOf(Object.assign(new Error("gone"), { code: "ETIMEDOUT" }))).toMatchObject({ result: "deferred" });
  });

  it("take the organisation of the request where the mail names none", () => {
    const tenant = randomUUID();
    const e = withLogContext({ tenant, requestId: "0123456789abcdef" }, () =>
      entryOf({ to: "a@b.example" }, "smtp", { result: "sent" }),
    );
    expect(e).toMatchObject({ kind: "other", tenant, requestId: "0123456789abcdef", domain: "b.example" });
  });
});

describe("the routed mailer's log (ADR 0668)", () => {
  const smtp = {
    route: "smtp",
    smtp_host: "smtp.example.test",
    smtp_port: 465,
    smtp_tls: "implicit",
    smtp_user: "u",
    smtp_password: sealMailSecret(mailKey, "p@ss"),
    from_address: "no-reply@academy.example",
    from_name: "Academy",
  };
  const save = async () => {
    await ctx.services.sql`insert into mail_settings ${ctx.services.sql(smtp as never)}`;
    forgetMail(ctx.services.sql);
  };

  it("logs a sent mail with its kind, domain and organisation, and keeps them from the transport", async () => {
    await save();
    const tenantId = randomUUID();
    const r = routed();
    const mail = renderMail("invite", "en", "Pat@Mail.Example.org", {
      name: "Pat",
      organisation: "Org",
      link: "https://web.example/x",
      tenantId,
    });
    await r.mailer.send(mail);
    expect(r.took[0]).not.toHaveProperty("kind");
    expect(r.took[0]).not.toHaveProperty("tenantId");
    expect(await lines("invite", 1)).toContainEqual({
      domain: "mail.example.org",
      tenantId,
      result: "sent",
      code: null,
      route: "smtp",
    });
  });

  it("logs a refused mail as failed and as an error event, and a missing way as deferred", async () => {
    await save();
    const kind = "account_inactive";
    const r = routed(Object.assign(new Error("550 no such user pat@example.test"), { responseCode: 550 }));
    const mail = renderMail(kind, "en", "pat@example.test", { name: "Pat", organisation: "Org", link: "x", when: "x" });
    await expect(r.mailer.send(mail)).rejects.toThrow();
    const [line] = await lines(kind, 1);
    expect(line).toMatchObject({ result: "failed", code: "smtp:550", domain: "example.test" });
    const [event] = await ctx.services.sql<{ level: string; msg: string }[]>`
      select level, msg from platform.ops_events where component = 'portal-mail' and msg like ${`%${kind}%`}`;
    expect(event?.level).toBe("error");
    expect(event?.msg).not.toContain("pat@example.test");

    await ctx.services.sql`delete from mail_settings`;
    forgetMail(ctx.services.sql);
    const none = renderMail("hr_sync_failed", "en", "a@example.test", { name: "A", organisation: "O", link: "x" });
    await expect(routed().mailer.send(none)).rejects.toThrow();
    expect(await lines("hr_sync_failed", 1)).toContainEqual({
      domain: "example.test",
      tenantId: null,
      result: "deferred",
      code: "not_configured",
      route: "none",
    });
  });

  it("goes after its days with the platform's retention", async () => {
    const sql = ctx.services.sql;
    await sql`insert into platform.mail_log (at, app, kind, domain, route, result)
      values (now() - interval '31 days', 'portal', 'retention_test', 'example.test', 'smtp', 'sent'),
        (now(), 'portal', 'retention_test', 'example.test', 'smtp', 'sent')`;
    expect(await sweepMailLog(sql, 30)).toBeGreaterThanOrEqual(1);
    const [left] = await sql<{ n: number }[]>`
      select count(*)::int as n from platform.mail_log where kind = 'retention_test'`;
    expect(left?.n).toBe(1);
  });
});
