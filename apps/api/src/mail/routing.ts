// Sends mail the way the console's Mail says: SMTP over TLS 1.3 or Microsoft 365, or memory in development.
import { isIP } from "node:net";
import nodemailer from "nodemailer";
import { thirdPartyTls } from "@academy/pq-tls";
import type { Sql } from "../db/client.js";
import { GraphMailer, MemoryMailer, type Mail, type Mailer, type M365Config } from "./mailer.js";
import {
  fromLine,
  mailSnapshot,
  notReady,
  openMailSecret,
  type MailRoute,
  type SmtpTls,
  type StoredMail,
} from "./settings.js";

/** Thrown when the console's Mail can't send now; the reason says why. */
export class NoMailConfigured extends Error {
  constructor(reason: string) {
    super(
      `mail can't go out: ${reason}; sign-in links and invitations wait until it is set under Mail in the admin console`,
    );
  }
}

/** An SMTP server as the console saved it, its password opened. */
export interface SmtpServer {
  host: string;
  port: number;
  tls: SmtpTls;
  user: string | null;
  password: string | null;
}

/**
 * nodemailer for one SMTP server: TLS 1.3 required (implicit or STARTTLS), the hybrid first, the
 * certificate checked; plain only to the loopback (ADR 0610).
 */
export class SmtpMailer implements Mailer {
  private readonly transport;
  constructor(
    server: SmtpServer,
    private readonly from: string,
  ) {
    const host = server.host.replace(/^\[|\]$/g, "");
    this.transport = nodemailer.createTransport({
      host,
      port: server.port,
      secure: server.tls === "implicit",
      requireTLS: server.tls === "starttls",
      ignoreTLS: server.tls === "none",
      ...(server.user ? { auth: { user: server.user, pass: server.password ?? "" } } : {}),
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
      // TLS 1.3, the post-quantum hybrid first (ADR 0610): a provider without it still works, a fallback logged.
      tls: thirdPartyTls({ rejectUnauthorized: true, ...(isIP(host) ? {} : { servername: host }) }),
    });
  }
  async send(mail: Mail) {
    await this.transport.sendMail({ from: this.from, ...mail });
  }
}

export interface RoutedMailerOptions {
  /** While the console's Mail can't send: keep the messages in memory (development and tests) instead of failing. */
  keepInMemory: boolean;
  /** Development: a line per message kept in memory. */
  memoryLog?: (msg: string) => void;
  /** Stand-ins for the tests. */
  make?: Partial<{
    smtp: (server: SmtpServer, from: string) => Mailer;
    m365: (cfg: M365Config, from: string) => Mailer;
  }>;
}

/** How often a success is noted in the console's mail_senders (a failure at once, at most every few seconds). */
const REPORT_OK_MS = 60_000;
const REPORT_ERROR_MS = 5_000;

/** A failure's reason without the addresses in it (the console shows it to its team). */
export const reasonOf = (err: unknown) =>
  (err instanceof Error ? err.message : String(err))
    .replace(/[^\s<>@"]+@[^\s<>@"]+/g, "(address)")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 500);

/**
 * Every mail of the platform, by the way the admin console set under Mail (the console's ADR 0002 and
 * 0003, here ADR 0452 and 0455): one SMTP server or Microsoft 365, read at most 30 s ago, its secrets
 * opened with MAIL_SETTINGS_KEY. Its last success or failure goes into the console's mail_senders
 * (platform.mail_report_portal). A MemoryMailer underneath, so development and tests read what was
 * "sent" without a mail server (there every message is kept; never in production).
 */
export class RoutedMailer extends MemoryMailer implements Mailer {
  private built: { key: string; mailer: Mailer } | null = null;
  /** The way the last message took. */
  lastRoute: MailRoute | "memory" | null = null;
  private reported: { ok: boolean; at: number } | null = null;

  constructor(
    private readonly sql: Sql,
    private readonly mailKey: Buffer | null,
    private readonly opts: RoutedMailerOptions,
  ) {
    super(opts.memoryLog);
  }

  /** Which way a message would take now, or why none. */
  async route(): Promise<MailRoute | "memory" | { none: string }> {
    const m = await mailSnapshot(this.sql);
    const why = notReady(m, this.mailKey);
    if (!why) return m.stored!.route;
    return this.opts.keepInMemory ? "memory" : { none: why };
  }

  override async send(mail: Mail): Promise<void> {
    // Development and tests read every message at once, before the settings are looked up (callers
    // that don't wait for the send, and tests that read right after, find it as before).
    if (this.opts.keepInMemory) {
      this.sent.push(mail);
      if (this.sent.length > 200) this.sent.shift();
    }
    const m = await mailSnapshot(this.sql);
    const why = notReady(m, this.mailKey);
    if (why) {
      if (this.opts.keepInMemory) {
        this.lastRoute = "memory";
        this.opts.memoryLog?.(`mail to ${mail.to}: ${mail.subject}\n${mail.text}`);
        return;
      }
      this.report(m.stored?.route ?? null, why);
      throw new NoMailConfigured(why);
    }
    const s = m.stored!;
    try {
      await this.mailerFor(s).send(mail);
    } catch (err) {
      this.report(s.route, reasonOf(err));
      throw err;
    }
    this.lastRoute = s.route;
    this.report(s.route, null);
  }

  /** The console's line for the portal: a success once a minute at most, a failure at once (not more often than every few seconds). */
  private report(route: MailRoute | null, error: string | null) {
    const now = Date.now();
    const ok = error === null;
    if (this.reported && this.reported.ok === ok && now - this.reported.at < (ok ? REPORT_OK_MS : REPORT_ERROR_MS))
      return;
    this.reported = { ok, at: now };
    // An older console has no such function: the send itself isn't held up by it.
    void this.sql`select platform.mail_report_portal(${route}, ${ok}, ${error})`.catch(() => {});
  }

  /** The SMTP or Graph mailer of the saved settings, made again only when they change (Graph keeps its token). */
  private mailerFor(s: StoredMail): Mailer {
    const key = `${s.route}:${s.updatedAt.getTime()}`;
    if (this.built?.key === key) return this.built.mailer;
    const from = fromLine(s.fromName, s.fromAddress);
    const mailer =
      s.route === "smtp"
        ? (this.opts.make?.smtp ?? ((server, f) => new SmtpMailer(server, f)))(
            {
              host: s.smtpHost!,
              port: s.smtpPort!,
              tls: s.smtpTls!,
              user: s.smtpUser,
              password: s.smtpPassword ? openMailSecret(this.mailKey!, s.smtpPassword) : null,
            },
            from,
          )
        : (this.opts.make?.m365 ?? ((cfg, f) => new GraphMailer(cfg, f)))(
            {
              tenantId: s.m365TenantId!,
              clientId: s.m365ClientId!,
              clientSecret: openMailSecret(this.mailKey!, s.m365ClientSecret!),
              sender: s.m365Sender!,
            },
            from,
          );
    this.built = { key, mailer };
    return mailer;
  }
}
