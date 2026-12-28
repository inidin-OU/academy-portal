import { textLocale, type Locale } from "@academy/contracts";
import type { Mail } from "./mailer.js";
import { MASCOT_MAIL_KINDS, PORTRAIT_MARK } from "./mascot.js";
import { EN_1 } from "./copy/en-1.js";
import { EN_2 } from "./copy/en-2.js";
import { DE_1 } from "./copy/de-1.js";
import { DE_2 } from "./copy/de-2.js";
import { FR_1 } from "./copy/fr-1.js";
import { FR_2 } from "./copy/fr-2.js";
import { ES_1 } from "./copy/es-1.js";
import { ES_2 } from "./copy/es-2.js";
import { IT_1 } from "./copy/it-1.js";
import { IT_2 } from "./copy/it-2.js";
import { ET_1 } from "./copy/et-1.js";
import { ET_2 } from "./copy/et-2.js";
import type { TemplateKind, Texts, Vars } from "./copy/types.js";

export { supportExceptionReference, supportTicketReference } from "./copy/names.js";

/** Every language's texts, each in two parts in mail/copy/. */
const T: Texts = {
  en: { ...EN_1, ...EN_2 },
  de: { ...DE_1, ...DE_2 },
  fr: { ...FR_1, ...FR_2 },
  es: { ...ES_1, ...ES_2 },
  it: { ...IT_1, ...IT_2 },
  et: { ...ET_1, ...ET_2 },
};

/** The lines a maintenance announcement or change lists under its intro: what to do, what happens, the team's note last. */
export function maintenanceDetails(locale: Locale | null | undefined, start: string, note: string | null): string {
  const m = (T[textLocale(locale ?? "en")] ?? T.en).maintenance;
  return [m.save(start), m.courses, m.lab, m.live, m.payments, ...(note ? [m.note(note)] : [])].join("\n");
}

/**
 * The lines under "maintenance_live_affected": one per live session (its title and
 * start, as the worker formats them), then what to do: for whoever hosts or presents one of them,
 * else as a participant.
 */
export function maintenanceLiveDetails(locale: Locale | null | undefined, sessions: string[], hosts: boolean): string {
  const m = (T[textLocale(locale ?? "en")] ?? T.en).maintenance;
  return [...sessions.map((line) => `– ${line}`), hosts ? m.liveHost : m.liveGuest].join("\n");
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Every kind of mail renderMail makes (for tests that go through all of them). */
export const mailKinds = (): TemplateKind[] =>
  Object.keys(T.en).filter(
    (k) =>
      typeof (T.en as Record<string, unknown>)[k] === "object" &&
      "subject" in ((T.en as Record<string, object>)[k] ?? {}),
  ) as TemplateKind[];

/** One mail of a kind in the person's language, as text and HTML, with its kind and organisation for the mail log. */
export function renderMail(kind: TemplateKind, locale: Locale | null | undefined, to: string, vars: Vars): Mail {
  const lang = T[textLocale(locale ?? "en")] ?? T.en;
  const c = lang[kind];
  const paragraphs = [
    lang.hello(vars.name),
    c.intro(vars),
    ...(vars.calendar ? [lang.calendar[vars.calendar]] : []),
    ...(vars.details ? vars.details.split("\n") : []),
  ];
  const ignore = vars.replyable ? lang.replyByMail : c.ignore;
  const unsubscribe = vars.unsubscribe ? [`${lang.unsubscribe.line} ${vars.unsubscribe}`] : [];
  const text = [...paragraphs, "", `${c.button}: ${vars.link}`, "", c.expiry, ignore, ...unsubscribe].join("\n");
  const html = `<!doctype html><html lang="${locale ?? "en"}"><body style="margin:0;background:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<p data-academy-brand style="font-size:20px;font-weight:600;color:#2563eb;margin:0 0 24px">Academy</p>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
${MASCOT_MAIL_KINDS.includes(kind) ? PORTRAIT_MARK : ""}${paragraphs.map((p) => `<p style="margin:0 0 12px;line-height:1.5">${esc(p)}</p>`).join("\n")}
<p style="margin:24px 0"><a href="${esc(vars.link)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${esc(c.button)}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#64748b">${esc(c.expiry)}</p>
<p style="margin:0;font-size:13px;color:#64748b">${esc(ignore)}</p>
${vars.unsubscribe ? `<p style="margin:12px 0 0;font-size:13px;color:#64748b">${esc(lang.unsubscribe.line)} <a href="${esc(vars.unsubscribe)}" style="color:#2563eb">${esc(lang.unsubscribe.link)}</a></p>` : ""}
</div>
<p style="font-size:12px;color:#94a3b8;margin-top:16px;word-break:break-all">${esc(lang.fallback)}<br>${esc(vars.link)}</p>
</div></body></html>`;
  // RFC 2369 and RFC 8058: mail programs offer the unsubscribing themselves, by one POST to the link.
  const headers = vars.unsubscribe
    ? { "List-Unsubscribe": `<${vars.unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    : undefined;
  return {
    to: to.toLowerCase(),
    subject: c.subject(vars),
    text,
    html,
    ...(headers ? { headers } : {}),
    ...(vars.tenantId ? { brandingTenantId: vars.tenantId, tenantId: vars.tenantId } : {}),
    // For the mail log only (ADR 0668): the routed mailer takes it off before the mail goes.
    kind,
  };
}
