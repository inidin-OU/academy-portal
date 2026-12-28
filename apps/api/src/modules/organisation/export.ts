/**
 * The export of all an organisation's data (Terms for Organisations § 11, Data Act Art. 25–26; ADR 0267):
 * every table of the schema that carries the organisation's `tenant_id`, one JSON line per row, and
 * the files those rows point to, as one ZIP.
 *
 * What it leaves out is decided by whose data it is (ADR 0276), not by column names alone:
 * - each person's own spaces (`PERSONAL_TABLES`, `PERSONAL_COLUMNS`), which no one in the organisation
 *   may read: notes, private messages, mentoring, the AI companion, the language trainer, and the
 *   learning estimate that practice an AI judged moves (ADR 0272). Each person exports these themselves;
 * - secrets: password hashes, tokens, keys, and every encrypted field that holds one;
 * - credentials and sessions, which are no data of the organisation's own (`SECURITY_TABLES`).
 * The organisation's own content that is stored encrypted (`READABLE`) comes decrypted. Files beyond
 * the package's size are listed and can be downloaded one by one (`leftFiles`).
 */
import type { Readable } from "node:stream";
import { withTenant, type Sql } from "../../db/client.js";
import { tenantTableColumns } from "../../db/catalog.js";
import type { ObjectStore } from "../../storage/store.js";
import type { Keyring } from "../../crypto/keyring.js";
import { ENCRYPTED_FIELDS } from "../../crypto/reencrypt.js";
import { PERSONAL_SOURCES } from "../../adaptive/mastery.js";
import { ESTIMATE_WITHHELD } from "../../policy/person-rights.js";
import { STAFF_ESTIMATE_OFF, staffEstimateState } from "../job-profiles/staff-estimate.js";
import { zip } from "../../interop/zip.js";
import { productName } from "../../operator/operator.js";
import { warnIgnored } from "../../logging/ignored.js";

/** Tables that hold no data of the organisation's own (the export's own bookkeeping, transient queues). */
const SKIP_TABLES = new Set(["organisation_exports", "outbox", "platform_jobs", "media_proxy_refs"]);
/** Sign-in credentials, sessions and keys: the people's and the system's, not content of the organisation. */
const SECURITY_TABLES = new Set([
  "passkeys",
  "recovery_codes",
  "auth_tokens",
  "oauth_codes",
  "oauth_refresh_tokens",
  "app_devices",
  "idempotency_keys",
  "tenant_keys",
]);
/**
 * Each person's own spaces: only the person sees them in the Academy, so the organisation's export
 * leaves them out (ADR 0276). The person's own data export holds them.
 */
export const PERSONAL_TABLES: ReadonlySet<string> = new Set([
  // Their own notes on lessons and live sessions (only the author sees them).
  "learner_notes",
  "live_notes",
  // Private messages between people, and whom they blocked.
  "conversations",
  "conversation_members",
  "messages",
  "inbox_blocks",
  // The private space of a mentor and a mentee.
  "mentoring_messages",
  "mentoring_files",
  "mentoring_reads",
  // The AI companion and AI mentor (ADR 0138, 0139), and the knowledge bot's chats.
  "companion_career",
  "companion_jobs",
  "companion_memories",
  "companion_notices",
  "companion_path_steps",
  "companion_placements",
  "companion_settings",
  "companion_stats",
  "companion_summaries",
  "companion_vault_pending",
  "companion_watchers",
  "companion_wishes",
  "mentor_conversations",
  "mentor_messages",
  "bot_conversations",
  // The language trainer, its practice and recordings (ADR 0218–0220, 0272), and practice an AI wrote.
  "language_profiles",
  "language_sessions",
  "language_evidence",
  "speaking_recordings",
  "practice_sets",
  // A person's own choices.
  "user_voices",
  "personal_academies",
  // Their own notifications and which kinds come by email (ADR 0425).
  "notifications",
  "notification_settings",
]);
/** Columns of shared tables that are a person's own (ADR 0272, 0276). */
export const PERSONAL_COLUMNS: Readonly<Record<string, ReadonlySet<string>>> = {
  // The learner's own estimate and review schedule; staff see staff_p_mastery.
  mastery: new Set(["p_mastery", "evidence_count", "stability", "difficulty", "last_review_at", "due_at"]),
  // Before and after of the learner's own estimate.
  mastery_evidence: new Set(["p_before", "p_after"]),
  // A mentor's and a mentee's private notes on a booking, and their workspace's goal.
  bookings: new Set(["notes"]),
  mentoring_workspaces: new Set(["goal"]),
};
/**
 * Estimates of a person that are withheld while they object to profiling or restrict evaluation
 * (ADR 0301): the column, and the column that names the person. The row stays (the evidence that
 * there was learning is no estimate); the value reads "not available", never a zero.
 */
