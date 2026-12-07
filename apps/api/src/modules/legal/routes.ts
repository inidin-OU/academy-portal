import { execFileSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import {
  LEGAL_DOCUMENTS,
  termlyPolicyUrl,
  type LegalDocument,
  type LegalDocumentsView,
  type LegalTextView,
  type SourceCodeView,
} from "@academy/contracts";
import { checkoutCommit } from "../../checkout-commit.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { operatorSettings, type OperatorRow } from "../../operator/operator.js";
import { fillHtml, fillPlaceholders, withdrawalTemplates } from "../../operator/legal-texts.js";
import { TEMPLATE_DEFAULT_LANGUAGE } from "../../operator/withdrawal-templates.js";

/**
 * Published legal documents (anyone may read them): a Termly document by its policy id, an own text
 * as "own" once one is written (ADR 0280).
 */
export async function legalDocuments(sql: Sql): Promise<LegalDocumentsView> {
  const rows = await sql<{ key: string; value: string }[]>`
    select d.key, case when d.source = 'termly' then d.termly_id::text else 'own' end as value
    from legal_documents d
    where d.source = 'termly' or exists (select 1 from platform_legal_texts t where t.key = d.key and t.html is not null)`;
  return { documents: Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

/**
 * A document's text from where the settings say (ADR 0275, ADR 0280): Termly's policy as last
 * fetched, or the operator's own texts with its details filled in. The withdrawal information
 * without either is the portal's German template (ADR 0269). null: the document isn't published.
 */
export async function legalText(
  sql: Sql,
  doc: LegalDocument,
  operator: OperatorRow,
  webUrl: string,
): Promise<LegalTextView | null> {
  const [d] = await sql<
    { source: "termly" | "own"; termlyId: string | null; sync: boolean; defaultLanguage: string }[]
  >`
    select source, termly_id, sync, default_language from legal_documents where key = ${doc}`;
  if (d?.source === "termly" && d.termlyId) {
    const [row] = await sql<
      {
        name: string;
        locale: string;
        locales: string[];
        documentVersion: number | null;
        releasedAt: Date | null;
        fetchedAt: Date;
        checkedAt: Date;
        html: string;
      }[]
    >`
      select name, locale, locales, document_version, released_at, fetched_at, checked_at, html
      from legal_document_texts where termly_id = ${d.termlyId}
      order by checked_at desc, id desc limit 1`;
    return {
      doc,
      source: "termly",
      termlyId: d.termlyId,
      sourceUrl: termlyPolicyUrl(d.termlyId),
      sync: d.sync,
      text: row
        ? {
            name: row.name,
            locale: row.locale,
            locales: row.locales,
            version: row.documentVersion,
            releasedAt: row.releasedAt?.toISOString() ?? null,
            fetchedAt: row.fetchedAt.toISOString(),
            checkedAt: row.checkedAt.toISOString(),
            html: row.html,
          }
        : null,
    };
  }
  const rows = d
    ? await sql<
        { language: string; title: string | null; html: string; translatedFrom: string | null; updatedAt: Date }[]
      >`
    select language, title, html, translated_from, updated_at from platform_legal_texts
    where key = ${doc} and html is not null order by language`
    : [];
  if (rows.length) {
    return {
      doc,
      source: "own",
      defaultLanguage: d!.defaultLanguage,
      template: false,
      texts: rows.map((r) => ({
        language: r.language,
        title: r.title ? fillPlaceholders(r.title, operator, webUrl, r.language) : null,
        html: fillHtml(r.html, operator, webUrl, r.language),
        translatedFrom: r.translatedFrom,
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
  }
  if (doc === "withdrawal" && !d)
    return {
      doc,
      source: "own",
      defaultLanguage: TEMPLATE_DEFAULT_LANGUAGE,
      template: true,
      texts: withdrawalTemplates(operator, webUrl),
    };
  return null;
}

const SHA = /^[0-9a-f]{40}$/;

export { checkoutCommit };

/** The running commit: SOURCE_COMMIT, else the checkout the server runs from (deploy/update.sh); read once. */
const commits = new Map<string | null, string | null>();
function runningCommit(configured: string | null): string | null {
  if (!commits.has(configured)) commits.set(configured, readCommit(configured));
  return commits.get(configured)!;
}

function readCommit(configured: string | null): string | null {
  if (configured) return configured.toLowerCase();
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
    if (SHA.test(sha)) return sha;
  } catch {
    // Read the files instead.
  }
  try {
    return checkoutCommit(process.cwd());
  } catch {
    return null;
  }
}

/** Where the source of this version is (AGPLv3 section 13, ADR 0178). */
export function sourceCode(source: Config["source"], fallback: string | null = null): SourceCodeView {
  const commit = runningCommit(source.commit);
  const at = source.url ?? fallback;
  // Without a known commit, an address made for one points at the repository instead.
  const url = !at ? null : commit ? at.replaceAll("{commit}", commit) : at.replace(/\/[^/]*\{commit\}.*$/, "");
  return { licence: "AGPL-3.0-only", url, commit };
}

/**
 * Legal texts from Termly (ADR 0094): the platform's administrators enter each document's Termly
 * policy in the admin console (ADR 0264), the portal shows it on its own pages.
 */
export async function legalRoutes(app: FastifyInstance, { sql, config }: { sql: Sql; config: Config }) {
  app.get("/v1/legal", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return legalDocuments(sql);
  });
  // The text itself, for the pages' server side (ADR 0275).
  app.get<{ Params: { doc: string } }>("/v1/legal/:doc/text", async (req, reply) => {
    const doc = req.params.doc as LegalDocument;
    const view = (LEGAL_DOCUMENTS as readonly string[]).includes(doc)
      ? await legalText(sql, doc, await operatorSettings(sql), config.webUrl)
      : null;
    if (!view) return reply.code(404).send({ error: "not_found", message: "This document isn't published" });
    reply.header("cache-control", "public, max-age=60");
    return view;
  });
  // The operator's source address (ADR 0269), as the console sets it (operator/settings.ts).
  app.get("/v1/source", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=300");
    return sourceCode(config.source, (await operatorSettings(sql)).sourceCodeUrl);
  });
}
