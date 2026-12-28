// The mail the platform sends, the mailer every sender takes, and the ways it goes: kept in memory or Microsoft 365.
import { unreadBody } from "../logging/ignored.js";
/** One message: its recipient, subject, text and HTML, attachments and headers, and what only the platform keeps. */
export interface Mail {
  /** Internal trusted organisation context, removed before handing the mail to a transport. */
  brandingTenantId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  /**
   * E.g. a calendar entry (.ics) as text, or a certificate PDF as bytes. With `cid`, a picture shown
   * inside the HTML as `cid:<cid>` (the mascot's portrait, ADR 0373), sent inline.
   */
  attachments?: {
    filename: string;
    content: string | Buffer;
    contentType: string;
    cid?: string;
    contentDisposition?: "inline" | "attachment";
  }[];
  /** Where answers go: a ticket's reply address (ADR 0030). */
  replyTo?: string;
  /** Extra header lines, e.g. List-Unsubscribe of a promotional email (ADR 0297). SMTP and the relay send them. */
  headers?: Record<string, string>;
  /** The kind of mail for the mail log, the template's key (ADR 0668); never sent. */
  kind?: string;
  /** The organisation the mail is about, for the mail log (an id); never sent. */
  tenantId?: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/**
 * Development and tests: keeps the last messages in memory and logs a line,
 * so links can be opened without a mail server (and read by tests).
 */
export class MemoryMailer implements Mailer {
  readonly sent: Mail[] = [];
  constructor(private readonly log?: (msg: string) => void) {}
  async send(mail: Mail) {
    this.sent.push(mail);
    if (this.sent.length > 200) this.sent.shift();
    this.log?.(`mail to ${mail.to}: ${mail.subject}\n${mail.text}`);
  }
  /** The most recent message to `to`. */
  last(to: string): Mail | undefined {
    return [...this.sent].reverse().find((m) => m.to === to.toLowerCase());
  }
}

export interface M365Config {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  /** Mailbox the messages are sent from, e.g. no-reply@example.com (a user or shared mailbox). */
  sender: string;
  /** Overrides for tests and national clouds. */
  loginUrl?: string;
  graphUrl?: string;
}

/**
 * Microsoft 365 via Microsoft Graph `sendMail`, authenticated as an app (client credentials:
 * Entra ID app registration with the `Mail.Send` application permission and a client secret).
 * No SMTP AUTH and no user password involved.
 */
export class GraphMailer implements Mailer {
  private token: { value: string; expiresAt: number } | null = null;
  private readonly loginUrl: string;
  private readonly graphUrl: string;

  constructor(
    private readonly cfg: M365Config,
    private readonly from: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.loginUrl = (cfg.loginUrl ?? "https://login.microsoftonline.com").replace(/\/$/, "");
    this.graphUrl = (cfg.graphUrl ?? "https://graph.microsoft.com").replace(/\/$/, "");
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await this.fetcher(`${this.loginUrl}/${encodeURIComponent(this.cfg.tenantId)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        scope: `${this.graphUrl}/.default`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(unreadBody("mail.m365", {}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !body.access_token)
      throw new Error(
        `Microsoft 365 sign-in failed (${res.status}): ${body.error_description?.split("\r\n")[0] ?? "no token"}`,
      );
    this.token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  async send(mail: Mail): Promise<void> {
    const { name } = parseFrom(this.from, this.cfg.sender);
    // Graph takes only custom "x-" headers (internetMessageHeaders), so List-Unsubscribe can't go
    // this way: the email's visible unsubscribe link stays the way out (ADR 0297).
    const message = {
      subject: mail.subject,
      body: { contentType: "HTML", content: mail.html },
      toRecipients: [{ emailAddress: { address: mail.to } }],
      ...(mail.replyTo ? { replyTo: [{ emailAddress: { address: mail.replyTo } }] } : {}),
      from: { emailAddress: { address: this.cfg.sender, ...(name ? { name } : {}) } },
      ...(mail.attachments?.length
        ? {
            attachments: mail.attachments.map((a) => ({
              "@odata.type": "#microsoft.graph.fileAttachment",
              name: a.filename,
              contentType: a.contentType,
              contentBytes: Buffer.from(a.content).toString("base64"),
              ...(a.cid ? { contentId: a.cid, isInline: true } : {}),
            })),
          }
        : {}),
    };
    const post = async (token: string) =>
      this.fetcher(`${this.graphUrl}/v1.0/users/${encodeURIComponent(this.cfg.sender)}/sendMail`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ message, saveToSentItems: false }),
        signal: AbortSignal.timeout(15_000),
      });
    let res = await post(await this.accessToken());
    if (res.status === 401) {
      // Token revoked or expired early: get a fresh one once.
      this.token = null;
      res = await post(await this.accessToken());
    }
    if (res.status !== 202 && !res.ok) {
      const body = (await res.json().catch(unreadBody("mail.m365", {}))) as {
        error?: { code?: string; message?: string };
      };
      throw new Error(
        `Microsoft 365 sendMail failed (${res.status}${body.error?.code ? ` ${body.error.code}` : ""}): ${body.error?.message ?? ""}`,
      );
    }
  }
}

/** "Academy <no-reply@x>" → display name; the address always comes from the configured mailbox. */
function parseFrom(from: string, fallback: string): { name: string | null; address: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1]!.trim() || null, address: m[2]!.trim() } : { name: null, address: from.trim() || fallback };
}
