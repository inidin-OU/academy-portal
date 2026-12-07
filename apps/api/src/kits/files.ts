import { createHash } from "node:crypto";
import { z } from "zod";
import { ANALYSIS_ONLY_DAYS, KnowledgeUploadOrigin } from "@academy/contracts";
import { instructionsSuspected, stripInvisible } from "../ai/material.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { extensionOf } from "../knowledge/docling.js";
import { fileLimits } from "../knowledge/file-check.js";
import type { KnowledgeIntake } from "../knowledge/intake.js";
import { readable } from "../knowledge/receive.js";
import { AUDIO_TYPES, VIDEO_TYPES } from "../knowledge/recordings.js";

/**
 * The platform's own files in the course factory's register (ADR 0404). The platform's team uploads
 * a file in the admin console and says what it is, as an organisation does (ADR 0400): the
 * platform's own material, licensed for keeping (with its proof), or licensed for analysis only. The
 * file comes to the portal as a platform job, is read through the same checks as every file and is
 * deleted with the job's blob; what was read stays sealed with the platform key, as long as what it
 * is allows. Its entry's address is `file:sha256:<hex>`: the same bytes are the same entry, a new
 * version is a new entry that replaces the old one.
 */

export const FILE_PREFIX = "file:sha256:";
export const isFileSource = (url: string) => url.startsWith(FILE_PREFIX);

export const KitSourceFileJob = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .refine((n) => !/[\\/]/.test(n), "a file name, no folders"),
    title: z.string().trim().max(300).optional(),
    origin: KnowledgeUploadOrigin,
    confirmed: z.boolean().default(false),
    declaration: z.string().trim().max(2000).optional(),
    licenceProof: z.string().trim().max(2000).optional(),
    /** A topic of the platform's to give the file to (ADR 0230). */
    topicId: z.uuid().optional(),
    /** The entry this file is a new version of: it is withdrawn, its topics take the new one. */
    replaces: z.uuid().optional(),
  })
  .strict()
  .refine((b) => b.origin === "licensed_analysis" || (b.confirmed && Boolean(b.declaration)), {
    message: "keeping the text needs the confirmation",
    path: ["confirmed"],
  })
  .refine((b) => b.origin !== "licensed_permanent" || Boolean(b.licenceProof), {
    message: "a licence for keeping needs its proof",
    path: ["licenceProof"],
  });

/** Why a file isn't taken: the job's error code and its sentence. */
export class FileNotTaken extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** What an entry of what kind lets a course take: own material and what may be kept, freely; analysis only, facts. */
const useOf = (origin: KnowledgeUploadOrigin) => (origin === "licensed_analysis" ? "facts" : "free");
const RIGHTS: Record<KnowledgeUploadOrigin, string> = {
  own: "The platform's own material: courses may quote it and take its structure.",
  licensed_permanent:
    "Licensed to the platform for keeping and evaluating: courses may quote it as the licence allows.",
  licensed_analysis:
    "Licensed for analysis only: courses take its facts in their own words; its text is deleted once its topics are approved.",
};

/**
 * Takes a file into the register for the platform: read, sealed, entered, and given to a topic when
 * one is named. The bytes are never kept.
 */
