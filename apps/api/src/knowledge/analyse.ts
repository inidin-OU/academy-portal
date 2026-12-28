// The analysis of a knowledge document: what it is, its language and its topics, read by the organisation's model.
import type postgres from "postgres";
import { z } from "zod";
import { knowledgeDocTypes, type KnowledgeDocType } from "@academy/contracts";
import type { AiGateway } from "../ai/gateway.js";
import { KNOWLEDGE_ANALYSIS_SYSTEM, documentBlock } from "../ai/prompts.js";
import { InvalidOutputError, RefusalError } from "../ai/provider.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { nextTenantDay } from "../time/customer.js";
import { textSearchConfig } from "../media/language.js";
import { findLocally, peopleVerdict, removePeople, type PeopleRemoved } from "./people-pass.js";
import { PeopleRemover } from "./people.js";
import { describeStructure, type StructureOutcome } from "./structure-pass.js";
import { reviewFor, type ReviewUse } from "./review-connection.js";
import type { LlmProvider } from "../ai/provider.js";
import { AnalysisTimeout, MODEL_CALL_MS, REVIEW_CALL_MS, RUN_MS, bounded, timedOut } from "./analysis-limits.js";
import { asHandled, processedAnyway, setStage, staged, type Handling } from "./handling.js";
import { settle } from "./settle.js";
import { enqueueJob } from "./job-queue.js";
import { linkTopics } from "./topics.js";
import type { NameFinder } from "./names.js";
import { inRegionOf } from "../ai/region.js";
import { confirmedSql } from "./validity.js";
import { warnIgnored } from "../logging/ignored.js";

const F_TEXT = "knowledge_document_chunks.text";
const F_SUMMARY = "knowledge_documents.summary";
const F_REASONS = "knowledge_documents.reasons";
/** How much of a document the analysis reads: its start says what it is. */
const EXCERPT_CHARS = 6000;
/** Passages read for the excerpt at most (each is under 2,000 characters, most far shorter). */
const EXCERPT_PASSAGES = 60;
/** How long raw passages wait for their analysis at most (the review area, ADR 0482), and how often that is swept. */
const REVIEW_AREA_DAYS = 7;
const SWEEP_MS = 60 * 60 * 1000;
/** Reasons a document waits without counting an attempt: no model, or the review model it needs isn't there. */
const WAITING = new Set([
  "ai_not_connected",
  "review_required",
  "review_changed",
  "review_failed",
  // The review model the platform runs for the organisation (ADR 0486).
  "review_managed_changed",
  "review_managed_failed",
]);
/** Passages changed per transaction when a long document gets its stemming or loses its passages. */
const PAGE = 500;
const LEASE = "10 minutes";
const MAX_ATTEMPTS = 6;

/** A cleaned text, or null when cleaning changed nothing. */
const differs = (cleaned: string, original: string) => (cleaned !== original ? cleaned : null);

/** Dates the model gives that aren't real ones are dropped. */
const isoDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

export const Analysis = z.object({
  summary: z.string().max(1500),
  language: z.string().max(16),
  docType: z.enum(knowledgeDocTypes),
  topics: z.array(z.string().max(80)).max(5),
  department: z.string().max(120).nullable(),
  validFrom: z.string().max(10).nullable(),
  validUntil: z.string().max(10).nullable(),
  version: z.string().max(60).nullable(),
  trainingValue: z.enum(["high", "medium", "low", "none"]),
  trainingReason: z.string().max(600),
  sensitivity: z.enum(["internal", "confidential", "personal"]),
  sensitivityReason: z.string().max(600),
  /** Whom it is about (ADR 0466, 0491): about_people is left out, the people of mentions are removed. */
  people: z.enum(["none", "mentions", "about_people"]),
  /** For a document about people (ADR 0479): its layout is worth knowing (structure) or not (drop). */
  peopleUse: z.enum(["structure", "drop"]).nullable(),
  peopleCertain: z.boolean(),
  names: z.array(z.string().max(120)).max(200),
  personalColumns: z.array(z.string().max(120)).max(50),
  /** Health, beliefs, union membership … (GDPR Art. 9): those passages are always removed. */
  specialCategories: z.boolean(),
  /** Text addressed to an AI that tries to instruct it (ADR 0395): the document waits for a person. */
  instructions: z.boolean(),
});
export type Analysis = z.infer<typeof Analysis>;

