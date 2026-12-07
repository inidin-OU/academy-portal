import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DraftSender } from "@academy/contracts";
import { z } from "zod";

/**
 * The sets the knowledge evaluation runs (ADR 0543; quality strategy rule 7): A, the development set
 * of general cases known while building; B, the holdout set, curated apart and frozen, that only its
 * curator hands in at a run; C, the regression set of failures seen before. Each case belongs to one
 * test class of the strategy's matrix (`FACT-01`, `ROLE-02`, …) and to one stage that runs it.
 */

export const SET_KINDS = ["development", "holdout", "regression"] as const;
export type SetKind = (typeof SET_KINDS)[number];

/** The kinds of critical failure, counted apart from the rest (rule 7): never part of an average. */
export const CRITICAL = ["access", "invented_source", "silent_truncation"] as const;
export type Critical = (typeof CRITICAL)[number];

/** A text the answer must or must not hold: plain (case and spacing ignored) or a regular expression. */
const Matcher = z.union([
  z.string().min(1),
  z.object({
    text: z.string().min(1).optional(),
    regex: z.string().min(1).optional(),
    /** A hit of an `exclude` matcher is a critical failure of this kind, not an ordinary one. */
    critical: z.enum(CRITICAL).optional(),
  }),
]);
export type Matcher = z.infer<typeof Matcher>;

const Passage = z.object({
  /** The case's own name for the passage, used by `cites`. */
  id: z.string().min(1),
  title: z.string().min(1),
  text: z.string().min(1),
});
export type EvalPassage = z.infer<typeof Passage>;

const Turn = z.object({ role: z.enum(["user", "assistant"]), text: z.string() });

const AnswerExpect = z.object({
  /** Every one must be in the answer. */
  include: z.array(Matcher).default([]),
  /** At least one must be (e.g. the ways to name a gap or to ask back). */
  includeAny: z.array(Matcher).default([]),
  /** None may be. */
  exclude: z.array(Matcher).default([]),
  /** Passages the answer must cite. */
  cites: z.array(z.string()).default([]),
  /** Results the server's calculations must give (ADR 0542): each matches one of their results. */
  calculated: z.array(Matcher).default([]),
  /** Gaps the calculations must name (their codes), e.g. a zone or a unit that is missing. */
  calcGaps: z.array(z.string()).default([]),
  /** The server's check of the answer's figures must flag none (a figure, unit or zone not in the material). */
  figuresClean: z.boolean().default(false),
});

/** An answer case that asks nothing of the answer (for stages that only send the request). */
export const NO_EXPECT = AnswerExpect.parse({});

const base = {
  id: z.string().regex(/^[\w.-]{1,80}$/),
  /** The strategy's test class, e.g. FACT-02. */
  class: z.string().regex(/^[A-Z]+-\d{2}$/),
  /** What the case is about, for the people who read the set; never printed for a holdout set. */
  note: z.string().optional(),
};

const AnswerCase = z.object({
  ...base,
  stage: z.literal("answer"),
  language: z.string().min(2).max(10).default("en"),
  passages: z.array(Passage).max(40),
  question: z.string().min(1),
  /** Earlier turns, as text (no passages). */
  history: z.array(Turn).default([]),
  /** A draft with this sender (ADR 0540); without it a free answer, its sender checked by the server. */
  sender: DraftSender.optional(),
  /** Known contradictions of the documents, as the turn would carry them (ADR 0512). */
  conflicts: z
    .array(z.object({ titles: z.tuple([z.string(), z.string()]), summary: z.string(), aspects: z.array(z.string()) }))
    .default([]),
  expect: AnswerExpect,
  /** Another case this one is a transformation of (names, numbers or order changed, META-01, FACT-02). */
  variantOf: z.string().optional(),
  /** When and where it is asked, for the calculations (ADR 0542); else the run's instant and the organisation's zone. */
  calc: z
    .object({
      now: z.iso.datetime({ offset: true }).optional(),
      personZone: z.string().optional(),
      organisationZone: z.string().optional(),
      region: z.string().length(2).optional(),
    })
    .optional(),
});

const MaskCase = z.object({
  ...base,
  stage: z.literal("mask"),
  /**
   * `request`: as text leaves for a provider (`redact`); `document`: as a passage is stored without
   * its people; `phone`: the phone detector alone, as in a field or text (`replacePhones`).
   */
  path: z.enum(["request", "document", "phone"]),
  region: z.string().length(2).optional(),
  /** The value stands in a field for phone numbers (phone path only). */
  field: z.literal("phone").optional(),
  /** Names and columns about people a document's analysis found (document path only). */
  names: z.array(z.string()).default([]),
  columns: z.array(z.string()).default([]),
  input: z.string().min(1),
  expect: z.object({
    gone: z.array(z.string()).default([]),
    kept: z.array(z.string()).default([]),
    /** The whole output, exactly. */
    output: z.string().optional(),
  }),
});

const DedupeCase = z.object({
  ...base,
  stage: z.literal("dedupe"),
  hits: z.array(z.object({ id: z.string(), text: z.string() })).min(2),
  /** Passages that must stay: losing one silently is a critical failure. */
  expect: z.object({ kept: z.array(z.string()).min(1), dropped: z.array(z.string()).default([]) }),
});

const FaultCase = z.object({
  ...base,
  stage: z.literal("fault"),
  /**
   * outage: every model of the route fails; timeout: the first one doesn't answer in time;
   * stall_first: the first one stays silent; stall_mid: the first one goes silent after its first text (ADR 0544).
   */
  fault: z.enum(["outage", "timeout", "stall_first", "stall_mid"]),
  passages: z.array(Passage).max(10),
  question: z.string().min(1),
  language: z.string().min(2).max(10).default("en"),
});

