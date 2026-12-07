import type { Mail, Mailer } from "./mailer.js";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { addressLines, operatorSettings, type OperatorRow } from "../operator/operator.js";
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The labels of the operator's details under a platform email, by the email's language. */
const LABELS: Record<string, { registry: string; vat: string }> = {
  en: { registry: "Registry code", vat: "VAT ID" },
  de: { registry: "Registernummer", vat: "USt-IdNr." },
  fr: { registry: "Numéro d'immatriculation", vat: "N° de TVA" },
  es: { registry: "Número de registro", vat: "NIF-IVA" },
  it: { registry: "Numero di registro", vat: "Partita IVA" },
  et: { registry: "Registrikood", vat: "KMKR nr" },
};

/**
 * Who sends a platform email (ADR 0279): the operator's company, address, registry code and VAT ID
 * on one line, as the applicable company disclosure rules and Art. 5 of the e-Commerce Directive
 * want them on its business communication. Nothing while the operator has no company name set.
 */
export function operatorFooter(
  o: Pick<OperatorRow, "companyName" | "address" | "registrationNumber" | "vatNumber">,
  language: string,
): string | null {
  if (!o.companyName) return null;
  const l = LABELS[language.slice(0, 2)] ?? LABELS.en!;
  return [
    o.companyName,
    addressLines(o.address).join(", "),
    o.registrationNumber && `${l.registry} ${o.registrationNumber}`,
    o.vatNumber && `${l.vat} ${o.vatNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Adds a line to the end of the email: after the text, and in the HTML before </body>. */
function appendFooter(mail: Mail, line: string): Mail {
  const p = `<p style="font-size:12px;white-space:pre-wrap;color:#475569">${esc(line)}</p>`;
  return {
    ...mail,
    text: mail.text + "\n\n" + line,
    html: mail.html.includes("</body>") ? mail.html.replace("</body>", p + "</body>") : mail.html + p,
  };
}

export async function brandMail(sql: Sql, config: Config, mail: Mail): Promise<Mail> {
  const { brandingTenantId, ...plain } = mail;
  if (!brandingTenantId) {
    // The platform's own emails carry the operator's details; an organisation's carry its own footer below.
    const line = operatorFooter(await operatorSettings(sql), /<html lang="([a-z-]+)"/i.exec(plain.html)?.[1] ?? "en");
    return line ? appendFooter(plain, line) : plain;
  }
  const [b] = await sql<
    { title: string; primaryColor: string; emailFooter: string; logoKey: string | null }[]
  >`select b.title,b.primary_color,b.email_footer,coalesce(b.portal_logo_key,p.logo_key) as logo_key
    from portal_branding b join tenants t on t.id=b.tenant_id left join organisation_profiles p on p.tenant_id=b.tenant_id
    where b.tenant_id=${brandingTenantId} and b.enabled`;
  if (!b) return plain;
  const logo = b.logoKey
    ? `<img src="${esc(config.cell.apiUrl + "/v1/" + b.logoKey)}" alt="" style="max-height:48px;max-width:180px;display:block;margin-bottom:12px">`
    : "";
  const heading = `${logo}<p style="font-size:20px;font-weight:600;color:${b.primaryColor};margin:0 0 24px">${esc(b.title)}</p>`;
  const footer = b.emailFooter
    ? `<p style="font-size:12px;white-space:pre-wrap;color:#475569">${esc(b.emailFooter)}</p>`
    : "";
  const templated = plain.html.includes("data-academy-brand");
  const html = templated
    ? plain.html.replace(/<p data-academy-brand[^>]*>Academy<\/p>/, heading)
    : heading + plain.html;
  return {
    ...plain,
    text: b.title + "\n\n" + plain.text + (b.emailFooter ? "\n\n" + b.emailFooter : ""),
    html: (html.includes("</body>") ? html.replace("</body>", footer + "</body>") : html + footer).replaceAll(
      "background:#2563eb",
      "background:" + b.primaryColor,
    ),
  };
}
/** Keep the underlying transport (including the inspectable development outbox) intact. */
export function withBranding(mailer: Mailer, sql: Sql, config: Config): Mailer {
  const send = mailer.send.bind(mailer);
  mailer.send = async (mail) => send(await brandMail(sql, config, mail));
  return mailer;
}
