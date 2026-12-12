import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import type { Mail, Mailer } from "../src/mail/mailer.js";
import { NoMailConfigured, reasonOf, RoutedMailer } from "../src/mail/routing.js";
import { forgetMail, loopbackHost, notReady, readMail, sealMailSecret } from "../src/mail/settings.js";

/*
 * The platform's mail from the admin console's Mail, read live (ADR 0452, 0455): one SMTP server or
 * Microsoft 365 with the secrets sealed under MAIL_SETTINGS_KEY, nothing from the settings file; the
 * reply domain of ticket answers, and the root job that brings Postfix in line for answers and
 * reports back. The console's tables are the tests' stand-ins (global-setup.ts).
 */
let ctx: TestContext;
const mailKey = Buffer.alloc(32, 7);
beforeAll(async () => {
  ctx = await createTestApp({
    webUrl: "https://web.example",
    mail: loadConfig().mail,
  });
});
afterEach(async () => {
  const sql = ctx.services.sql;
  await sql`delete from mail_settings`;
  forgetMail(sql);
});
afterAll(async () => {
  await ctx.close();
});

const save = async (row: Record<string, unknown>) => {
  const sql = ctx.services.sql;
  const r = {
    route: "smtp",
    smtp_host: null,
    smtp_port: null,
    smtp_tls: null,
    smtp_user: null,
    smtp_password: null,
    m365_tenant_id: null,
    m365_client_id: null,
    m365_sender: null,
    m365_client_secret: null,
    from_address: "no-reply@academy.example",
    from_name: "Academy",
    reply_domain: null,
    replies_by_email: false,
    inbound_authserv_id: null,
    ...row,
  };
  await sql`insert into mail_settings ${sql(r as never)}`;
  forgetMail(sql);
};
const message: Mail = { to: "pat@example.test", subject: "Hi", text: "Hi", html: "<p>Hi</p>" };

/** A mailer with stand-ins for both ways, noting which one took the message and with what. */
function routed(opts: { keepInMemory?: boolean; key?: Buffer | null; fail?: boolean } = {}) {
  const took: { way: string; from?: string; server?: object; secret?: string }[] = [];
  const fake = (way: string, extra: Record<string, unknown>): Mailer => ({
    send: async () => {
      if (opts.fail) throw new Error("550 refused for pat@example.test");
      took.push({ way, ...extra });
    },
  });
  const mailer = new RoutedMailer(ctx.services.sql, opts.key === undefined ? mailKey : opts.key, {
    keepInMemory: opts.keepInMemory ?? true,
    make: {
      smtp: (server, from) => fake("smtp", { server, from }),
      m365: (cfg, from) => fake("m365", { secret: cfg.clientSecret, from }),
    },
  });
  return { mailer, took };
}

