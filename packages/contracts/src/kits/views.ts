/** What the store shows of topics, blocks, versions, projects and compositions. */
import { labLanguages } from "../collab";
import {
  KitAuthor,
  KitBlockRole,
  KitCheckKind,
  KitLabEnvironment,
  KitLanguage,
  KitLevel,
  KitPart,
  KitProjectGap,
  KitVariant,
  KitVersionGap,
  KitVersionStatus,
  KitWorkPath,
} from "./base";
import { KitBlockBody, KitProjectLesson, KitProjectPath, KitTest } from "./blocks";
import type { KitPlanSummary } from "./planning";

// ── Views ──

// The checks and the check list are in ../kit-checks (exported from the index): types only here, so no import cycle.
import type { KitChecklist, KitCheckView, KitUnitResultView } from "../kit-checks";

export interface KitCompetencyView {
  id: string;
  key: string;
  title: string;
  observable: string;
  level: KitLevel;
  mandatory: boolean;
  evidence: string;
  requires: string[];
  /** Keys of the blocks teaching it. */
  taughtBy: string[];
}

export interface KitVersionSummary {
  id: string;
  contentVersion: number;
  runtimeVersion: string | null;
  language: KitLanguage;
  variant: KitVariant;
  basedOn: string | null;
  status: KitVersionStatus;
  gaps: KitVersionGap[];
  /** Pinned compositions using it. */
  usedBy: number;
  createdAt: string;
  approvedAt: string | null;
}

export interface KitVersionView extends KitVersionSummary {
  blockId: string;
  blockKey: string;
  topicId: string;
  author: KitAuthor | null;
  body: KitBlockBody;
  checks: Partial<Record<KitCheckKind, KitCheckView>>;
  approvedBy: string | null;
  blockedAt: string | null;
  blockedReason: string | null;
  updatedAt: string;
  /** The version's revision: its last change to the microsecond; an agent sends it back as If-Match (ADR 0530 part 3). */
  revision: string;
  /** What it lost against the approved version it would replace (ADR 0406); empty when it holds up or there is none. */
  lostAgainstApproved: string[];
  /** Why a person took it although it was thinner than the approved one. */
  thinnerAccepted: string | null;
  /** The sources it rested on when it was approved, with their content hash then, and the model that wrote it. */
  approvalSources: { url: string; hash: string | null }[] | null;
  /** The check list it was written to (ADR 0505); null before, and for translations and variants. */
  checklist: KitChecklist | null;
  /** Every unit's review results, newest first (ADR 0505 part 3). */
  unitResults: KitUnitResultView[];
}

export interface KitBlockView {
  id: string;
  key: string;
  title: string;
  minutes: number;
  /** What it covers and how it is practised, from the plan. */
  brief: string;
  competencies: { key: string; role: KitBlockRole }[];
  /** Newest content version first. */
  versions: KitVersionSummary[];
}

export interface KitModuleView {
  id: string;
  key: string;
  title: string;
  goal: string;
  blocks: string[];
  finalTask: { title: string; task: string; tests: KitTest[] };
  position: number;
  /** Blocks coming before what they need: the block and the competencies taught only later (or nowhere in the module, nor in an earlier module). */
  orderGaps: { block: string; missing: string[] }[];
}

export interface KitProjectSummary {
  id: string;
  key: string;
  title: string;
  status: "draft" | "approved";
  milestones: number;
  updatedAt: string;
}

export interface KitProjectView extends KitProjectSummary {
  summary: string;
  spec: string;
  authors: { code?: KitAuthor; tests?: KitAuthor };
  milestoneList: {
    key: string;
    title: string;
    goal: string;
    competencies: string[];
    tests: KitTest[];
    lesson: KitProjectLesson | null;
    reference: Record<string, string> | null;
  }[];
  /** The path it was planned on (ADR 0196). */
  path: KitProjectPath | null;
  gaps: KitProjectGap[];
  approvedAt: string | null;
  compositions: { id: string; number: number; status: "current" | "superseded"; createdAt: string }[];
}

export interface KitTopicSummary {
  id: string;
  key: string;
  title: string;
  workPath: KitWorkPath;
  language: KitLanguage;
  labLanguage: (typeof labLanguages)[number] | null;
  runtimeVersion: string | null;
  /** A language topic (ADR 0204): the language taught and its level. */
  targetLanguage: string | null;
  cefr: string | null;
  competencies: number;
  blocks: number;
  approvedBlocks: number;
  /** Archived (ADR 0226): out of the list, kept as it is. */
  archivedAt: string | null;
  updatedAt: string;
  /** The topic's revision: its last change to the microsecond; an agent sends it back as If-Match (ADR 0530 part 3). */
  revision: string;
}

export interface KitTopicView extends KitTopicSummary {
  description: string;
  /** Where its exercises and project run; compositions pin the version they were made with. */
  labEnvironment: KitLabEnvironment | null;
  /** The plan the topic was built from (ADR 0185). */
  plan: KitPlanSummary | null;
  competencyList: KitCompetencyView[];
  blockList: KitBlockView[];
  modules: KitModuleView[];
  projects: KitProjectSummary[];
}

export interface KitCompositionItemView {
  position: number;
  part: KitPart;
  module: string | null;
  block: {
    key: string;
    versionId: string;
    contentVersion: number;
    language: KitLanguage;
    variant: KitVariant;
    status: KitVersionStatus;
  } | null;
  milestone: {
    key: string;
    title: string;
    goal: string;
    competencies: string[];
    tests: KitTest[];
    lesson: KitProjectLesson | null;
  } | null;
}

export interface KitCompositionView {
  id: string;
  projectId: string;
  number: number;
  status: "current" | "superseded";
  /** The language it was composed in (ADR 0248). */
  language: KitLanguage;
  /** The modules it uses, with name and goal in its language. */
  modules: { key: string; title: string; goal: string }[];
  runtimeVersion: string | null;
  /** The lab environment version the course was composed with. */
  labEnvironment: { versionId: string; key: string; version: number } | null;
  items: KitCompositionItemView[];
  /** Mandatory competencies no block of it teaches and no milestone brings in. */
  uncovered: string[];
  /** Pinned versions blocked since: the course needs a new composition. */
  blocked: string[];
  createdAt: string;
}