export const PERSON_ESTIMATES: Readonly<Record<string, { columns: ReadonlySet<string>; person: string }>> = {
  mastery: { columns: new Set(["staff_p_mastery"]), person: "user_id" },
};
/** Rows of shared tables that are a person's own: evidence an AI wrote or judged (ADR 0272). */
const PERSONAL_ROWS: Readonly<Record<string, string>> = {
  mastery_evidence: "not (source = any($2::text[]))",
};
/** Rows of a shared table that are a person's own: what a member has in their own trash (ADR 0325; their notes are left out too). */
const OWN_ROWS: Readonly<Record<string, string>> = {
  trash_items: "scope = 'organisation'",
};
/** The row is no free learner's: of someone with an account of the organisation, or of no one. */
const NOT_EXTERNAL = (column: string) => `not exists (select 1 from users x where x.id = "${column}" and x.external)`;
/**
 * Rows the organisation holds that are the platform's for a free learner (ADR 0313): what they told
 * the AI mentor about themselves, and the AI calls the platform's models served them. The
 * organisation keeps the calls its own providers served; of those from before it was recorded who
 * served a call, only its own accounts' ones.
 */
export const PLATFORM_ROWS: Readonly<Record<string, string>> = {
  learner_profiles: NOT_EXTERNAL("user_id"),
  ai_usage: `coalesce(not served_by_platform, ${NOT_EXTERNAL("user_id")})`,
};
/**
 * The course evaluation is anonymous (ADR 0056): these tables are exported as the evaluation's
 * results page shows them (`evaluationEntries`), never row by row.
 */
const EVALUATION_TABLES = new Set(["evaluation_invitations", "evaluation_responses"]);
/** Encrypted fields that are the organisation's own content: they come decrypted (ADR 0276). */
export const READABLE: ReadonlySet<string> = new Set([
  "live_transcript.text",
  "knowledge_documents.summary",
  "knowledge_documents.reasons",
  "knowledge_document_chunks.text",
  "knowledge_conflicts.summary",
  "external_trainings.file_key",
  // The organisation's record of the consents it holds (ADR 0288): its proof, so it comes readable.
  "likeness_consents.subject_name",
  "likeness_consents.subject_email",
  "likeness_consents.scope",
  "likeness_consents.evidence_note",
  "likeness_consents.revoke_reason",
]);
/** Every other encrypted field holds a secret or a person's own content: never exported. */
const SEALED = new Set(ENCRYPTED_FIELDS.map((f) => `${f.table}.${f.column}`).filter((f) => !READABLE.has(f)));
/** Columns never exported: secrets and what only serves to check or decrypt them. */
const SECRET = /(password|secret|token|hash|cipher|nonce|totp|recovery|encrypted|private_key|api_key|signing|salt)/i;
/** A column that names a stored file: `logo_key`, `object_key`, `file_key`, … */
const FILE_COLUMN = /(^|_)key$/;
const STORE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*\/[a-zA-Z0-9._/-]+$/;
/** Files up to this size go into the package; the rest are listed and downloaded one by one. */
export const FILES_CAP_BYTES = 100 * 1024 * 1024;

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const camel = (s: string) => s.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
const NOT_EXPORTED = "[not exported]";

async function readAll(body: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of body) parts.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  return Buffer.concat(parts);
}

