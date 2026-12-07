import type { Sql } from "../db/client.js";
import { PROVIDER_STRINGS } from "./provider-strings.js";

/**
 * The provider register (ADR 0359): platform_providers, edited in the admin console. One list for
 * the privacy policy (the block that stands for {providers} in the operator's own texts) and for
 * Annex 3 part A of the data processing agreement. The portal only reads it, with the operator's
 * data (the same 30-second cache). The internal columns (dpa_since, note, updated_by) are never read.
 *
 * The website renders the same block (its apps/web/src/lib/provider-register.ts): both must give the
 * same string, byte for byte, tested against the same fixture.
 */

/** The areas in the order the privacy policy lists them. */
export const PROVIDER_AREAS = [
  "hosting",
  "email",
  "lab",
  "ai_language",
  "speech",
  "avatar",
  "ai_pictures",
  "stock_pictures",
  "translation",
  "videos",
  "payments",
  "website_assistant",
  "statistics",
  "sign_in",
  "other",
] as const;

/** An active row of the register, as the portal reads it. */
export interface ProviderRow {
  position: number;
  name: string;
  legalName: string;
  address: string | null;
  country: string | null;
  area: string;
  /** Per two-letter language. */
  purpose: Record<string, unknown>;
  transfer: string;
  /** null: as its terms allow; 0: not stored. */
  retentionDays: number | null;
  noTraining: boolean;
  privacyUrl: string | null;
  inPrivacy: boolean;
  dpaSubProcessor: boolean;
  dpaService: string | null;
  dpaLocation: string | null;
  dpaWhen: string | null;
}

/** The active rows, in no particular order (sorted where they are used, the same way everywhere). */
export async function loadProviders(sql: Sql): Promise<ProviderRow[]> {
  const rows = await sql<ProviderRow[]>`
    select position, name, legal_name, address, country, area, purpose, transfer, retention_days, no_training, privacy_url,
           in_privacy, dpa_sub_processor, dpa_service, dpa_location, dpa_when
    from platform_providers where active`;
  return rows.map((r) => ({
    ...r,
    purpose: r.purpose && typeof r.purpose === "object" && !Array.isArray(r.purpose) ? r.purpose : {},
  }));
}

/** By code point, not by locale or the database's collation: the same on every side. */
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Area order, then position, then name. */
export function sortProviders<T extends Pick<ProviderRow, "area" | "position" | "name">>(rows: T[]): T[] {
  const area = (a: string) => {
    const i = (PROVIDER_AREAS as readonly string[]).indexOf(a);
    return i < 0 ? PROVIDER_AREAS.length : i;
  };
  return [...rows].sort((a, b) => area(a.area) - area(b.area) || a.position - b.position || byName(a.name, b.name));
}

/**
 * Annex 3 part A from the register: the active rows marked as sub-processors, by position, then
 * name, as [party, service, location, when]. Empty without such rows (the agreement then keeps
 * platform_operator.dpa_sub_processors, ADR 0269).
 */
export function annexSubProcessors(rows: ProviderRow[]): string[][] {
  return rows
    .filter((r) => r.dpaSubProcessor && r.dpaService !== null && r.dpaLocation !== null)
    .sort((a, b) => a.position - b.position || byName(a.name, b.name))
    .map((r) => [r.legalName + (r.address ? `, ${r.address}` : ""), r.dpaService!, r.dpaLocation!, r.dpaWhen ?? ""]);
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A country's name in the text's language ("EU" is the European Union); empty when unknown. */
function countryName(code: string | null, lang: string): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([lang], { type: "region", fallback: "none" }).of(code) ?? "";
  } catch {
    return "";
  }
}

/**
 * The block for {providers} in the text's language `lang`: the rows listed in the privacy policy,
 * one table row each. The fixed texts fall back to English, the purpose to English and then to
 * the area label alone; country names follow `lang`. Every value goes in escaped. Empty without rows.
 */
export function providersHtml(rows: ProviderRow[], lang: string): string {
  const listed = sortProviders(rows.filter((r) => r.inPrivacy));
  if (!listed.length) return "";
  const s = PROVIDER_STRINGS[lang] ?? PROVIDER_STRINGS.en!;
  const label = (key: string) => s[key] ?? "";
  const head = ["head.service", "head.company", "head.where", "head.transfer", "head.kept"]
    .map((k) => `<th>${escapeHtml(label(k))}</th>`)
    .join("");
  const lines = listed.map((r) => {
    const purpose = [r.purpose[lang], r.purpose.en].find((p): p is string => typeof p === "string" && p !== "");
    const name =
      r.privacyUrl && r.privacyUrl.startsWith("https://")
        ? `<a href="${escapeHtml(r.privacyUrl)}" rel="noopener noreferrer">${escapeHtml(r.name)}</a>`
        : escapeHtml(r.name);
    const service =
      `<strong>${name}</strong><br>${escapeHtml(label(`area.${r.area}`))}` +
      (purpose ? `: ${escapeHtml(purpose)}` : "") +
      (r.noTraining ? ` ${escapeHtml(label("training"))}` : "");
    const company = escapeHtml(r.legalName) + (r.address ? `<br>${escapeHtml(r.address)}` : "");
    const kept =
      r.retentionDays === null
        ? label("kept.terms")
        : r.retentionDays === 0
          ? label("kept.none")
          : label("kept.days").replace("{days}", String(r.retentionDays));
    return `<tr><td>${service}</td><td>${company}</td><td>${escapeHtml(countryName(r.country, lang))}</td><td>${escapeHtml(label(`transfer.${r.transfer}`))}</td><td>${escapeHtml(kept)}</td></tr>`;
  });
  return `<p>${escapeHtml(label("intro"))}</p>\n<table><thead><tr>${head}</tr></thead><tbody>\n${lines.join("\n")}\n</tbody></table>`;
}

/** {providers} in an own text's HTML: first a paragraph of its own, then anywhere else (no `$` patterns). */
export function fillProviders(html: string, block: string): string {
  return html.split("<p>{providers}</p>").join(block).split("{providers}").join(block);
}
