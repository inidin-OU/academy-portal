import type { DataRequestKind } from "@academy/contracts";
import type { Mail } from "../../mail/mailer.js";
import { localDay } from "../../time/calendar.js";
export const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
/** Who sends the mails (ADR 0269): the product's name and a footer such as "Example Ltd · UTC, Estonia". */
export interface MailBrand {
  product: string;
  footer: string;
}
const NO_BRAND: MailBrand = { product: "Academy", footer: "" };

/** The data request mails' frame; `action` is one button under the text. */
export function layout(
  title: string,
  paragraphs: string[],
  webUrl: string,
  action?: { label: string; href: string },
  brand: MailBrand = NO_BRAND,
): string {
  const button = action
    ? `<p style="margin:24px 0"><a style="display:inline-block;padding:12px 20px;border-radius:10px;background:#243d65;color:white;font-weight:bold;text-decoration:none" href="${escape(action.href)}">${escape(action.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f2f8fb;font-family:Arial,sans-serif;color:#243d65"><div style="max-width:560px;margin:32px auto;padding:28px;background:white;border:1px solid #e2ebf1;border-radius:16px"><p style="font-size:20px;font-weight:bold">${escape(brand.product)} <span style="font-size:11px;color:#14867e">BETA</span></p><h1 style="font-size:24px">${escape(title)}</h1>${paragraphs.map((p) => `<p style="line-height:1.6;white-space:pre-wrap">${escape(p)}</p>`).join("")}${button}<p><a style="color:#14867e" href="${escape(webUrl)}">Visit ${escape(brand.product)}</a></p>${brand.footer ? `<p style="font-size:12px;color:#64748b">${escape(brand.footer)}</p>` : ""}</div></body></html>`;
}

export interface DataRequestRow {
  id: string;
  name: string;
  email: string;
  kind: DataRequestKind;
  details: string;
  gpc: boolean;
  createdAt: Date;
  confirmedAt: Date | null;
  accounts: number | null;
  /** Made while signed in to this account, not confirmed by a mailed link. */
  accountId: string | null;
  /** The requesting person's zone (migration 0543): the answer's deadline is named there (ADR 0535, F4). */
  customerTimeZone: string;
}

/** What each request asks for, with the GDPR article the team answers it under. */
export const dataRequestKinds: Record<DataRequestKind, string> = {
  access: "Access: which data we hold and how we use it (Art. 15 GDPR)",
  portability: "A copy of the data in a machine-readable format (Art. 20 GDPR)",
  correction: "Correct wrong or incomplete data (Art. 16 GDPR)",
  deletion: "Delete the data (Art. 17 GDPR)",
  restriction: "Restrict processing (Art. 18 GDPR)",
  objection: "Object to processing based on legitimate interests (Art. 21 GDPR)",
  optOut: "Opt out of any sale or sharing of personal data (Global Privacy Control)",
  other: "Another question about personal data",
};

/** The plain-text mail: the text, extras, then the footer. */
const plain = (title: string, paragraphs: string[], extra: string[], brand: MailBrand) =>
  [title, ...paragraphs, ...extra, brand.footer].filter(Boolean).join("\n\n");

export function dataRequestVerification(
  request: DataRequestRow,
  link: string,
  webUrl: string,
  replyTo: string,
  brand: MailBrand = NO_BRAND,
): Mail {
  const title = "Please confirm your data request.";
  const paragraphs = [
    `Someone asked ${brand.product} for the personal data we hold on this email address. Before we act on it, please confirm that the request comes from you.`,
    `Your request: ${dataRequestKinds[request.kind]}`,
    "The link is valid for seven days. If you didn’t make this request, ignore this email: nothing happens and the request is deleted.",
  ];
  return {
    to: request.email,
    replyTo,
    subject: "Confirm your data request",
    text: plain(title, paragraphs, [link], brand),
    html: layout(title, paragraphs, webUrl, { label: "Confirm my request", href: link }, brand),
  };
}

export function dataRequestReceipt(
  request: DataRequestRow,
  webUrl: string,
  replyTo: string,
  brand: MailBrand = NO_BRAND,
): Mail {
  const title = "We’re working on your data request.";
  const paragraphs = [
    `${request.accountId ? "Thank you for your request." : "Thank you for confirming."} Your request: ${dataRequestKinds[request.kind]}`,
    "We answer within one month (Art. 12 GDPR). If we need more time or more information to identify you, we tell you within that month.",
    `Your request number: ${request.id}`,
  ];
  return {
    to: request.email,
    replyTo,
    subject: "Your data request is confirmed",
    text: plain(title, paragraphs, [webUrl], brand),
    html: layout(title, paragraphs, webUrl, undefined, brand),
  };
}

export function dataRequestNotice(
  request: DataRequestRow,
  to: string,
  webUrl: string,
  brand: MailBrand = NO_BRAND,
): Mail {
  const title = "A confirmed data request needs an answer.";
  const due = new Date((request.confirmedAt ?? request.createdAt).getTime() + 30 * 24 * 3600_000);
  const accounts = request.accounts
    ? `${request.accounts} account${request.accounts === 1 ? "" : "s"} on the platform`
    : "no account on the platform";
  const paragraphs = [
    `Answer by ${localDay(request.customerTimeZone, due)} (${request.customerTimeZone}; one month, Art. 12 GDPR). ${request.accountId ? `The person made the request signed in to their account (${request.accountId})` : "The person confirmed the request from their mailbox"}; reply to this email to reach them.`,
    `Name: ${request.name}\nEmail: ${request.email} (${accounts})\nRequest: ${dataRequestKinds[request.kind]}`,
    ...(request.gpc
      ? ["Their browser sent Global Privacy Control. Treat it as an opt-out of any sale or sharing of their data."]
      : []),
    request.details || "No further details.",
    `Request: ${request.id}\nReceived: ${request.createdAt.toISOString()}\nConfirmed: ${request.confirmedAt?.toISOString() ?? "—"}`,
  ];
  return {
    to,
    replyTo: request.email,
    subject: `Data request: ${request.kind}`,
    text: plain(title, paragraphs, [], brand),
    html: layout(title, paragraphs, webUrl, undefined, brand),
  };
}
