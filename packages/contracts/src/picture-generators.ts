/**
 * The picture generators' models, their list prices and the order they are tried in (ADR 0661). Each organisation
 * connects its own generators; the order is the organisation's own, else the platform's default from the console,
 * else the one here. Prices are list prices for one 16:9 picture as the Academy asks for it, in euros (dollar prices
 * taken 1:1 and rounded up to the cent, as for the language models), checked on 2026-12-15 against the sources named.
 */
import { z } from "zod";
import { ImageGenerator, imageGenerators } from "./images";

/** A model a generator offers: its id at the provider, its name, and what one picture costs. */
export interface PictureModel {
  id: string;
  name: string;
  /**
   * Euros for one picture: one price, or one per quality (low, medium, high) where the provider has qualities; null
   * where the provider publishes none (Adobe Firefly: the organisation's contract price is asked for when connecting).
   */
  eur: number | readonly [number, number, number] | null;
}

/** The models of each generator, its default first. */
export const PICTURE_MODELS: Record<ImageGenerator, readonly PictureModel[]> = {
  // bfl.ai/pricing and docs.bfl.ai/quick_start/pricing: per megapixel, rounded up; 1536 × 864 counts as 2 MP.
  // [pro] 0.03 $ + 0.015 $, [max] 0.07 $ + 0.03 $, [flex] 0.05 $ + 0.05 $, [klein] 9B 0.015 $ + 0.002 $.
  bfl: [
    { id: "flux-2-pro", name: "FLUX.2 [pro]", eur: 0.05 },
    { id: "flux-2-max", name: "FLUX.2 [max]", eur: 0.1 },
    { id: "flux-2-flex", name: "FLUX.2 [flex]", eur: 0.1 },
    { id: "flux-2-klein-9b", name: "FLUX.2 [klein] 9B", eur: 0.02 },
  ],
  // platform.openai.com/docs/pricing, 1536 × 1024 at low, medium and high quality: about 0.016, 0.063 and 0.25 $.
  openai: [{ id: "gpt-image-2", name: "OpenAI GPT Image", eur: [0.02, 0.07, 0.25] }],
  // aistudio.google.com/docs/pricing, one 16:9 picture: Nano Banana Pro 2K 0.134 $, Nano Banana 3 2K 0.0504 $,
  // Nano Banana 2 2K 0.101 $, Nano Banana 2 Lite 1K (its only size) 0.0336 $.
  gemini_image: [
    { id: "gemini-3-pro-image", name: "Nano Banana Pro (Gemini 3 Pro Image)", eur: 0.14 },
    { id: "gemini-nano-banana-3", name: "Nano Banana 3", eur: 0.06 },
    { id: "gemini-3.1-flash-image", name: "Nano Banana 2 (Gemini 3.1 Flash Image)", eur: 0.11 },
    { id: "gemini-3.1-flash-lite-image", name: "Nano Banana 2 Lite", eur: 0.04 },
  ],
  // developer.adobe.com/firefly-services: no public price; Firefly Services is licensed by contract.
  firefly: [
    { id: "image5", name: "Adobe Firefly Image 5", eur: null },
    { id: "image4_ultra", name: "Adobe Firefly Image 4 Ultra", eur: null },
    { id: "image4_standard", name: "Adobe Firefly Image 4", eur: null },
    { id: "image3", name: "Adobe Firefly Image 3", eur: null },
  ],
};

/** A generator's model by its id, or its default where the id is unknown or not given. */
export function pictureModel(provider: ImageGenerator, id: string | null | undefined): PictureModel {
  const models = PICTURE_MODELS[provider];
  const found = models.find((m) => m.id === id);
  if (found) return found;
  const first = models[0];
  if (!first) throw new Error(`no model for ${provider}`);
  return first;
}

/**
 * What one picture of this model costs, in euros: `quality` 0 to 2 (low to high) where the model has qualities, and
 * `own` the organisation's price where the provider publishes none. Null when nothing can be counted.
 */
export function pictureEur(model: PictureModel, quality: number, own: number | null = null): number | null {
  if (model.eur === null) return own;
  if (typeof model.eur === "number") return model.eur;
  return model.eur[Math.min(2, Math.max(0, Math.round(quality)))] ?? model.eur[2];
}

const generatorList = z
  .array(ImageGenerator)
  .min(1)
  .max(imageGenerators.length)
  .refine((l) => new Set(l).size === l.length, "a generator is named twice");

/**
 * The order generators are tried in: one for photographs (also covers), one for drawn pictures (illustrations and
 * diagrams). A generator not named isn't used for that kind; one the organisation didn't connect is skipped.
 */
export const PictureOrder = z.object({ photo: generatorList, drawing: generatorList });
export type PictureOrder = z.infer<typeof PictureOrder>;

/**
 * The order where neither the organisation nor the platform chose one, quality first (ADR 0661): photographs from FLUX.2
 * (made for photorealism, EU servers), then Gemini, Firefly and GPT Image; drawings from GPT Image (follows long
 * descriptions closely), then Gemini (high-fidelity text), Firefly and FLUX.
 */
export const DEFAULT_PICTURE_ORDER: PictureOrder = {
  photo: ["bfl", "gemini_image", "firefly", "openai"],
  drawing: ["openai", "gemini_image", "firefly", "bfl"],
};

/** The order that applies: the organisation's own, else the platform's, else the default. */
export const pictureOrderOf = (own: PictureOrder | null, platform: PictureOrder | null): PictureOrder =>
  own ?? platform ?? DEFAULT_PICTURE_ORDER;

/** What the settings page shows of the order: the organisation's own, the platform's and the one that applies. */
export interface PictureOrderView {
  own: PictureOrder | null;
  platform: PictureOrder | null;
  effective: PictureOrder;
}

/** Sets the organisation's own order, or null to follow the platform's. */
export const SavePictureOrderRequest = z.object({ order: PictureOrder.nullable() });
export type SavePictureOrderRequest = z.infer<typeof SavePictureOrderRequest>;