/** What the README of an export says about it: the organisation, the product and the package's counts. */
interface ReadmeFacts {
  tenantName: string;
  product: string;
  tables: number;
  included: number;
  left: number;
  capBytes: number;
}

const README = ({
  tenantName,
  product,
  tables,
  included,
  left,
  capBytes,
}: ReadmeFacts) => `Export of all data of ${tenantName} in ${product}, made ${new Date().toISOString()}.

tables/<table>.jsonl  one JSON object per line and row, for every table that holds the organisation's data
files/<key>           the files these rows point to (columns ending in "_key")
files.csv             every file with its size and whether it is in this package
README.txt            this text

${tables} tables, ${included} files in the package${left ? `, ${left} files left out because the package reached ${Math.round(capBytes / 1024 / 1024)} MB: download them one by one under Organisation → Contracts → Export, where the export is listed` : ""}.

Left out on purpose:
- each person's own spaces, which no one in the organisation may read in the Academy either: their notes, private messages,
  mentoring messages and files, their conversations with the AI companion and mentor, the language trainer, and the learning
  estimate that AI-written practice moves (columns and rows marked "${NOT_EXPORTED}" or left out). Each person exports these
  themselves under My account → Data;
- what the platform keeps for learners who learn with their own platform account: their sign-in, what they told the AI
  mentor about themselves, and the AI use the platform's models served them;
- who was invited to a course evaluation and who answered: tables/evaluation_participation.jsonl has the counts per round,
  tables/evaluation_responses.jsonl the answers without any person, only of closed rounds with at least their minimum of
  answers, a free-text question's texts only with at least that many (as the results page shows them);
- the learning estimates of people who objected to the evaluation of their learning or restricted it (GDPR Art. 21, 18):
  they read "[not available: …]". That says nothing about how well the person learns;
- secrets: password hashes, tokens, keys and encrypted credentials (marked "${NOT_EXPORTED}");
- sign-in credentials and sessions (passkeys, recovery codes, sign-in links, OAuth grants).
Content of the organisation that the Academy stores encrypted (live transcripts, knowledge documents, files of external
evidence) is decrypted in this package.
`;

/** A file of the export: its store key and its size. */
export type ExportFile = { key: string; bytes: number };

/**
 * The course evaluations without any link to a person (ADR 0056, 0313): per round how many were
 * invited and answered, and the answers the results page shows: only of a closed round with at
 * least its minimum of answers, a free-text question's texts only with at least that many, in no
 * order that follows who answered when. Below the minimum, the counts alone.
 */
export async function evaluationEntries(sql: Sql, tenantId: string): Promise<{ name: string; data: string }[]> {
  const rounds = await sql<
    {
      id: string;
      minResponses: number;
      closed: boolean;
      questions: { id: string; kind: string }[];
      invited: number;
      submitted: number;
      responses: number;
    }[]
  >`
    select e.id, e.min_responses, e.closed_at is not null as closed, v.questions,
      (select count(*)::int from evaluation_invitations i where i.campaign_id = e.id) as invited,
      (select count(*)::int from evaluation_invitations i where i.campaign_id = e.id and i.submitted) as submitted,
      (select count(*)::int from evaluation_responses r where r.campaign_id = e.id) as responses
    from evaluation_campaigns e join evaluation_form_versions v on v.id = e.form_version_id
    where e.tenant_id = ${tenantId} order by e.opened_at, e.id`;
  if (!rounds.length) return [];
  const participation = rounds.map((r) => ({ campaignId: r.id, invited: r.invited, submitted: r.submitted }));
  const answers: { campaignId: string; answers: Record<string, unknown> }[] = [];
  for (const r of rounds.filter((x) => x.closed && x.responses >= x.minResponses)) {
    const rows = await sql<
      { answers: Record<string, unknown> }[]
    >`select answers from evaluation_responses where tenant_id = ${tenantId} and campaign_id = ${r.id}`;
    // A free-text question with fewer texts than the minimum stays out, as on the results page.
    const filled = (k: string) =>
      rows.filter((x) => typeof x.answers[k] === "string" && (x.answers[k] as string).trim().length > 0).length;
    const hidden = new Set(
      r.questions.filter((q) => q.kind !== "scale" && filled(q.id) < r.minResponses).map((q) => q.id),
    );
    const kept = rows.map((x) => Object.fromEntries(Object.entries(x.answers).filter(([k]) => !hidden.has(k))));
    // Sorted by content: the stored order would follow the order of answering.
    for (const a of kept.map((x) => JSON.stringify(x)).sort())
      answers.push({ campaignId: r.id, answers: JSON.parse(a) as Record<string, unknown> });
  }
  const lines = (rows: object[]) => rows.map((x) => JSON.stringify(x)).join("\n") + "\n";
  return [
    { name: "tables/evaluation_participation.jsonl", data: lines(participation) },
    ...(answers.length ? [{ name: "tables/evaluation_responses.jsonl", data: lines(answers) }] : []),
  ];
}

