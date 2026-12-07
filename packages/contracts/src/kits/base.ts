/** Topic kits (ADR 0179): languages, keys and texts, topics and their competency graph. */
import { z } from "zod";
import { locales } from "../languages";
import { labLanguages } from "../collab";
import { text } from "./common";

/** A kit is written in any portal language. */
export const kitLanguages = locales;
export type KitLanguage = (typeof kitLanguages)[number];
export const kitLevels = ["beginner", "intermediate", "advanced", "expert"] as const;
export type KitLevel = (typeof kitLevels)[number];
/** What a block does for a competency: explains it, has it practised, or has it proven. */
export const kitBlockRoles = ["teaches", "practises", "proves"] as const;
export type KitBlockRole = (typeof kitBlockRoles)[number];
/** The base version, and its variants: shortened, more hands-on, translated. Each is checked on its own. */
export const kitVariants = ["base", "short", "practice", "translation"] as const;
export type KitVariant = (typeof kitVariants)[number];
export const kitVersionStatuses = ["draft", "approved", "blocked"] as const;
export type KitVersionStatus = (typeof kitVersionStatuses)[number];
/** Sentences that need evidence: versions, API behaviour, defaults, security rules, law. */
export const kitClaimKinds = ["version", "api", "default", "security", "law"] as const;
/** `originality`: the copy check against the pages the job read (ADR 0244). */
/**
 * How a topic gets its knowledge (ADR 0245): public (the platform's, by the register, nothing copied),
 * an organisation's internal course (its own material, quoting allowed), or an organisation's public
 * course (the platform's method).
 */
export const kitWorkPaths = ["public", "org_internal", "org_public"] as const;
export type KitWorkPath = (typeof kitWorkPaths)[number];
export const kitCheckKinds = ["execution", "review", "claims", "security", "originality", "units"] as const;
export type KitCheckKind = (typeof kitCheckKinds)[number];
export const kitParts = ["basics", "project", "closing", "elective"] as const;
export type KitPart = (typeof kitParts)[number];

/** Why a version can't be approved yet. */
export const kitVersionGaps = [
  "examples_not_run",
  "examples_failed",
  "review_missing",
  "review_same_provider",
  "review_failed",
  "claims_unproven",
  "security_unchecked",
  "copy_unchecked",
  "copy_found",
  "based_on_not_approved",
  /** Less than the approved version it would replace (ADR 0406): never worse than approved, unless a person takes it knowingly. */
  "thinner_than_approved",
  /** A unit of the check list it was written to is missing (ADR 0505). */
  "units_missing",
] as const;
export type KitVersionGap = (typeof kitVersionGaps)[number];
/** Why a project template can't be approved yet. */
export const kitProjectGaps = ["milestone_without_tests", "tests_author_unknown", "tests_same_provider"] as const;
export type KitProjectGap = (typeof kitProjectGaps)[number];

export const KitKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "lower-case letters, digits and hyphens, at most 60");
export const KitRuntime = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,3}){0,2}$/, "a version like 8.4");
/** Who wrote or checked something: a provider and its model (a person leaves it out). */
export const KitAuthor = z.object({ provider: text(200), model: text(200) });
export type KitAuthor = z.infer<typeof KitAuthor>;

// ── Topics and their competency graph ──

/**
 * A topic that teaches a language (ADR 0204): the language taught and its CEFR level; `language`
 * stays the one the blocks are written (explained) in. Null: not a language topic.
 */
export const KitTopicLanguage = z.object({
  targetLanguage: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .nullable()
    .default(null),
  cefr: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]).nullable().default(null),
});

export const CreateKitTopicRequest = z.object({
  key: KitKey,
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).default(""),
  /** The language base versions are written in. */
  language: z.enum(kitLanguages).default("de"),
  /** The code lab's language the examples run in; none for topics without code. */
  labLanguage: z.enum(labLanguages).nullable().default(null),
  /** The runtime new versions are written for, e.g. 8.4. */
  runtimeVersion: KitRuntime.nullable().default(null),
  ...KitTopicLanguage.shape,
  /** An organisation's topic: internal (default) or public by the platform's method; the platform's are always public (ADR 0245). */
  workPath: z.enum(["org_internal", "org_public"]).optional(),
});
export type CreateKitTopicRequest = z.infer<typeof CreateKitTopicRequest>;

export const UpdateKitTopicRequest = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  labLanguage: z.enum(labLanguages).nullable().optional(),
  runtimeVersion: KitRuntime.nullable().optional(),
  /** The platform lab environment the topic's exercises and project run in (ADR 0183); null takes it away. */
  labEnvironmentId: z.string().uuid().nullable().optional(),
  targetLanguage: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .nullable()
    .optional(),
  cefr: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]).nullable().optional(),
  /** Build the course only from the sources a person gave it (ADR 0230). */
  sourcesOnly: z.boolean().optional(),
});

/** The topic's lab environment as the topic shows it: the environment, its latest version and its image. */
export interface KitLabEnvironment {
  id: string;
  key: string;
  title: string;
  versionId: string;
  version: number;
  base: string;
  blocks: string[];
  imageStatus: "pending" | "building" | "ready" | "failed";
}

export const KitCompetencyInput = z.object({
  key: KitKey,
  title: text(160),
  /** What the person can do, so one can watch it: "implements a parameterised query and handles its errors". */
  observable: text(500),
  level: z.enum(kitLevels),
  mandatory: z.boolean().default(true),
  /** The proof the person gives (a task, a test), which counts the competency as reached. */
  evidence: text(1000),
  requires: z.array(KitKey).max(20).default([]),
});
export type KitCompetencyInput = z.infer<typeof KitCompetencyInput>;

/** The whole graph, replacing the stored one: keys stay stable, missing ones go (unless a block or milestone uses them). */
export const SaveKitCompetenciesRequest = z.object({ competencies: z.array(KitCompetencyInput).max(300) });
