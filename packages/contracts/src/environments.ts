import { z } from "zod";
import { labLanguages } from "./collab";

/**
 * Lab environments (ADR 0183): what a course's code runs in. A base image per toolchain, building
 * blocks switched on or off (databases, tools, extensions), a resource class, a preview and the
 * actions and tests. Same choice, same image. Keys are English and never translated; titles shown
 * to people come from the platform's languages.
 */

/** The language of an environment's base: a sandbox language, or the workplace lab (ADR 0549), which runs only as a session. */
export type EnvLanguage = (typeof labLanguages)[number] | "workplace";

export const envResourceClasses = ["S", "M", "L"] as const;
export type EnvResourceClass = (typeof envResourceClasses)[number];
/** none: output only; web-http: a server per request (PHP); web-dev: a development server with WebSockets; static: built files; terminal: the console. */
export const envPreviewKinds = ["none", "web-http", "web-dev", "static", "terminal"] as const;
export type EnvPreviewKind = (typeof envPreviewKinds)[number];
export const envTestAdapters = ["io", "http", "unit-junit", "browser-e2e", "static"] as const;
export type EnvTestAdapter = (typeof envTestAdapters)[number];
/** batch: runs only (exercises); session: a session on demand (projects). */
export const envLifecycles = ["batch", "session"] as const;
export const envBlockKinds = ["service", "tool", "extension"] as const;
export const envImageStatuses = ["pending", "building", "ready", "failed"] as const;

export const EnvKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "lower-case letters, digits and hyphens, at most 60");
/** A base image's or building block's key in the catalogue: versions may carry dots (php-8.4). */
export const EnvCatalogKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9.-]{0,59}$/, "lower-case letters, digits, dots and hyphens, at most 60");
/** An action's key: English, fixed; the button's label is translated by the platform. */
export const EnvActionKey = z.string().regex(/^[a-z][a-z0-9-]{0,29}$/);

export const EnvSpec = z.object({
  /** The base image's key, e.g. php-8.4. */
  base: EnvCatalogKey,
  /** Building blocks switched on, by key. */
  blocks: z.array(EnvCatalogKey).max(30).default([]),
  resources: z.enum(envResourceClasses).default("M"),
  lifecycle: z.enum(envLifecycles).default("session"),
  preview: z.object({ kind: z.enum(envPreviewKinds), port: z.number().int().min(1024).max(65535).optional() }),
  /** Commands behind the buttons (start, test, build …); the base's defaults when left out. */
  actions: z.record(EnvActionKey, z.string().min(1).max(500)).optional(),
  tests: z.array(z.enum(envTestAdapters)).max(envTestAdapters.length).default([]),
});
export type EnvSpec = z.infer<typeof EnvSpec>;

export const CreateEnvironmentRequest = z.object({
  key: EnvKey,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(""),
  /** A template others start from, or one course's own environment. */
  template: z.boolean().default(false),
  spec: EnvSpec,
});
export const UpdateEnvironmentRequest = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  template: z.boolean().optional(),
});
/** A changed environment is a new version; earlier ones stay as they were for whoever pinned them. */
export const NewEnvironmentVersionRequest = z.object({ spec: EnvSpec });
export const ResolveEnvironmentRequest = z.object({ spec: EnvSpec });

/** What an organisation allows its trainers to compose (ADR 0198): building blocks and resource classes, null for all. */
export const OrgEnvironmentSettings = z.object({
  blocks: z.array(EnvCatalogKey).max(100).nullable(),
  resources: z.array(z.enum(envResourceClasses)).max(envResourceClasses.length).nullable(),
});
export type OrgEnvironmentSettings = z.infer<typeof OrgEnvironmentSettings>;

/** An organisation's environments: its own, and the templates (the platform's and its own) to start from. */
export interface OrgEnvironmentsView {
  environments: EnvironmentView[];
  templates: EnvironmentView[];
  settings: OrgEnvironmentSettings;
}

export interface EnvBaseView {
  key: string;
  title: string;
  language: EnvLanguage;
  version: string;
  preview: { kind: EnvPreviewKind; port?: number };
  actions: Record<string, string>;
  tests: EnvTestAdapter[];
  editor: string[];
  /**
   * The model bridge (ADR 0548): its sessions reach the course's model at http://127.0.0.1:8088/v1 (OpenAI
   * dialect) while they keep running without network. Only nodes of protocol 2 or later run them.
   */
  modelBridge?: boolean;
}

export interface EnvBlockView {
  key: string;
  title: string;
  kind: (typeof envBlockKinds)[number];
  /** Base images it works with. */
  bases: string[];
  /** Blocks it can't be combined with (two databases on one port, say). */
  conflicts: string[];
  /** Extra places it takes on top of the resource class (a database server). */
  memoryMb: number;
}

export interface EnvCatalogView {
  bases: EnvBaseView[];
  blocks: EnvBlockView[];
  resources: { key: EnvResourceClass; cpus: number; memoryMb: number; diskMb: number; places: number }[];
}

/** What an environment's choice turns into: the description, the image's recipe and its name. */
export interface EnvResolution {
  /** sha256 of the recipe and the platform's part of the description: same choice, same hash. */
  hash: string;
  image: string;
  devcontainer: Record<string, unknown>;
  dockerfile: string;
  /** Memory a session needs, with the blocks' services. */
  memoryMb: number;
  places: number;
  /** What the smoke test runs in the new image before anything may use it. */
  smoke: string[];
}

export interface EnvVersionView {
  id: string;
  version: number;
  spec: EnvSpec;
  resolution: EnvResolution;
  imageStatus: (typeof envImageStatuses)[number];
  imageError: string | null;
  builtAt: string | null;
  createdAt: string;
}

export interface EnvironmentView {
  id: string;
  /** null: the platform's own, offered to every organisation. */
  tenantId: string | null;
  key: string;
  title: string;
  description: string;
  template: boolean;
  latest: EnvVersionView;
  versions: number;
  updatedAt: string;
}

/** An environment a new lab project can be made in (the platform's templates whose image is built). */
export interface EnvTemplateSummary {
  id: string;
  key: string;
  title: string;
  description: string;
  base: string;
  language: EnvLanguage;
  places: number;
}