/** What the export of each table shares: the organisation, the rules of the moment, and what it collects. */
interface TableRun {
  sql: Sql;
  keyring: Keyring;
  tenantId: string;
  personalSources: string[];
  staffShown: boolean;
  staffOff: string;
  /** The package's entries, in the order they go into the ZIP. */
  entries: { name: string; data: Buffer | string }[];
  /** The store keys the exported rows name. */
  fileKeys: Set<string>;
}

/**
 * One table into the package: its rows without secrets and people's own data, the organisation's encrypted content
 * readable, and the files its rows name noted in `fileKeys`. A table without rows adds nothing.
 */
async function exportTable(run: TableRun, table: string, cols: { name: string; type: string }[]): Promise<void> {
  const { sql, keyring, tenantId, personalSources, staffShown, staffOff, entries, fileKeys } = run;
  const personal = PERSONAL_COLUMNS[table];
  const hidden = (c: { name: string; type: string }) =>
    SECRET.test(c.name) || c.type === "bytea" || SEALED.has(`${table}.${c.name}`) || (personal?.has(c.name) ?? false);
  const estimates = PERSON_ESTIMATES[table];
  const withheld = `'[${ESTIMATE_WITHHELD.replace(/'/g, "''")}]'`;
  const column = (c: { name: string }) =>
    estimates?.columns.has(c.name)
      ? staffShown
        ? `case when person_profiling_off(${ident(estimates.person)}) then to_jsonb(${withheld}::text) else to_jsonb(${ident(c.name)}) end as ${ident(c.name)}`
        : `to_jsonb(${staffOff}::text) as ${ident(c.name)}`
      : ident(c.name);
  const select = cols.map((c) => (hidden(c) ? `'${NOT_EXPORTED}' as ${ident(c.name)}` : column(c))).join(", ");
  const rowRule = PERSONAL_ROWS[table];
  const rules = [rowRule, PLATFORM_ROWS[table], OWN_ROWS[table]]
    .filter(Boolean)
    .map((r) => ` and ${r}`)
    .join("");
  const rows = (await sql.unsafe(
    `select ${select} from ${ident(table)} where tenant_id = $1${rules}`,
    rowRule ? [tenantId, personalSources] : [tenantId],
  )) as Record<string, unknown>[];
  if (!rows.length) return;
  // The organisation's own encrypted content, readable (ADR 0276).
  const readable = cols.filter((c) => READABLE.has(`${table}.${c.name}`));
  if (readable.length) {
    await withTenant(sql, { tenantId }, async (tx) => {
      for (const r of rows) {
        for (const c of readable) {
          const k = camel(c.name) in r ? camel(c.name) : c.name;
          const v = r[k];
          if (typeof v === "string")
            r[k] = await keyring.decryptOr(tx, tenantId, `${table}.${c.name}`, v, "[encrypted; key unavailable]");
        }
      }
    });
  }
  entries.push({ name: `tables/${table}.jsonl`, data: rows.map((r) => JSON.stringify(r)).join("\n") + "\n" });
  for (const c of cols) {
    if (!FILE_COLUMN.test(c.name) || c.type !== "text" || SECRET.test(c.name) || hidden(c)) continue;
    for (const r of rows) {
      const v = r[camel(c.name)] ?? r[c.name];
      if (typeof v === "string" && STORE_KEY.test(v)) fileKeys.add(v);
    }
  }
}