export async function takeKitFile(
  deps: { sql: Sql; kms: PlatformKms; intake: KnowledgeIntake; maxFileBytes: number },
  input: z.output<typeof KitSourceFileJob>,
  file: Buffer,
  by: string,
): Promise<{ sourceId: string; url: string; chars: number; instructionsSuspected: boolean; replaced: string | null }> {
  const { sql } = deps;
  const ext = extensionOf(input.name);
  const limits = await fileLimits(sql, deps.maxFileBytes);
  if (file.length > limits.maxFileMb * 1048576)
    throw new FileNotTaken("too_large", `the file is larger than ${limits.maxFileMb} MB`);
  // The platform hears no recordings: its own files are read as text.
  if (!readable(ext, deps.intake.readsFiles) || AUDIO_TYPES.includes(ext) || VIDEO_TYPES.includes(ext)) {
    throw new FileNotTaken("file_type_unsupported", `the course factory doesn't read .${ext || "?"} files`);
  }
  if (input.topicId) {
    const [topic] = await sql<
      { tenantId: string | null }[]
    >`select tenant_id from kit_topics where id = ${input.topicId}`;
    if (!topic || topic.tenantId !== null) throw new FileNotTaken("not_found", "no such topic of the platform's");
  }
  const read = await deps.intake.readPlatformFile(file, input.name);
  if ("skipped" in read) throw new FileNotTaken("file_refused", read.skipped);
  if ("malware" in read)
    throw new FileNotTaken("malware_found", "the malware scanner found malware in the file; it was deleted unread");
  if ("retry" in read)
    throw new FileNotTaken("scanner_unavailable", "the malware scanner didn't answer; try again later");
  // Text a reader doesn't see is dropped; text that seems to steer an AI is noted for the team (ADR 0395).
  const suspected = instructionsSuspected(read.markdown);
  const text = stripInvisible(read.markdown).trim();
  if (!text) throw new FileNotTaken("file_refused", "empty");
  const hash = createHash("sha256").update(file).digest("hex");
  const url = `${FILE_PREFIX}${hash}`;
  const title = (input.title || input.name.replace(/\.[^.]+$/, "")).slice(0, 300);
  const result = await sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into kit_sources (url, host, title, trust, license, use, status, approval, approved_at, basis, rights, duties, kind, origin,
        file_name, file_type, file_bytes, declaration, licence_proof, content_hash, checked_at, next_check_at, note)
      values (${url}, 'file', ${title}, 'official', 'copyrighted', ${useOf(input.origin)}, 'ok', 'person', now(),
        ${`uploaded in the admin console by ${by}: ${input.origin}`.slice(0, 1000)}, ${RIGHTS[input.origin]}, '{}'::text[], 'file', ${input.origin},
        ${input.name}, ${ext}, ${file.length}, ${input.origin === "licensed_analysis" ? null : input.declaration!}, ${input.origin === "licensed_permanent" ? input.licenceProof! : null},
        ${hash}, now(), now() + interval '100 years', ${suspected ? "its text seems to address an AI: check it before relying on it" : null})
      on conflict (url) where tenant_id is null do update set
        title = excluded.title, status = 'ok', approval = 'person', approved_at = now(), basis = excluded.basis, rights = excluded.rights,
        use = excluded.use, origin = excluded.origin, declaration = excluded.declaration, licence_proof = excluded.licence_proof,
        checked_at = now(), note = excluded.note
      returning id
    `;
    const id = row!.id;
    const expires =
      input.origin === "licensed_analysis" ? tx`now() + ${`${ANALYSIS_ONLY_DAYS} days`}::interval` : tx`null`;
    await tx`
      insert into kit_source_texts (source_id, sealed, chars, expires_at) values (${id}, ${deps.kms.sealSecret(text)}, ${text.length}, ${expires})
      on conflict (source_id) do update set sealed = excluded.sealed, chars = excluded.chars, expires_at = excluded.expires_at, created_at = now()
    `;
    let replaced: string | null = null;
    if (input.replaces && input.replaces !== id) {
      const [old] = await tx<{ id: string }[]>`
        update kit_sources set status = 'withdrawn', note = 'replaced by a new version of the file' where id = ${input.replaces} and tenant_id is null and kind = 'file' returning id
      `;
      if (old) {
        replaced = old.id;
        await tx`delete from kit_source_texts where source_id = ${old.id}`;
        await tx`
          insert into kit_topic_sources (topic_id, source_id, scope, added_by)
          select topic_id, ${id}, 'page', added_by from kit_topic_sources where source_id = ${old.id} and root_id is null
          on conflict (topic_id, source_id) do nothing
        `;
        await tx`delete from kit_topic_sources where source_id = ${old.id}`;
        // What rested on the old version is looked at again against the new one.
        await tx`update kit_catalog_basis set status = 'review', note = 'its file has a new version: check the statement against it' where source_id = ${old.id} and status = 'ok'`;
      }
    }
    if (input.topicId) {
      await tx`
        insert into kit_topic_sources (topic_id, source_id, scope) values (${input.topicId}, ${id}, 'page')
        on conflict (topic_id, source_id) do nothing
      `;
    }
    return { sourceId: id, replaced };
  });
  return { ...result, url, chars: text.length, instructionsSuspected: suspected };
}

/**
 * A file entry's text for the factory, as a page reads: only the platform's, only while its text is
 * kept and the entry may be used. `own` when a course may quote it.
 */
export async function readKitFile(
  sql: Sql,
  kms: PlatformKms,
  url: string,
): Promise<{ title: string | null; text: string; trust: string; license: string; own: boolean } | null> {
  const [row] = await sql<{ title: string | null; sealed: Buffer; origin: KnowledgeUploadOrigin }[]>`
    select s.title, t.sealed, s.origin from kit_sources s join kit_source_texts t on t.source_id = s.id
    where s.url = ${url} and s.tenant_id is null and s.kind = 'file' and s.status in ('ok', 'changed')
  `;
  if (!row) return null;
  return {
    title: row.title,
    text: kms.openSecret(row.sealed),
    trust: "official",
    license: "copyrighted",
    own: row.origin !== "licensed_analysis",
  };
}

/**
 * Text licensed for analysis only goes (ADR 0404): once every topic that uses its entry is approved
 * (every block has an approved version and no job works on it), at the latest when it expires. The
 * entry stays, marked, and reads again when the file is uploaded again. How many went.
 */
export async function pruneFileTexts(sql: Sql): Promise<number> {
  const gone = await sql<{ id: string }[]>`
    delete from kit_source_texts t using kit_sources s
    where s.id = t.source_id and s.origin = 'licensed_analysis' and (
      t.expires_at <= now()
      or (exists (select 1 from kit_topic_sources ts where ts.source_id = s.id)
        and not exists (
          select 1 from kit_topic_sources ts join kit_topics k on k.id = ts.topic_id
          where ts.source_id = s.id and (
            not exists (select 1 from kit_blocks b where b.topic_id = k.id)
            or exists (select 1 from kit_blocks b where b.topic_id = k.id and not exists (select 1 from kit_block_versions v where v.block_id = b.id and v.status = 'approved'))
            or exists (select 1 from kit_jobs j where j.topic_id = k.id and j.status in ('queued', 'running', 'waiting'))
          )
        ))
    )
    returning s.id
  `;
  if (gone.length) {
    await sql`
      update kit_sources set status = 'gone', note = 'its text was deleted (licensed for analysis only): upload the file again to read it anew'
      where id = any(${gone.map((g) => g.id)}::uuid[])
    `;
  }
  return gone.length;
}
