import { z } from "zod";
import { textLocales } from "./languages";

// ── The organisation's material catalog (ADR 0194) ────────────────────────

/** Groups the catalog is sorted by; the web app names them. */
export const materialCategories = [
  "paper",
  "writing",
  "painting",
  "crafting",
  "modelling",
  "textile",
  "office",
  "tech",
  "safety",
  "other",
] as const;
export type MaterialCategory = (typeof materialCategories)[number];

const httpUrl = z
  .url()
  .max(2000)
  .refine((s) => /^https?:\/\//.test(s), "http or https");
/** Where a thing can be bought: a shop's page, for reference (ADR 0199). */
export const MaterialLink = httpUrl.nullable().default(null);
/** A picture of a thing, as kept by the platform: "<owner>/<random>.<ext>", served under /v1/material-pictures/. */
export const MATERIAL_PICTURE = /^(platform|[0-9a-f-]{36})\/[A-Za-z0-9_-]{16,}\.(jpg|png|webp)$/;
export const MaterialPicture = z.string().regex(MATERIAL_PICTURE).nullable().default(null);
export const materialPictureUrl = (picture: string) => `/v1/material-pictures/${picture}`;
/** A picture made with AI carries it in its name, so the mark travels with every copy (ADR 0210). */
export const materialPictureByAi = (picture: string | null | undefined) =>
  !!picture && picture.split("/")[1]?.startsWith("ai-") === true;

/** One thing a kit can hold, as the organisation keeps it: name, unit, an optional price per unit, a shop's page and a picture. */
export const MaterialEntryInput = z.object({
  name: z.string().trim().min(1).max(200),
  unit: z.string().trim().max(40).default(""),
  unitPriceCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  note: z.string().trim().max(500).default(""),
  category: z.enum(materialCategories).default("other"),
  link: MaterialLink,
  picture: MaterialPicture,
});
export type MaterialEntryInput = z.infer<typeof MaterialEntryInput>;
export interface MaterialEntry extends MaterialEntryInput {
  id: string;
  archived: boolean;
  /** The standard thing it was taken from, if any. */
  standardId: string | null;
}
/**
 * What kits may hold. While the organisation keeps no entries of its own, the editor offers the
 * standard list in the reader's language; with free input off, a kit holds only what the catalog lists.
 */
export interface MaterialCatalog {
  freeInput: boolean;
  entries: MaterialEntry[];
}
export const MaterialCatalogSettings = z.object({ freeInput: z.boolean() });
export type MaterialCatalogSettings = z.infer<typeof MaterialCatalogSettings>;
/**
 * Takes things from the standard list into the organisation's catalog, in one language: the chosen
 * ones, or all of some categories, or all of it. Names the catalog already has are skipped.
 */
export const ImportMaterials = z.object({
  lang: z.enum(textLocales),
  categories: z.array(z.enum(materialCategories)).min(1).max(materialCategories.length).optional(),
  ids: z.array(z.uuid()).min(1).max(1000).optional(),
});
export type ImportMaterials = z.infer<typeof ImportMaterials>;

/** The same name, as the catalog compares them: case and surrounding spaces don't count. */
export const materialKey = (name: string) => name.trim().toLocaleLowerCase();

// ── The standard list (ADR 0199) ──────────────────────────────────────────

const words = (max: number) =>
  z.object(
    Object.fromEntries(textLocales.map((l) => [l, z.string().trim().max(max).default("")])) as Record<
      (typeof textLocales)[number],
      z.ZodDefault<z.ZodString>
    >,
  );
/** A thing of the platform's standard list, in every language with written texts; at least one name. */
export const StandardMaterialInput = z.object({
  category: z.enum(materialCategories).default("other"),
  names: words(200).refine((n) => Object.values(n).some((v) => v), "name it in at least one language"),
  units: words(40).default({ de: "", en: "", fr: "", es: "", it: "", et: "" }),
  unitPriceCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  link: MaterialLink,
  picture: MaterialPicture,
});
export type StandardMaterialInput = z.input<typeof StandardMaterialInput>;
export interface StandardMaterial extends z.infer<typeof StandardMaterialInput> {
  id: string;
  archived: boolean;
  updatedAt: string;
  /** Waiting for its picture to be made with AI (ADR 0210), and why the last try failed. */
  pictureQueued: boolean;
  pictureError: string | null;
}
/** A standard thing as an organisation reads it: in one language, and whether its catalog has it already. */
export interface StandardMaterialView {
  id: string;
  category: MaterialCategory;
  name: string;
  unit: string;
  unitPriceCents: number | null;
  link: string | null;
  picture: string | null;
  taken: boolean;
}
/** A word in one language, or the next one there is: English, then German, then any. */
export function inLanguage(words: Partial<Record<string, string>>, lang: string): string {
  return words[lang] || words.en || words.de || Object.values(words).find((v) => v) || "";
}

// ── Pictures and shop pages (ADR 0199) ────────────────────────────────────

/** Reads a shop's page: its title, its picture (copied to the platform) and its price where the page says. */
export const MaterialLinkLookup = z.object({ url: httpUrl });
export interface MaterialLinkFound {
  url: string;
  site: string;
  title: string | null;
  /** The page's picture, copied: null when it has none or it could not be read. */
  picture: string | null;
  priceCents: number | null;
  currency: string | null;
}