/**
 * The files in key order: into the package while it stays within `capBytes`, else left out to download one by one;
 * a file gone from the store is skipped. Returns the count packed, the files left and the lines of files.csv.
 */
async function packFiles(
  store: ObjectStore,
  keys: string[],
  capBytes: number,
  entries: { name: string; data: Buffer | string }[],
) {
  let total = 0,
    included = 0;
  const leftFiles: ExportFile[] = [];
  const listed: string[] = ["key,bytes,included"];
  for (const key of keys) {
    const size = await store
      .size(key)
      .catch(warnIgnored("organisation.export-size", "a file whose size can't be read is listed without it", null));
    if (size === null) continue;
    const fits = total + size <= capBytes;
    if (fits) {
      const body = await store.get(key);
      if (!body) continue;
      entries.push({ name: `files/${key}`, data: await readAll(body) });
      total += size;
      included++;
    } else leftFiles.push({ key, bytes: size });
    listed.push(`${JSON.stringify(key)},${size},${fits ? "yes" : "no"}`);
  }
  return { included, leftFiles, listed };
}

/** Builds the ZIP of all the organisation's data and stores it under `exports/<tenant>/<id>.zip`. */
export async function buildExport(
  deps: { sql: Sql; store: ObjectStore; keyring: Keyring },
  tenantId: string,
  exportId: string,
  capBytes = FILES_CAP_BYTES,
) {
  const { sql, store, keyring } = deps;
  const [tenant] = await sql<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
  const columns = await tenantTableColumns(sql);
  const byTable = new Map<string, { name: string; type: string }[]>();
  for (const c of columns) {
    if (
      SKIP_TABLES.has(c.tableName) ||
      SECURITY_TABLES.has(c.tableName) ||
      PERSONAL_TABLES.has(c.tableName) ||
      EVALUATION_TABLES.has(c.tableName)
    )
      continue;
    byTable.set(c.tableName, [...(byTable.get(c.tableName) ?? []), { name: c.columnName, type: c.dataType }]);
  }

  const entries: { name: string; data: Buffer | string }[] = [];
  const fileKeys = new Set<string>();
  // The organisation itself first.
  const [self] = await sql.unsafe(`select id, slug, name, region, kind, created_at from tenants where id = $1`, [
    tenantId,
  ]);
  entries.push({ name: "tables/tenants.jsonl", data: `${JSON.stringify(self)}\n` });
  const personalSources = [...PERSONAL_SOURCES];
  // Off or unconfirmed, the organisation doesn't get the learning estimate for staff (ADR 0328).
  const staffShown = (await staffEstimateState(sql, tenantId)) === "shown";
  const staffOff = `'[${STAFF_ESTIMATE_OFF.replace(/'/g, "''")}]'`;
  const run: TableRun = { sql, keyring, tenantId, personalSources, staffShown, staffOff, entries, fileKeys };
  for (const [table, cols] of byTable) await exportTable(run, table, cols);

  entries.push(...(await evaluationEntries(sql, tenantId)));

  const { included, leftFiles, listed } = await packFiles(store, [...fileKeys].sort(), capBytes, entries);
  const tables = entries.filter((e) => e.name.startsWith("tables/")).length;
  entries.push({ name: "files.csv", data: listed.join("\n") + "\n" });
  entries.push({
    name: "README.txt",
    data: README({
      tenantName: tenant?.name ?? "",
      product: await productName(sql),
      tables,
      included,
      left: leftFiles.length,
      capBytes,
    }),
  });
  const buf = zip(entries);
  const key = `exports/${tenantId}/${exportId}.zip`;
  await store.put(key, buf);
  return { key, bytes: buf.length, tables, filesIncluded: included, filesLeft: leftFiles.length, leftFiles };
}