describe("the console's Mail, read live (ADR 0452, 0455)", () => {
  it("sends each message the way the console chose, with its sealed secrets opened with the mail key", async () => {
    // Nothing saved: in development memory, in production an error with the reason.
    let r = routed();
    await r.mailer.send(message);
    expect(r.mailer.last("pat@example.test")?.subject).toBe("Hi");
    expect(r.took).toEqual([]);
    await expect(routed({ keepInMemory: false }).mailer.send(message)).rejects.toThrow(NoMailConfigured);
    await expect(routed({ keepInMemory: false }).mailer.send(message)).rejects.toThrow(/no mail is set up/);

    await save({
      smtp_host: "smtp.example.test",
      smtp_port: 465,
      smtp_tls: "implicit",
      smtp_user: "u",
      smtp_password: sealMailSecret(mailKey, "p@ss"),
      from_name: "Test Academy",
    });
    r = routed();
    await r.mailer.send(message);
    expect(r.took).toEqual([
      {
        way: "smtp",
        server: { host: "smtp.example.test", port: 465, tls: "implicit", user: "u", password: "p@ss" },
        from: `"Test Academy" <no-reply@academy.example>`,
      },
    ]);
    expect(r.mailer.lastRoute).toBe("smtp");
    // The tests keep every message in memory too.
    expect(r.mailer.sent).toHaveLength(1);
    // Without the key: nothing goes out in production, and why.
    await expect(routed({ keepInMemory: false, key: null }).mailer.send(message)).rejects.toThrow(
      /MAIL_SETTINGS_KEY is missing/,
    );

    await ctx.services
      .sql`update mail_settings set route = 'm365', m365_tenant_id = 't.example', m365_client_id = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0',
      m365_sender = 'mail@academy.example', m365_client_secret = ${sealMailSecret(mailKey, "graph secret")}, updated_at = now()`;
    forgetMail(ctx.services.sql);
    r = routed();
    await r.mailer.send(message);
    expect(r.took).toEqual([
      { way: "m365", secret: "graph secret", from: `"Test Academy" <no-reply@academy.example>` },
    ]);
  });

  it("refuses an SMTP server without TLS other than the loopback, and values the console hasn't re-sealed", async () => {
    await save({ smtp_host: "smtp.example.test", smtp_port: 25, smtp_tls: "none" });
    expect(notReady(await readMail(ctx.services.sql), mailKey)).toMatch(/TLS is required/);
    await expect(routed({ keepInMemory: false }).mailer.send(message)).rejects.toThrow(/TLS is required/);
    // The private network needs TLS too (ADR 0610): only the local Postfix goes without.
    await ctx.services.sql`update mail_settings set smtp_host = '10.20.30.5', updated_at = now()`;
    forgetMail(ctx.services.sql);
    expect(notReady(await readMail(ctx.services.sql), mailKey)).toMatch(/TLS is required/);
    await ctx.services.sql`update mail_settings set smtp_host = '127.0.0.1', updated_at = now()`;
    forgetMail(ctx.services.sql);
    const r = routed({ keepInMemory: false });
    await r.mailer.send(message);
    expect(r.took[0]).toMatchObject({
      way: "smtp",
      server: { host: "127.0.0.1", tls: "none", user: null, password: null },
    });
    // A password still under the console's old key (CK1): not opened, the reason says so.
    await ctx.services
      .sql`update mail_settings set smtp_user = 'u', smtp_password = ${Buffer.from("CK1" + "x".repeat(40))}, updated_at = now()`;
    expect(notReady(await readMail(ctx.services.sql), mailKey)).toMatch(/re-sealed/);
    for (const h of ["127.0.0.1", "127.0.0.2", "::1", "[::1]", "localhost"]) expect(loopbackHost(h), h).toBe(true);
    for (const h of ["10.0.0.1", "172.20.1.1", "192.168.0.10", "fd00::1", "8.8.8.8", "smtp.example.test", "fe80::1"])
      expect(loopbackHost(h), h).toBe(false);
    expect(reasonOf(new Error("550 refused for pat@example.test\r\nmore"))).toBe("550 refused for (address) more");
  });

  it("names the failure and still throws when the server refuses", async () => {
    await save({ smtp_host: "smtp.example.test", smtp_port: 587, smtp_tls: "starttls" });
    await expect(routed({ keepInMemory: false, fail: true }).mailer.send(message)).rejects.toThrow(/550 refused/);
  });

  it("starts in production without any mail in the settings file (the console sets the mail)", () => {
    const production = {
      PUBLIC_WEB_URL: "https://academy.example.org",
      PUBLIC_API_URL: "https://api.academy.example.org",
      DATABASE_URL: "postgres://academy:x@10.20.30.2:5432/academy?sslmode=verify-full",
      NODE_ENV: "production",
      JWT_SECRET: "s".repeat(40),
      IDENTITY_PEPPER: "p".repeat(32),
      AUTH_MODE: "standard",
      KMS_MASTER_KEY: Buffer.alloc(32, 1).toString("base64"),
      CONSOLE_KMS_KEY: Buffer.alloc(32, 2).toString("base64"),
    };
    const config = loadConfig({
      ...production,
      SMTP_URL: "smtps://u:p@ignored.example:465",
      M365_TENANT_ID: "ignored",
    });
    expect(config.mail).not.toHaveProperty("smtpUrl");
    expect(config.mail).not.toHaveProperty("m365");
    expect(config.mail.key).toBeNull();
    expect(loadConfig({ ...production, MAIL_SETTINGS_KEY: mailKey.toString("base64") }).mail.key).toEqual(mailKey);
    expect(() => loadConfig({ ...production, MAIL_SETTINGS_KEY: "c2hvcnQ=" })).toThrow(/32 bytes/);
  });
});
