/**
 * What the parts of the learning-package runtime share: the stored rows, the LRS credential, the statement schema and
 * the small helpers that name actors, activities and package files. It imports none of the parts.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { ObjectStore } from "../../storage/store.js";
import type { externalContext } from "./access.js";
import type { PackageManifest, Unit } from "./packages.js";

/** The route parameter of a learning object's package routes. */
export const Id = z.object({ id: z.uuid() });
/** A fresh unguessable token for the LRS credential, the fetch ticket and the launch key. */
export const random = () => randomBytes(32).toString("base64url");
/** The prefix of the ADL verbs, which cmi5 names its defined verbs with. */
export const VERB = "http://adlnet.gov/expapi/verbs/";
/** The prefix of the cmi5 context extensions in the launched statement. */
export const EXT = "https://w3id.org/xapi/cmi5/context/extensions/";
/** The actor's name under one key: a keyed hash, so the package never learns who it is. */
const actorName = (key: string, tenantId: string, userId: string, packageId: string) =>
  createHmac("sha256", key)
    .update("standard:" + tenantId + ":" + userId + ":" + packageId)
    .digest("hex");
/** The xAPI actor of a person in one package, named with the xAPI actor key (ADR 0619). */
export const actorOf = (config: Config, tenantId: string, userId: string, packageId: string) => ({
  objectType: "Agent",
  account: {
    homePage: config.cell.apiUrl,
    name: actorName(config.keys.xapiActor.key, tenantId, userId, packageId),
  },
});
/** The names the person's actor may carry: the current one, and while the switch's overlap lasts the old one (ADR 0619). */
export const actorNamesOf = (config: Config, tenantId: string, userId: string, packageId: string) =>
  config.keys.xapiActor.accepted().map((key) => actorName(key, tenantId, userId, packageId));
/** The object store key of one file of an imported package. */
export const fileKey = (tenantId: string, packageId: string, path: string) =>
  `learning-packages/${tenantId}/${packageId}/${Buffer.from(path).toString("base64url")}`;
/** An imported package as the runtime reads it. */
export type Package = { id: string; learningObjectId: string; manifest: PackageManifest };
/** A person's registration in a package for one course version, with the progress per unit. */
export type Registration = {
  id: string;
  userId: string;
  packageId: string;
  courseVersionId: string;
  progress: Record<string, { completed?: boolean; passed?: boolean }>;
  completedAt: Date | null;
  createdAt: Date;
};
/** One launch of a unit, with the defined verbs and the last timestamp it reported. */
export type Session = {
  id: string;
  registrationId: string;
  unitId: string;
  initializedAt: Date | null;
  terminatedAt: Date | null;
  abandonedAt: Date | null;
  verbs: string[];
  lastTimestamp: Date | null;
  createdAt: Date;
};
/** What an LRS token in Redis stands for: the person and the session it reports for. */
export type Credential = { tenantId: string; user: Claims; sessionId: string };
/** The activity ID of a unit: a stable URN for cmi5 AUs, the unit's own ID otherwise. */
export const activity = (pkg: Package, u: Unit) =>
  pkg.manifest.kind === "cmi5"
    ? "urn:academy:au:" + pkg.id + ":" + createHash("sha256").update(u.id).digest("hex").slice(0, 32)
    : u.id;
/** Whether a unit's progress meets its moveOn criterion. */
export const satisfied = (u: Unit, p: { completed?: boolean; passed?: boolean } = {}) =>
  u.moveOn === "NotApplicable" ||
  (u.moveOn === "Completed" && p.completed) ||
  (u.moveOn === "Passed" && p.passed) ||
  (u.moveOn === "CompletedAndPassed" && p.completed && p.passed) ||
  (u.moveOn === "CompletedOrPassed" && (p.completed || p.passed));
/** The xAPI statement a package may send; unknown properties pass through and are stored as sent. */
export const Statement = z
  .object({
    id: z.uuid().optional(),
    actor: z
      .object({
        objectType: z.literal("Agent").optional(),
        account: z.object({ homePage: z.string(), name: z.string() }).strict(),
        name: z.string().optional(),
      })
      .strict(),
    verb: z.object({ id: z.url() }).passthrough(),
    object: z.object({ id: z.url(), objectType: z.literal("Activity").optional() }).passthrough(),
    context: z
      .object({
        registration: z.uuid().optional(),
        extensions: z.record(z.string(), z.unknown()).optional(),
        contextActivities: z
          .object({
            category: z.array(z.object({ id: z.string() }).passthrough()).optional(),
            grouping: z.array(z.object({ id: z.string() }).passthrough()).optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    result: z
      .object({
        completion: z.boolean().optional(),
        success: z.boolean().optional(),
        duration: z
          .string()
          .regex(/^P(?=.+)(?:\d+(?:\.\d+)?D)?(?:T(?=.+)(?:\d+(?:\.\d+)?H)?(?:\d+(?:\.\d+)?M)?(?:\d+(?:\.\d+)?S)?)?$/)
          .optional(),
        score: z
          .object({
            scaled: z.number().min(-1).max(1).optional(),
            raw: z.number().optional(),
            min: z.number().optional(),
            max: z.number().optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    timestamp: z.iso.datetime({ offset: true }).optional(),
  })
  .passthrough();
/** A statement as the schema parsed it. */
export type StatementInput = z.infer<typeof Statement>;
/** The 400 answer of a statement or state request the LRS refuses. */
export const invalid = (message: string) => new HttpError(400, "standard_statement", message);

/** The lesson context externalContext finds for an external learning object. */
export type ExternalContext = Awaited<ReturnType<typeof externalContext>>;
/** What the completion check reads: the transaction, the registration and package, and the reporting session. */
export type CompletionInput = {
  tx: Tx;
  tenantId: string;
  r: Registration;
  p: Package;
  user: Claims;
  ctx: ExternalContext;
  session: Session;
};
/**
 * What every part of the runtime routes works with, built once per registration of the routes. The completion check
 * comes in from the routes file, which alone may import the learning area's completion.
 */
export type RuntimeDeps = {
  sql: Sql;
  redis: Redis;
  store: ObjectStore;
  config: Config;
  base: string;
  endpoint: string;
  checkCompletion: (input: CompletionInput) => Promise<void>;
};
