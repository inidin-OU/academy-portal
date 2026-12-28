/**
 * One way to every picture generator an organisation connected (ADR 0661): FLUX.2, GPT Image, Gemini's image models and
 * Adobe Firefly, each with the model the organisation chose. The callers (course covers, slide pictures in the
 * presentation editor) filter the description first and mark the result as made by
 * AI; here the generators are found in the order that applies, asked, and their picture checked by OpenAI's moderation
 * wherever the organisation connected OpenAI, whichever generator made it.
 */
import {
  DEFAULT_PICTURE_ORDER,
  imageGenerators,
  PictureOrder,
  pictureModel,
  pictureOrderOf,
  type ImageGenerator,
} from "@academy/contracts";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { type Sql, type Tx, withTenant } from "../db/client.js";
import { Firefly, fireflyCredentials } from "./firefly.js";
import { GeminiImages } from "./gemini-images.js";
import { Flux, OpenAiImages } from "./images.js";
import { credentials } from "./settings.js";
import { warnIgnored } from "../logging/ignored.js";

/** A generator the organisation connected: its key, the model it chose and its own price where it gave one. */
export interface GeneratorKey {
  provider: ImageGenerator;
  apiKey: string;
  model: string | null;
  pictureEur: number | null;
}

/** What a picture should show (the description, already framed and filtered), its kind and quality (0 to 2). */
export interface PictureAsk {
  prompt: string;
  kind: "photo" | "drawing";
  quality: number;
}

const QUALITY = ["low", "medium", "high"] as const;

/** The name a generator's pictures are labelled with: its model's name (FLUX.2 [max], Nano Banana Pro, …). */
export const generatorLabel = (g: Pick<GeneratorKey, "provider" | "model">) => pictureModel(g.provider, g.model).name;

/** Makes one 16:9 picture with a generator; the provider's refusals and failures as ProviderError. */
export async function generatePicture(config: Config, g: GeneratorKey, ask: PictureAsk): Promise<Buffer> {
  const model = pictureModel(g.provider, g.model).id;
  const urls = config.images;
  if (g.provider === "bfl") return new Flux(urls.bflUrl, g.apiKey, model).generate(ask.prompt);
  if (g.provider === "gemini_image") return new GeminiImages(urls.geminiUrl, g.apiKey, model).generate(ask.prompt);
  if (g.provider === "firefly") {
    const { clientId, secret } = fireflyCredentials(g.apiKey);
    return new Firefly({ api: urls.fireflyUrl, ims: urls.adobeImsUrl }, clientId, secret, model).generate(
      ask.prompt,
      ask.kind,
    );
  }
  const quality = QUALITY[Math.min(2, Math.max(0, Math.round(ask.quality)))] ?? "high";
  return new OpenAiImages(urls.openaiUrl, g.apiKey).generate(ask.prompt, "cover", quality);
}

/**
 * OpenAI's moderation of a finished picture with its description, whichever generator made it, where the organisation
 * connected OpenAI (it costs nothing): true when flagged, null when it can't be asked or OpenAI isn't connected.
 */
export async function moderatePicture(
  config: Config,
  openaiKey: string | null,
  picture: Buffer,
  description: string,
): Promise<boolean | null> {
  if (!openaiKey) return null;
  return new OpenAiImages(config.images.openaiUrl, openaiKey).moderate(picture, description);
}

/** The platform's default order (platform_settings 'pictureOrder', set in the console), or null. */
export async function platformPictureOrder(sql: Sql | Tx): Promise<PictureOrder | null> {
  const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = 'pictureOrder'`;
  const parsed = PictureOrder.safeParse(row?.value);
  return parsed.success ? parsed.data : null;
}

/** The organisation's own order, or null where it follows the platform. */
export async function ownPictureOrder(tx: Tx, tenantId: string): Promise<PictureOrder | null> {
  const [row] = await tx<{ pictureOrder: unknown }[]>`select picture_order from tenants where id = ${tenantId}`;
  const parsed = PictureOrder.safeParse(row?.pictureOrder);
  return parsed.success ? parsed.data : null;
}

/** The generators an organisation connected, with their keys opened. */
export async function connectedGenerators(tx: Tx, tenantId: string, keyring: Keyring): Promise<GeneratorKey[]> {
  const out: GeneratorKey[] = [];
  for (const provider of imageGenerators) {
    const c = await credentials(tx, tenantId, keyring, provider).catch(
      warnIgnored("integrations.generator-key", "a picture generator whose key can't be opened is not offered", null),
    );
    if (c?.apiKey) out.push({ provider, apiKey: c.apiKey, model: c.model, pictureEur: c.pictureEur });
  }
  return out;
}

/**
 * The organisation's connected generators for a kind of picture, in the order that applies (its own, the platform's,
 * the default); a generator the order leaves out isn't used unless asked for by name (`connected`, all of them). Also
 * the OpenAI key for the moderation, where connected.
 */
export async function generatorsFor(
  sql: Sql,
  keyring: Keyring,
  tenantId: string,
  kind: "photo" | "drawing",
): Promise<{ generators: GeneratorKey[]; connected: GeneratorKey[]; openaiKey: string | null }> {
  const platform = await platformPictureOrder(sql).catch(
    warnIgnored(
      "integrations.picture-order",
      "the platform's picture order couldn't be read: the default order holds",
      null,
    ),
  );
  const { own, connected } = await withTenant(sql, { tenantId }, async (tx) => ({
    own: await ownPictureOrder(tx, tenantId),
    connected: await connectedGenerators(tx, tenantId, keyring),
  }));
  const order = pictureOrderOf(own, platform)[kind] ?? DEFAULT_PICTURE_ORDER[kind];
  const generators = order.flatMap((p) => connected.filter((g) => g.provider === p));
  return { generators, connected, openaiKey: connected.find((g) => g.provider === "openai")?.apiKey ?? null };
}
