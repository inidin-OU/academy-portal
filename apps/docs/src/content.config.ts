import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";

// The handbooks, src/content/docs/en/<handbook>/<page>.md (ADR 0274), English only for now. The
// portal's in-app help reads the same files.
export const collections = { docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }) };
