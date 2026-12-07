import { z } from "zod";

/** The protocol version this package describes. The portal names the versions it accepts in `hello`. */
export const PROTOCOL_VERSION = 1;

/** Text in several languages; English is required and the fallback. Keys are language codes (de, fr, …). */
export const LocalText = z.object({ en: z.string().trim().min(1).max(500) }).catchall(z.string().trim().max(500));
export type LocalText = z.infer<typeof LocalText>;

/** Picks the reader's language, else English. */
export const localText = (text: LocalText, lang: string): string => text[lang] || text.en;

/** What a connector delivers. Each kind has its own content shape (content.ts) and its own processor in the portal. */
export const contentTypes = ["document", "code", "video", "audio"] as const;
export const ContentType = z.enum(contentTypes);
export type ContentType = z.infer<typeof ContentType>;

export const fieldTypes = ["string", "secret", "url", "path", "number", "boolean", "select", "list"] as const;
export const FieldType = z.enum(fieldTypes);
export type FieldType = z.infer<typeof FieldType>;

export const SettingValue = z.union([
  z.string().max(4000),
  z.number(),
  z.boolean(),
  z.array(z.string().max(1000)).max(200),
]);
export type SettingValue = z.infer<typeof SettingValue>;

/**
 * One setting a connector needs. The portal draws its form from these, so a new connector needs no
 * change to the portal.
 */
export const SettingField = z
  .object({
    key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/, "letters, digits and _"),
    type: FieldType,
    label: LocalText,
    help: LocalText.optional(),
    placeholder: z.string().max(200).optional(),
    required: z.boolean().default(false),
    /**
     * local: set where the connector runs (environment or its config file) and never sent to the
     * portal, which only learns whether it is set; portal: set in the portal's form. A connector the
     * portal runs itself gets every field from the portal.
     */
    scope: z.enum(["local", "portal"]).default("portal"),
    default: SettingValue.optional(),
    /** The choices of a `select` field. */
    options: z
      .array(z.object({ value: z.string().min(1).max(200), label: LocalText }))
      .max(100)
      .optional(),
    /** A `path` field whose value can be picked live, by browsing the source through the connector. */
    browse: z.boolean().default(false),
  })
  .refine((f) => f.type !== "select" || (f.options?.length ?? 0) > 0, {
    message: "a select field needs options",
    path: ["options"],
  })
  .refine((f) => !f.browse || f.type === "path", { message: "only path fields can be browsed", path: ["browse"] });
export type SettingField = z.infer<typeof SettingField>;

export const Capabilities = z.object({
  /** Lists the source's items and reads them (every connector does). */
  sync: z.literal(true),
  /** Reports only what changed since a cursor, instead of listing everything. */
  delta: z.boolean().default(false),
  /** Answers `browse`, so path fields can be picked live. */
  browse: z.boolean().default(false),
  /** Answers `fetch`: one item's original, on demand. */
  fetch: z.boolean().default(false),
  /** Answers `query`: a live search in the source, with the connector's own access (ADR 0020). */
  query: z.boolean().default(false),
  /** Reports whether an item has its own permissions in the source. */
  permissions: z.boolean().default(false),
  /**
   * Registers change notifications with its source (e.g. Microsoft Graph subscriptions), which the
   * source sends to the portal, so changes are synced right away instead of at the next schedule.
   */
  notifications: z.boolean().default(false),
  /**
   * Answers `people`: the people of an HR source behind the firewall (a local DATEV, Active
   * Directory or LDAP, an HR database), for the platform's HR connection (ADR 0063).
   */
  people: z.boolean().default(false),
});
export type Capabilities = z.infer<typeof Capabilities>;

const uniqueKeys = (fields: { key: string }[]) => new Set(fields.map((f) => f.key)).size === fields.length;

/** How a connector describes itself: who it is, what it needs and what it can do. */
export const ConnectorManifest = z
  .object({
    /** Reverse-domain style id of the connector kind, e.g. `academy.fileshare`. */
    id: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}$/, "lower case letters, digits, dots and dashes"),
    name: LocalText,
    description: LocalText.optional(),
    /** The connector's own version (semver). */
    version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "a version like 1.2.0"),
    protocol: z.number().int().min(1),
    publisher: z.string().trim().min(1).max(120),
    homepage: z.url().max(500).optional(),
    /** What it syncs; a connector that only answers `people` lists none. */
    contentTypes: z.array(ContentType),
    capabilities: Capabilities,
    /** Settings of the connector as a whole, e.g. credentials. */
    settings: z.array(SettingField).max(40).refine(uniqueKeys, "setting keys must be unique"),
    /** Settings of each source the connector serves, e.g. a folder. Credentials belong to the connector's settings. */
    sourceSettings: z
      .array(SettingField)
      .max(40)
      .refine(uniqueKeys, "source setting keys must be unique")
      .refine(
        (fields) => fields.every((f) => f.type !== "secret" && f.scope === "portal"),
        "source settings are set in the portal and hold no secrets",
      ),
  })
  .refine((m) => m.contentTypes.length > 0 || m.capabilities.people, {
    message: "name at least one content type, or answer people",
    path: ["contentTypes"],
  });
export type ConnectorManifest = z.infer<typeof ConnectorManifest>;
