import { z } from "zod";

/** Bounded, self-contained Excalidraw scenes. Deleted elements remain tombstones. */
export const CREATIVE_BOARD_ENGINE = "excalidraw@0.18.1" as const;
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const JsonTree = z.unknown().refine((value) => {
  let count = 0;
  const visit = (v: unknown, depth: number): boolean => {
    if (++count > 100_000 || depth > 16) return false;
    if (v === null || typeof v === "boolean") return true;
    // Excalidraw stamps each change with Date.now() (about 1.8e12 ms): safe integers are allowed; position and size have their own bounds.
    if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
    if (typeof v === "string") return v.length <= 100_000;
    if (Array.isArray(v)) return v.length <= 20_000 && v.every((x) => visit(x, depth + 1));
    if (typeof v === "object")
      return Object.entries(v).every(
        ([k, x]) => !["__proto__", "constructor", "prototype"].includes(k) && k.length <= 100 && visit(x, depth + 1),
      );
    return false;
  };
  return visit(value, 0);
}, "board element is too complex");
/** Tools of the canvas (ADR 0093) are embedded elements whose link names the tool; it is never loaded. */
export const CREATIVE_TOOL_URL = "https://tool.academy.invalid/";
export const CREATIVE_TOOLS = [
  "table",
  "mermaid",
  "code",
  "text",
  "swatch",
  "font",
  "file",
  "picture",
  "note",
  "diagram",
] as const;
export type CreativeTool = (typeof CREATIVE_TOOLS)[number];
const ToolLink = z.string().regex(/^https:\/\/tool\.academy\.invalid\/[a-z]{2,20}$/);
export const creativeToolOf = (link: string | null | undefined): CreativeTool | null => {
  const name =
    typeof link === "string" && link.startsWith(CREATIVE_TOOL_URL) ? link.slice(CREATIVE_TOOL_URL.length) : "";
  return (CREATIVE_TOOLS as readonly string[]).includes(name) ? (name as CreativeTool) : null;
};
export const CreativeBoardElement = z
  .object({
    id: Id,
    type: z.enum([
      "rectangle",
      "diamond",
      "ellipse",
      "arrow",
      "line",
      "freedraw",
      "text",
      "image",
      "frame",
      "magicframe",
      "embeddable",
    ]),
    version: z.number().int().min(1).max(1_000_000_000),
    versionNonce: z.number().int().min(0).max(2_147_483_647),
    isDeleted: z.boolean(),
    x: z.number().finite().min(-1e7).max(1e7),
    y: z.number().finite().min(-1e7).max(1e7),
    width: z.number().finite().min(0).max(1e7),
    height: z.number().finite().min(0).max(1e7),
    index: z.string().min(1).max(100).nullable().optional(),
    link: z.union([z.null(), ToolLink]).optional(),
  })
  .catchall(z.unknown())
  .refine((v) => JsonTree.safeParse(v).success, "invalid board element");
export type CreativeBoardElement = z.infer<typeof CreativeBoardElement>;
const BoardImage = z.enum(["image/png", "image/jpeg", "image/webp"]);
const FileTimes = {
  created: z.number().int().nonnegative(),
  version: z.number().int().nonnegative().optional(),
  lastRetrieved: z.number().int().nonnegative().optional(),
};
/** A picture inside the scene (up to 2 MiB), or a reference to a protected file of the same draft (ADR 0093). */
export const CreativeBoardFile = z.union([
  z
    .object({
      id: Id,
      mimeType: BoardImage,
      dataURL: z
        .string()
        .max(3_000_000)
        .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
      ...FileTimes,
    })
    .strict(),
  z.object({ id: Id, mimeType: BoardImage, assetId: z.uuid(), ...FileTimes }).strict(),
]);
export type CreativeBoardFile = z.infer<typeof CreativeBoardFile>;
export const boardAssetOf = (f: CreativeBoardFile): string | null => ("assetId" in f ? f.assetId : null);
export const CreativeBoardChange = z
  .object({
    elements: z.array(CreativeBoardElement).max(10000),
    files: z.record(Id, CreativeBoardFile).refine((v) => Object.keys(v).length <= 500),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (new Set(v.elements.map((e) => e.id)).size !== v.elements.length)
      ctx.addIssue({ code: "custom", message: "duplicate element" });
    for (const [id, file] of Object.entries(v.files))
      if (id !== file.id || ("dataURL" in file && !file.dataURL.startsWith("data:" + file.mimeType + ";base64,")))
        ctx.addIssue({ code: "custom", message: "invalid file identity" });
    for (const e of v.elements) {
      if (e.link && e.type !== "embeddable") ctx.addIssue({ code: "custom", message: "only tools carry a link" });
      if (e.type === "embeddable" && !creativeToolOf(e.link))
        ctx.addIssue({ code: "custom", message: "embedded elements are tools only" });
    }
  });
export type CreativeBoardChange = z.infer<typeof CreativeBoardChange>;
export type CreativeBoardScene = CreativeBoardChange & {
  format: 1;
  engine: typeof CREATIVE_BOARD_ENGINE;
  appState: { viewBackgroundColor: "#ffffff" };
};
export interface CreativeBoardState {
  revision: number;
  title: string;
  editable: boolean;
  scene: CreativeBoardScene | null;
  conflicts: string[];
}
export const emptyCreativeBoard = (): CreativeBoardScene => ({
  format: 1,
  engine: CREATIVE_BOARD_ENGINE,
  elements: [],
  files: {},
  appState: { viewBackgroundColor: "#ffffff" },
});
export const boardCanonical = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(boardCanonical).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + boardCanonical((value as Record<string, unknown>)[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
};
/** Excalidraw's higher-version/lower-nonce rule, with deterministic deletion and malformed tie handling. */
export function mergeCreativeElements(local: CreativeBoardElement[], incoming: CreativeBoardElement[]) {
  const map = new Map(local.map((e) => [e.id, e]));
  for (const next of incoming) {
    const old = map.get(next.id);
    if (
      !old ||
      next.version > old.version ||
      (next.version === old.version &&
        ((next.isDeleted && !old.isDeleted) ||
          (next.isDeleted === old.isDeleted &&
            (next.versionNonce < old.versionNonce ||
              (next.versionNonce === old.versionNonce && boardCanonical(next) < boardCanonical(old))))))
    )
      map.set(next.id, next);
  }
  return [...map.values()].sort((a, b) => {
    const ai = a.index ?? "",
      bi = b.index ?? "";
    return ai < bi ? -1 : ai > bi ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
