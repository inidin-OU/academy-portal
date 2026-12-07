/** The fields and permissions the files tools share. */
import { z } from "zod";
import { translatableDocuments } from "@academy/contracts";

/**
 * Files (ADR 0175). A file goes in as Base64 in one input field (`fileBody`) and reaches
 * the route as its raw bytes; its name and type travel as the headers or query fields the route
 * reads. A file a route answers with comes back as an embedded resource (text as text, the rest as
 * Base64). Both ways stop at about 4 MB through an assistant. A bigger file goes up through an
 * upload link (create_upload_link, ADR 0504) when the agent runs commands on the person's computer,
 * else in the portal; bigger downloads are in the portal. Deleting files asks first, and so do uploading the person's own work
 * and anything that spends AI or translation budget.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const paid = z
  .literal(true)
  .describe("Must be true: this costs money or AI budget. Tell the user what it costs and ask before setting it.");
export const ownWork = z
  .literal(true)
  .describe("Must be true: this is the person's own work. Set it only on their explicit decision.");
export const empty = z.object({});
export const learn = "learn" as const;
export const teach = "teach" as const;
export const admin = "manageOrg" as const;

export const LIMIT =
  "About 4 MB through an assistant; larger: create_upload_link (agents with a shell), else the portal.";
/** The file itself, as Base64 (the MCP endpoint takes about 6 MB of JSON, so about 4 MB of file). */
/** Whoever uploads says whether a model made the file (ADR 0317); the portal also reads the file's own Content Credentials. */
export const aiMade = z
  .boolean()
  .optional()
  .describe(
    "true when the file was made by an AI model (a generated picture, sound, film or text): it is then marked as AI-generated, and signed where the format allows",
  );
export const file = (what: string) =>
  z
    .string()
    .min(1)
    .max(5_800_000)
    .regex(/^[A-Za-z0-9+/=\s]+$/, "Base64")
    .describe(`${what}, Base64-encoded (at most about 4 MB of file)`);
/** A file's name for routes that read it URI-encoded from a header: the assistant gives it plain. */
export const fileName = (what: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(what)
    .transform((name) => encodeURIComponent(name));
export const kinds = (types: Record<string, string>) => Object.keys(types).join(", ");
export const PICTURE = z.enum(["image/png", "image/jpeg", "image/webp"]).describe("The picture's type");
export const FILE_TYPE = z
  .string()
  .trim()
  .min(3)
  .max(100)
  .regex(/^[\w.+-]+\/[\w.+-]+$/)
  .optional()
  .describe("The file's media type, e.g. application/pdf (default application/octet-stream)");
export const translatable = [...new Set(Object.values(translatableDocuments))] as [string, ...string[]];
