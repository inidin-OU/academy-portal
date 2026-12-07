import type { HrEvidenceSettings, HrEvidenceTargets } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { text } from "./common.js";
import type { CourseMemo, EvidenceWriter, HrEvidence } from "./evidence.js";

const NAME = "Personio";

/**
 * Certificates into Personio's personnel files (ADR 0074): the certificate as a document of the
 * chosen category (`POST /v1/company/documents`, 60 a minute), dated with the day of completion.
 * Signs in like the people source, with the client credentials of the HR connection.
 */
export class PersonioEvidence implements EvidenceWriter {
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base: string,
  ) {}

  private async auth(): Promise<Record<string, string>> {
    if (!this.token || this.token.until < Date.now() + 60_000) {
      const body = new URLSearchParams({
        grant_type: "client_credentials",
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
      });
      const res = await providerCall<{ access_token: string; expires_in?: number }>(
        NAME,
        `${this.base}/v2/auth/token`,
        {},
        {
          method: "POST",
          raw: Buffer.from(body.toString()),
          contentType: "application/x-www-form-urlencoded",
          redirect: "error",
        },
      );
      this.token = { value: res.access_token, until: Date.now() + (res.expires_in ?? 3600) * 1000 };
    }
    return { authorization: `Bearer ${this.token.value}` };
  }

  /** Document categories (`GET /v1/company/document-categories`): ids and names. */
  async evidenceTargets(): Promise<HrEvidenceTargets> {
    const r = await providerCall<{ data?: unknown }>(
      NAME,
      `${this.base}/v1/company/document-categories`,
      await this.auth(),
      { redirect: "error" },
    );
    const rows = Array.isArray(r?.data) ? (r.data as Record<string, unknown>[]) : [];
    const categories = rows.flatMap((row) => {
      const a = (row.attributes && typeof row.attributes === "object" ? row.attributes : row) as Record<
        string,
        unknown
      >;
      const id = text(a.id),
        name = text(a.name);
      return id && name ? [{ id, name }] : [];
    });
    return { categories: categories.sort((x, y) => x.name.localeCompare(y.name)), tables: [] };
  }

  async writeEvidence(e: HrEvidence, s: HrEvidenceSettings, _memo: CourseMemo): Promise<string> {
    if (!s.personioCategoryId) throw new ProviderError(NAME, 400, "choose a document category for certificates");
    const pdf = await e.pdf?.();
    if (!pdf) throw new ProviderError(NAME, 400, "Personio keeps certificates as documents: switch on the PDF");
    const form = new FormData();
    form.set("title", `${e.course} – ${e.completedAt}`.slice(0, 200));
    form.set("employee_id", e.externalId);
    form.set("category_id", s.personioCategoryId);
    form.set("date", e.completedAt);
    if (e.validUntil) form.set("comment", `valid until ${e.validUntil}`);
    form.set("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), `certificate-${e.completedAt}.pdf`);
    const r = await providerCall<{ data?: { id?: unknown; attributes?: { id?: unknown } } }>(
      NAME,
      `${this.base}/v1/company/documents`,
      await this.auth(),
      { method: "POST", raw: form, redirect: "error", timeoutMs: 60_000 },
    );
    return `document:${text(r?.data?.id) ?? text(r?.data?.attributes?.id) ?? "created"}`;
  }
}
