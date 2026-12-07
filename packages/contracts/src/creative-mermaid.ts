import { z } from "zod";

/** Mermaid diagrams keep their source and the renderer version they were drawn with; only the browser renders them. */
export const CREATIVE_MERMAID_RENDERER = "12.2.0" as const;
export const CREATIVE_MERMAID_MAX_SOURCE = 50_000;
export const CREATIVE_MERMAID_MAX_EDGES = 500;
export const CreativeMermaidContent = z
  .object({
    format: z.literal(1),
    source: z.string().max(CREATIVE_MERMAID_MAX_SOURCE),
    renderer: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
  })
  .strict();
export type CreativeMermaidContent = z.infer<typeof CreativeMermaidContent>;
export const emptyCreativeMermaid = (): CreativeMermaidContent => ({
  format: 1,
  source: "",
  renderer: CREATIVE_MERMAID_RENDERER,
});