interface Logger {
  error(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

interface Claimed {
  id: string;
  tenantId: string;
  attempts: number;
}

/**
 * The analysis agent: reads the start of each new or changed document and catalogues it (ADR 0016).
 * Documents are claimed with SKIP LOCKED under a lease, like media jobs. The organisation's daily
 * AI budget applies; when it is used up, documents wait for the next day.
 */
export class KnowledgeAnalyser {
  private running = false;
  private loops: Promise<void>[] = [];
  private sweptAt = 0;

  constructor(
    private readonly deps: {
      sql: Sql;
      keyring: Keyring;
      gateway: AiGateway;
      log: Logger;
      /** The local name finder (ADR 0470); without it the organisation's model alone searches for people. */
      names?: NameFinder | null;
      /** The organisation's review model (ADR 0482); tests give their own. */
      review?: (tenantId: string) => Promise<ReviewUse>;
      pollMs?: number;
    },
  ) {}

  async processNext(): Promise<boolean> {
    if (Date.now() - this.sweptAt > SWEEP_MS) {
      this.sweptAt = Date.now();
      await this.sweepReviewArea();
    }
    const doc = await this.claim();
    if (!doc) return false;
    // The document's people are removed with its organisation's region for numbers (ADR 0514).
    await inRegionOf(this.deps.sql, doc.tenantId, () => this.run(doc));
    return true;
  }

  start(concurrency: number): void {
    this.running = true;
    for (let i = 0; i < concurrency; i++) {
      this.loops.push(
        (async () => {
          while (this.running) {
            let worked = false;
            try {
              worked = await this.processNext();
            } catch (err) {
              this.deps.log.error({ err }, "knowledge analysis worker error");
            }
            if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 2000));
          }
        })(),
      );
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
    this.loops = [];
  }

  private async claim(): Promise<Claimed | null> {
    // Runs as the table owner: the worker serves every organisation that has the feature on.
    const [doc] = await this.deps.sql<Claimed[]>`
      -- run_after moves with the lease: a document whose worker stopped mid-way queues behind the others, not before them.
      update knowledge_documents set locked_until = now() + ${LEASE}::interval, run_after = now() + ${LEASE}::interval,
        attempts = attempts + 1, updated_at = now()
      where id = (
        select d.id from knowledge_documents d join tenants t on t.id = d.tenant_id
        where d.status = 'pending' and d.run_after <= now() and (d.locked_until is null or d.locked_until < now()) and t.knowledge_sources
        order by d.run_after limit 1 for update of d skip locked
      )
      returning id, tenant_id, attempts
    `;
    return doc ?? null;
  }

  private async run(doc: Claimed): Promise<void> {
    const { gateway, log } = this.deps;
    try {
      // Claimed again and again without ever finishing (its worker stopped each time): given up, with a reason.
      if (doc.attempts > MAX_ATTEMPTS) throw new AnalysisTimeout("no attempt finished");
      const renew = () => this.renew(doc);
      const limits = { deadline: Date.now() + RUN_MS, renew };
      const org = bounded(await gateway.providerFor(doc.tenantId, "chat.knowledge"), MODEL_CALL_MS, limits);
      await gateway.admitTenant(doc.tenantId);
      const input = await this.readInput(doc);
      if (!input) return;
      await setStage(this.deps.sql, doc, "analysing");
      // The review model reads first where it is set; in the protection mode it alone reads text (ADR 0482).
      const reviewed = await this.reviewOf(doc.tenantId);
      const protection = reviewed.protection;
      const review = reviewed.review ? bounded(reviewed.review, REVIEW_CALL_MS, limits) : null;
      // Nothing goes to a model before the names the local finder sees are out (ADR 0479).
      const cleaner = await this.preClean(doc, input);
      const result = await this.analyse(doc, protection && review ? review : org, input, cleaner);
      // The finder took names out of the excerpt: the document names people, whatever the model read there.
      // An administrator's handling comes on top (ADR 0494): processed anyway, a document about people is
      // taken as one that names them.
      const a: Analysis = asHandled(
        cleaner.counts.names > 0 && result.value.people === "none"
          ? { ...result.value, people: "mentions", peopleCertain: false }
          : result.value,
        input.handling,
      );
      const current = { ...doc, contentHash: input.contentHash };
      // What the analysis wrote of the document's value, cleaned of the names known when it read the
      // excerpt. A structure pass learns every value of a table as a possible name afterwards, which
      // would turn ordinary words of these sentences into [Person n].
      const reasons = { training: cleaner.text(a.trainingReason), sensitivity: cleaner.text(a.sensitivityReason) };
      const verdict = peopleVerdict(a);
      // A document about people whose layout is worth knowing keeps only that (ADR 0479).
      const described =
        verdict.aboutPeople && a.peopleUse === "structure"
          ? await staged(this.deps.sql, doc, "structure", () =>
              describeStructure(this.deps, org, current, a, { remover: cleaner, renew, review }),
            )
          : null;
      if (described?.kind === "stale") return;
      // The people a document names leave every passage before anything uses it (ADR 0466, 0491).
      const removed = verdict.remove
        ? await staged(this.deps.sql, doc, "people", () =>
            removePeople(this.deps, review ?? org, current, a, { renew, seed: cleaner }),
          )
        : null;
      const stored = await this.store(doc, {
        a,
        model: result.model,
        input,
        removed,
        described,
        cleaner,
        protection,
        reasons,
      });
      if (stored === "about_people") await this.dropPassages(doc);
      else if (stored === "kept" && !removed && !described) await this.relanguage(doc, a.language);
    } catch (err) {
      await this.fail(doc, err).catch((e) =>
        log.error({ err: e, documentId: doc.id }, "knowledge analysis: recording the failure failed"),
      );
    } finally {
      // Done, failed, waiting or read anew: the analysis is doing nothing with it any more.
      await setStage(this.deps.sql, doc, null).catch(
        warnIgnored("knowledge.stage-clear", "a document's analysis stage couldn't be cleared: it shows the last one"),
      );
    }
  }

  /** The title, path, outline and start of a document, read in the database: one of any size isn't loaded (ADR 0472). */
  private async readInput(doc: Claimed) {
    const { sql, keyring } = this.deps;
    return withTenant(sql, { tenantId: doc.tenantId }, async (tx) => {
      const [d] = await tx<
        { title: string; path: string; contentHash: string | null; handling: Handling }[]
      >`select title, path, content_hash, handling from knowledge_documents where id = ${doc.id}`;
      if (!d) return null;
      const chunks = await tx<{ text: string }[]>`
        select text from knowledge_document_chunks where document_id = ${doc.id} order by seq limit ${EXCERPT_PASSAGES}
      `;
      const headings = await tx<{ heading: string }[]>`
        select heading from knowledge_document_chunks where document_id = ${doc.id} and heading <> ''
        group by heading order by min(seq) limit 60
      `;
      const topics = await tx<{ name: string }[]>`select name from knowledge_topics order by status, name limit 200`;
      let excerpt = "";
      for (const c of chunks) {
        if (excerpt.length >= EXCERPT_CHARS) break;
        excerpt += `${await keyring.decrypt(tx, doc.tenantId, F_TEXT, c.text)}\n\n`;
      }
      return {
        title: d.title,
        path: d.path,
        contentHash: d.contentHash,
        handling: d.handling,
        outline: headings.map((h) => h.heading),
        excerpt: excerpt.slice(0, EXCERPT_CHARS),
        topics: topics.map((t) => t.name),
      };
    });
  }

  /** The analysis itself, by the model given, of the cleaned title, path, outline and excerpt. */
  private async analyse(
    doc: Claimed,
    provider: LlmProvider,
    input: { title: string; path: string; outline: string[]; excerpt: string; topics: string[] },
    cleaner: PeopleRemover,
  ) {
    const started = Date.now();
    const result = await provider.generateJson({
      feature: "knowledge_analysis",
      system: KNOWLEDGE_ANALYSIS_SYSTEM,
      prompt: documentBlock({
        title: cleaner.text(input.title),
        path: cleaner.text(input.path),
        outline: input.outline.map((o) => cleaner.text(o)),
        excerpt: cleaner.text(input.excerpt),
        topics: input.topics,
      }),
      sources: [],
      schema: Analysis,
    });
    await this.deps.gateway.record({
      tenantId: doc.tenantId,
      userId: null,
      feature: "knowledge_analysis",
      provider: provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    return result;
  }

  /**
   * The organisation's review model and whether its protection mode is on (ADR 0482). A review
   * model that is set but changed or failing stops the document, so does the protection mode
   * without one: nothing falls back to another model.
   */
  private async reviewOf(tenantId: string): Promise<{ review: LlmProvider | null; protection: boolean }> {
    const { sql, keyring } = this.deps;
    const [t] = await withTenant(
      sql,
      { tenantId },
      (tx) =>
        tx<{ protection: string }[]>`select knowledge_protection as protection from tenants where id = ${tenantId}`,
    );
    const protection = t?.protection === "on";
    const use = await (this.deps.review ? this.deps.review(tenantId) : reviewFor(sql, keyring, tenantId));
    if (use.kind === "unavailable") throw new HttpError(409, use.reason, "the review model can't be used now");
    if (use.kind === "none" && protection)
      throw new HttpError(409, "review_required", "the protection mode needs the organisation's review model");
    return { review: use.kind === "ready" ? use.provider : null, protection };
  }

  /**
   * The review area (ADR 0482): raw passages wait for their analysis seven days at most. Then they
   * are deleted and the document is asked for again on its source's next sync.
   */
  private async sweepReviewArea(): Promise<void> {
    // Runs as the table owner, like the claim: every organisation's documents.
    const expired = await this.deps.sql<{ id: string }[]>`
      update knowledge_documents set status = 'skipped', status_reason = 'review_expired', etag = '', content_hash = null,
        stored_bytes = 0, updated_at = now()
      where id in (
        select id from knowledge_documents
        where status = 'pending' and stored_at < now() - make_interval(days => ${REVIEW_AREA_DAYS})
        limit 200 for update skip locked
      )
      returning id
    `;
    for (const d of expired) await this.deps.sql`delete from knowledge_document_chunks where document_id = ${d.id}`;
  }

  private async store(
    doc: Claimed,
    o: {
      a: Analysis;
      model: string;
      input: { title: string; path: string; contentHash: string | null; handling: Handling };
      removed: PeopleRemoved | null;
      described: StructureOutcome | null;
      cleaner: PeopleRemover;
      protection: boolean;
      /** The value and sensitivity reasons, cleaned before a structure pass learnt more names. */
      reasons: { training: string; sensitivity: string };
    },
  ): Promise<"about_people" | "kept" | "stale"> {
    const { a, model, input, removed, described, cleaner, protection } = o;
    const { sql, keyring } = this.deps;
    return withTenant(sql, { tenantId: doc.tenantId }, async (tx) => {
      const [d] = await tx<
        {
          restricted: boolean | null;
          accessKnown: boolean;
          decision: "release" | "exclude" | null;
          instructionsSuspected: boolean;
          contentHash: string | null;
          handling: Handling;
        }[]
      >`
        select restricted, access_known, decision, instructions_suspected, content_hash, handling from knowledge_documents where id = ${doc.id} for update
      `;
      // New content came in while it was read: that is analysed next, this reading is stale. So is one
      // an administrator chose to skip meanwhile (ADR 0494), and one whose handling changed.
      if (!d || d.contentHash !== input.contentHash || d.handling !== input.handling) return "stale";
      // The intake's check or the model's reading: either sends it to a person (ADR 0395).
      const instructions = d.instructionsSuspected || a.instructions;
      const s = settle(a, removed, described, {
        ...d,
        instructions,
        protection,
        anyway: processedAnyway(input.handling),
      });
      // What the model wrote from the start of the text loses the same people as the passages.
      const clean = (t: string) => (removed ? removed.remover.text(t) : cleaner.text(t));
      const summaryText = s.leftOut ? null : s.structure ? s.structure.summary : clean(a.summary);
      const summary = summaryText === null ? null : await keyring.encrypt(tx, doc.tenantId, F_SUMMARY, summaryText);
      const aboutPeople = a.people === "about_people";
      const reasons = await keyring.encrypt(
        tx,
        doc.tenantId,
        F_REASONS,
        JSON.stringify({
          training: s.structure ? o.reasons.training : clean(a.trainingReason),
          sensitivity: aboutPeople ? "" : s.structure ? o.reasons.sensitivity : clean(a.sensitivityReason),
        }),
      );
      const redactions = removed ? { ...removed.counts, partial: s.peoplePartial } : null;
      // Learners, search and courses see the title without its people; administrators see the source's.
      const cleanTitle = s.structure ? s.structure.title : differs(clean(input.title), input.title);
      await tx`
        update knowledge_documents set status = ${s.status}, status_reason = ${s.reason}, instructions_suspected = ${instructions},
          summary = ${summary}, reasons = ${reasons}, doc_type = ${a.docType satisfies KnowledgeDocType}, training_value = ${a.trainingValue},
          sensitivity = ${s.sensitivity}, personal_data = ${s.leftOut}, department = ${a.department},
          people = ${a.people}, people_certain = ${a.peopleCertain}, special_categories = ${a.specialCategories},
          people_use = ${aboutPeople ? a.peopleUse : null}, redactions = ${redactions ? tx.json(redactions) : null},
          clean_title = ${cleanTitle}, clean_path = ${differs(clean(input.path), input.path)},
          -- Version and validity as read: a proposal, unless a person confirmed them for this content (ADR 0512).
          valid_from = case when ${confirmedSql(tx, "knowledge_documents")} then valid_from else ${isoDate(a.validFrom)}::date end,
          valid_until = case when ${confirmedSql(tx, "knowledge_documents")} then valid_until else ${isoDate(a.validUntil)}::date end,
          doc_version = case when ${confirmedSql(tx, "knowledge_documents")} then doc_version else ${a.version} end,
          language = ${a.language.slice(0, 16)},
          analysis_model = ${model}, analysed_at = now(), attempts = 0, locked_until = null, stage = null, updated_at = now(),
          -- Left out by the rules: not analysed again until an administrator chooses otherwise (ADR 0494).
          handling = case when ${s.leftOut} and handling = 'auto' then 'skip' else handling end
        where id = ${doc.id}
      `;
      if (s.leftOut) await tx`delete from knowledge_document_topics where document_id = ${doc.id}`;
      else await linkTopics(tx, doc.tenantId, doc.id, a.topics);
      await this.proposeTopics(tx, doc);
      return s.leftOut ? "about_people" : "kept";
    });
  }

  /**
   * The names the local finder sees in the title, the path and the excerpt, learnt before the
   * analysis reads them (ADR 0479). Without the finder only patterns go (e-mail, phone, IBAN ...).
   */
  private async preClean(
    doc: Claimed,
    input: { title: string; path: string; outline: string[]; excerpt: string },
  ): Promise<PeopleRemover> {
    const cleaner = new PeopleRemover();
    if (this.deps.names) {
      const text = [input.title, input.path, ...input.outline, input.excerpt].join("\n");
      await findLocally(this.deps, { language: null, documentId: doc.id }, [{ heading: "", text }], cleaner);
    }
    return cleaner;
  }

  /** Keeps the analysis' lease while a long document is read for its people. */
  private async renew(doc: Claimed): Promise<void> {
    await withTenant(
      this.deps.sql,
      { tenantId: doc.tenantId },
      (tx) => tx`update knowledge_documents set locked_until = now() + ${LEASE}::interval where id = ${doc.id}`,
    );
  }

  /** The passages of a document left out for being about people, deleted in blocks. */
  private async dropPassages(doc: Claimed): Promise<void> {
    for (;;) {
      const gone = await withTenant(
        this.deps.sql,
        { tenantId: doc.tenantId },
        (tx) => tx`
          delete from knowledge_document_chunks where id in (
            select id from knowledge_document_chunks where document_id = ${doc.id} limit ${PAGE * 10}
          )
        `,
      );
      if (gone.count < PAGE * 10) return;
    }
  }

  /** The first documents are through: propose a topic structure once, for administrators to confirm. */
  private async proposeTopics(tx: Tx, doc: Claimed): Promise<void> {
    const [state] = await tx<{ pending: boolean; proposedBefore: boolean; confirmed: boolean }[]>`
      select exists (select 1 from knowledge_documents where status in ('pending', 'processing') and id <> ${doc.id}) as pending,
        exists (select 1 from knowledge_jobs where kind = 'taxonomy') as proposed_before,
        exists (select 1 from knowledge_topics where status = 'confirmed') as confirmed
    `;
    if (!state!.pending && !state!.proposedBefore && !state!.confirmed)
      await enqueueJob(tx, doc.tenantId, "taxonomy", null);
  }

  /** Passages stored before the language was known get its stemming now, a block at a time. */
  private async relanguage(doc: Claimed, language: string): Promise<void> {
    const lang = textSearchConfig(language);
    for (;;) {
      const done = await withTenant(this.deps.sql, { tenantId: doc.tenantId }, async (tx) => {
        const stale = await tx<{ id: string; heading: string; text: string }[]>`
          select id, heading, text from knowledge_document_chunks
          where document_id = ${doc.id} and lang <> ${lang}::regconfig order by seq limit ${PAGE}
        `;
        const rows = [];
        for (const c of stale)
          rows.push({
            id: c.id,
            plain: `${c.heading} ${await this.deps.keyring.decrypt(tx, doc.tenantId, F_TEXT, c.text)}`,
          });
        if (rows.length)
          await tx`
            update knowledge_document_chunks k set lang = ${lang}::regconfig, tsv = to_tsvector(${lang}::regconfig, x.plain)
            from jsonb_to_recordset(${tx.json(rows as unknown as postgres.JSONValue)}) as x(id bigint, plain text) where k.id = x.id
          `;
        return stale.length;
      });
      if (done < PAGE) return;
    }
  }

  private async fail(doc: Claimed, err: unknown): Promise<void> {
    const { sql, log } = this.deps;
    // Over budget: wait for the organisation's tomorrow without counting it as an attempt, and say why.
    if (err instanceof HttpError && err.code === "budget_exhausted") {
      const tomorrow = await nextTenantDay(sql, doc.tenantId);
      await withTenant(
        sql,
        { tenantId: doc.tenantId },
        (tx) => tx`
        update knowledge_documents set attempts = greatest(attempts - 1, 0), locked_until = null, status_reason = 'budget_exhausted',
          run_after = ${tomorrow}, updated_at = now()
        where id = ${doc.id}
      `,
      );
      return;
    }
    // No language model connected, or the review model it needs isn't there: wait without counting it as an attempt, and say why.
    if (err instanceof HttpError && WAITING.has(err.code)) {
      await withTenant(
        sql,
        { tenantId: doc.tenantId },
        (tx) => tx`
        update knowledge_documents set attempts = greatest(attempts - 1, 0), locked_until = null, status_reason = ${err.code},
          run_after = now() + interval '15 minutes', updated_at = now()
        where id = ${doc.id}
      `,
      );
      return;
    }
    const final =
      err instanceof RefusalError ||
      doc.attempts >= MAX_ATTEMPTS ||
      (err instanceof InvalidOutputError && doc.attempts >= 3);
    if (!final) log.warn({ err, documentId: doc.id }, "knowledge analysis failed; trying again later");
    else log.error({ err, documentId: doc.id }, "knowledge analysis failed for good");
    const timeout = timedOut(err);
    const reason =
      err instanceof RefusalError
        ? "refused"
        : err instanceof InvalidOutputError
          ? "bad_analysis"
          : timeout
            ? "analysis_timeout"
            : "analysis_failed";
    // A try that comes again says so, so a waiting document is never silent about why it waits.
    const retrying = timeout ? "analysis_timeout_retrying" : "analysis_retrying";
    await withTenant(sql, { tenantId: doc.tenantId }, (tx) =>
      final
        ? tx`update knowledge_documents set status = 'failed', status_reason = ${reason}, locked_until = null, updated_at = now() where id = ${doc.id}`
        : tx`update knowledge_documents set status_reason = ${retrying}, locked_until = null, run_after = now() + make_interval(secs => ${Math.min(1800, 60 * 2 ** doc.attempts)}), updated_at = now() where id = ${doc.id}`,
    );
  }
}
