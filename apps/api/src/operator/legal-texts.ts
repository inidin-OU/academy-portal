import type { OwnLegalText } from "@academy/contracts";
import { addressLines, type OperatorRow } from "./operator.js";
import { fillProviders, providersHtml } from "./providers.js";
import { WITHDRAWAL_TEMPLATES } from "./withdrawal-templates.js";

/**
 * Legal texts the operator writes itself (ADR 0269, ADR 0280): platform_legal_texts, one per
 * document and language, filled in with the operator's details. Without any setting for the
 * withdrawal information, the template of withdrawal-templates.ts stands in (ADR 0563).
 */

/** What stands in for a detail the operator hasn't set, in the text's language (English for any other). */
const UNSET_EN: Record<string, string> = {
  company: "[name of the provider]",
  address: "[address]",
  email: "[email address]",
  phone: "[phone number]",
  product: "Academy",
};
const UNSET: Record<string, Record<string, string>> = {
  de: {
    company: "[Name des Anbieters]",
    address: "[Anschrift]",
    email: "[E-Mail-Adresse]",
    phone: "[Telefonnummer]",
    product: "Academy",
  },
  en: UNSET_EN,
  et: {
    company: "[teenuseosutaja nimi]",
    address: "[aadress]",
    email: "[e-posti aadress]",
    phone: "[telefoninumber]",
    product: "Academy",
  },
};
const unsetFor = (language: string) => UNSET[language] ?? UNSET_EN;

const PLACEHOLDER = /\{(company|address|email|phone|cancelUrl|product)\}/g;

function values(o: OperatorRow, webUrl: string): Record<string, string | null> {
  return {
    company: o.companyName,
    address: addressLines(o.address).join(", ") || null,
    email: o.email,
    phone: o.phone,
    cancelUrl: `${webUrl.replace(/\/$/, "")}/cancel?type=withdrawal`,
    product: o.productName,
  };
}

/** Fills {company}, {address}, {email}, {phone}, {cancelUrl} and {product} in; an unset detail in `language`. */
export function fillPlaceholders(text: string, o: OperatorRow, webUrl: string, language: string): string {
  const v = values(o, webUrl);
  const unset = unsetFor(language);
  return text.replace(PLACEHOLDER, (_, k: string) => v[k] || unset[k] || "");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The same in HTML (an own text as the console stored it, ADR 0280): the details go in escaped.
 * Then {providers}, the provider register in the text's language (ADR 0359): after the other
 * placeholders, so a provider's values never get the operator's details; empty without rows.
 */
export function fillHtml(html: string, o: OperatorRow, webUrl: string, language: string): string {
  const v = values(o, webUrl);
  const unset = unsetFor(language);
  const filled = html.replace(PLACEHOLDER, (_, k: string) => escapeHtml(v[k] || unset[k] || ""));
  return filled.includes("{providers}") ? fillProviders(filled, providersHtml(o.providers, language)) : filled;
}

/**
 * The portal's template of the withdrawal information as HTML, filled in, in German, English and
 * Estonian (ADR 0563): shown while the operator set nothing for the document.
 */
export function withdrawalTemplates(o: OperatorRow, webUrl: string): OwnLegalText[] {
  return WITHDRAWAL_TEMPLATES.map(([language, template]) => {
    const fill = (t: string) => escapeHtml(fillPlaceholders(t, o, webUrl, language));
    const html =
      `<p><em>${fill(template.stand)}</em></p>` +
      template.blocks
        .map(
          (b) =>
            (b.heading ? `<h2>${fill(b.heading)}</h2>` : "") +
            b.paragraphs.map((lines) => `<p>${lines.map(fill).join("<br />")}</p>`).join(""),
        )
        .join("");
    return { language, title: template.title, html, translatedFrom: null, updatedAt: new Date(0).toISOString() };
  });
}