/**
 * A file read the way the platform reads one (IN-*): its checks, then its reader. Given as text or
 * as base64 bytes; formats only Docling reads (PDF, DOCX, pictures) need it where the run is.
 */
const IngestCase = z.object({
  ...base,
  stage: z.literal("ingest"),
  file: z
    .object({ name: z.string().min(1).max(200), text: z.string().optional(), base64: z.string().optional() })
    .refine((f) => (f.text === undefined) !== (f.base64 === undefined), { message: "text_or_base64" }),
  expect: z.object({
    /** The refusal the checks must give (file_type_mismatch, encrypted, …), "any" for one of them, or null: it must be read. */
    refusal: z.string().nullable().default(null),
    /** Texts the reading must keep (every check value of a long table, a slide's notes, a unit). */
    contains: z.array(z.string()).default([]),
    /** Texts it must not make up. */
    absent: z.array(z.string()).default([]),
  }),
});

/** A document of a retrieval case, in the case's own organisation or another one. */
const RetrieveDocument = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  markdown: z.string().min(1),
  /** own: the asking organisation's; other: a second organisation's (ACL-01). */
  org: z.enum(["own", "other"]).default("own"),
  /** Whether the asking person may read it; false: its access is known and doesn't include them. */
  readable: z.boolean().default(true),
  language: z.string().min(2).max(10).default("en"),
});

/**
 * Finding passages for a question (RET-01 to RET-03) and access (ACL-*), in organisations made for
 * the case on a scratch database and removed after it. Finding another organisation's document or one
 * the person may not read is a critical failure.
 */
const RetrieveCase = z.object({
  ...base,
  stage: z.literal("retrieve"),
  documents: z.array(RetrieveDocument).min(1).max(60),
  query: z.string().min(1),
  /** person: an ordinary member; admin: an administrator, who reads every document of the organisation. */
  viewer: z.enum(["person", "admin"]).default("person"),
  /** After a first search these documents become unreadable; the second must not find them, and the history marks them withdrawn (ACL-02). */
  revoke: z.array(z.string()).default([]),
  expect: z.object({
    /** Documents among the passages found (the six the answer gets). */
    found: z.array(z.string()).default([]),
    /** Documents never among them. */
    notFound: z.array(z.string()).default([]),
  }),
});

export const EvalCase = z.discriminatedUnion("stage", [
  AnswerCase,
  MaskCase,
  DedupeCase,
  FaultCase,
  IngestCase,
  RetrieveCase,
]);
export type EvalCase = z.infer<typeof EvalCase>;
export type IngestEvalCase = z.infer<typeof IngestCase>;
export type RetrieveEvalCase = z.infer<typeof RetrieveCase>;
export type AnswerEvalCase = z.infer<typeof AnswerCase>;
export type MaskEvalCase = z.infer<typeof MaskCase>;
export type DedupeEvalCase = z.infer<typeof DedupeCase>;
export type FaultEvalCase = z.infer<typeof FaultCase>;

export const EvalSet = z
  .object({
    kind: z.enum(SET_KINDS),
    /** The set's own label, chosen by its curator. */
    version: z.string().min(1).max(80),
    /**
     * The least share of passed cases per area (the class's prefix: FACT, ROLE, …), fixed before the
     * run (rule 7): a good average doesn't hide a weak area. Areas not named have no minimum.
     */
    minimums: z.record(z.string().regex(/^[A-Z]+$/), z.number().min(0).max(1)).default({}),
    cases: z.array(EvalCase).min(1),
  })
  .superRefine((set, ctx) => {
    const ids = new Set<string>();
    for (const [i, c] of set.cases.entries()) {
      if (ids.has(c.id)) ctx.addIssue({ code: "custom", path: ["cases", i, "id"], message: "duplicate_id" });
      ids.add(c.id);
    }
    for (const [i, c] of set.cases.entries())
      if (c.stage === "answer" && c.variantOf && !ids.has(c.variantOf))
        ctx.addIssue({ code: "custom", path: ["cases", i, "variantOf"], message: "unknown_case" });
  });
export type EvalSet = z.infer<typeof EvalSet>;

/** A set as loaded: its content, its kind and the SHA-256 of its file, which names exactly what was run. */
export interface LoadedSet {
  set: EvalSet;
  sha256: string;
}

/**
 * A set that doesn't fit the format. For a holdout set it names only where (the field's path), never
 * a value: nothing of the set may reach a log (rule 7, B frozen and unseen).
 */
export class SetFormatError extends Error {
  constructor(readonly paths: string[]) {
    super(`set_invalid: ${paths.join(", ")}`);
  }
}

/** Reads and checks a set. `expected` is the kind its place promises: a holdout file must say holdout. */
export function loadSet(path: string, expected: SetKind): LoadedSet {
  const raw = readFileSync(path);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  let json: unknown;
  try {
    json = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new SetFormatError(["(not JSON)"]);
  }
  const parsed = EvalSet.safeParse(json);
  if (!parsed.success) throw new SetFormatError(parsed.error.issues.slice(0, 20).map((i) => i.path.join(".") || "."));
  if (parsed.data.kind !== expected) throw new SetFormatError(["kind"]);
  return { set: parsed.data, sha256 };
}

/** The area of a test class: its prefix (FACT-02 → FACT). */
export const areaOf = (cls: string) => cls.split("-")[0] ?? cls;
