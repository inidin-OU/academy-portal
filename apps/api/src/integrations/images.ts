/** Generate course covers and fetch stock images within the API's picture budget. */
import type { StockImage, StockProvider, StockSearchResult } from "@academy/contracts";
import { providerBytes, providerCall, ProviderError, outboundFetch } from "./http.js";
import { ignoreCancelFailure } from "../logging/ignored.js";

/** Covers are 16:9; both generators get sizes they accept (multiples of 16). */
const COVER_WIDTH = 1536;
const COVER_HEIGHT = 864;
/** What a cover may weigh once downloaded. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
// One Base64-encoded picture plus bounded provider metadata.
const MAX_IMAGE_JSON_BYTES = 4 * Math.ceil(MAX_PICTURE_BYTES / 3) + 64 * 1024;

/** Decode a provider's Base64 image only if its decoded bytes fit the requested picture budget. */
export function decodeProviderPicture(provider: string, value: unknown, maxBytes: number): Buffer {
  if (typeof value !== "string" || !value) throw new ProviderError(provider, 502, "no picture in the answer");
  if (Buffer.byteLength(value, "base64") > maxBytes) throw new ProviderError(provider, 413, "picture exceeds limit");
  const picture = Buffer.from(value, "base64");
  if (!picture.length) throw new ProviderError(provider, 502, "no picture in the answer");
  return picture;
}

/**
 * The trainer's words, framed for a realistic course cover. No text in the picture: models still
 * misspell it, and the course title is shown next to the cover anyway. `colours`: the course design's main and
 * accent colour, so the picture suits the course's look (ADR 0599).
 */
export const coverPrompt = (description: string, colours: string[] = []) =>
  `Realistic, high-quality photograph for the cover of an online training course: ${description}. ` +
  "Authentic people of diverse backgrounds where people appear, natural light, modern and friendly learning or work setting, " +
  "sharp focus, wide 16:9 composition. " +
  (colours.length ? `Subtle colour accents that go with ${colours.join(" and ")}. ` : "") +
  "No text, no letters, no logos, no watermarks.";

/** Downloads a picture from a provider's address, at most `maxBytes` (MAX_PICTURE_BYTES unless a generator says more). */
export async function downloadPicture(provider: string, url: string, maxBytes = MAX_PICTURE_BYTES): Promise<Buffer> {
  let res: Response;
  try {
    res = await outboundFetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch (err) {
    throw new ProviderError(provider, 0, `download failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(ignoreCancelFailure);
    throw new ProviderError(provider, res.status, `download failed with ${res.status}`);
  }
  return providerBytes(provider, res, maxBytes);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Black Forest Labs FLUX.2: photorealistic pictures, with the model the organisation chose ([pro] unless it chose
 * [max], [flex] or [klein], ADR 0661). Asynchronous: the request returns a polling address; the finished picture's
 * signed address is valid for ten minutes, so it is downloaded at once. Uses the EU endpoint by default (GDPR).
 */
export class Flux {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model = "flux-2-pro",
  ) {}

  /** Checks the key: asking about an unknown task is "not found" with a valid key, 401/403 without. */
  async check(): Promise<void> {
    try {
      await providerCall("FLUX", `${this.baseUrl}/v1/get_result?id=00000000-0000-0000-0000-000000000000`, {
        "x-key": this.apiKey,
      });
    } catch (err) {
      if (err instanceof ProviderError && (err.status === 404 || err.status === 422)) return;
      throw err;
    }
  }

  /** Only follow addresses on the provider's own hosts (or the configured base, for test doubles). */
  private trusted(url: string): boolean {
    try {
      const u = new URL(url);
      return (
        u.host === new URL(this.baseUrl).host ||
        (u.protocol === "https:" && (u.hostname === "bfl.ai" || u.hostname.endsWith(".bfl.ai")))
      );
    } catch {
      return false;
    }
  }

  async generate(prompt: string, timeoutMs = 120_000): Promise<Buffer> {
    const task = await providerCall<{ id: string; polling_url?: string }>(
      "FLUX",
      `${this.baseUrl}/v1/${encodeURIComponent(this.model)}`,
      { "x-key": this.apiKey },
      {
        body: { prompt, width: COVER_WIDTH, height: COVER_HEIGHT, output_format: "jpeg", safety_tolerance: 2 },
      },
    );
    const poll =
      task.polling_url && this.trusted(task.polling_url)
        ? task.polling_url
        : `${this.baseUrl}/v1/get_result?id=${encodeURIComponent(task.id)}`;
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      await sleep(800);
      const r = await providerCall<{ status: string; result?: { sample?: string } }>("FLUX", poll, {
        "x-key": this.apiKey,
      });
      if (r.status === "Ready" && r.result?.sample) {
        if (!this.trusted(r.result.sample)) throw new ProviderError("FLUX", 502, "unexpected picture address");
        return downloadPicture("FLUX", r.result.sample);
      }
      if (/moderat/i.test(r.status))
        throw new ProviderError("FLUX", 422, "the description was declined by the provider's content filter");
      if (r.status === "Error" || r.status === "Failed")
        throw new ProviderError("FLUX", 502, "the picture could not be made");
    }
    throw new ProviderError("FLUX", 504, "the picture took too long");
  }
}

/** OpenAI GPT Image: good at following detailed descriptions. Answers with the picture itself. */
export class OpenAiImages {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private get auth() {
    return { authorization: `Bearer ${this.apiKey}` };
  }

  async check(): Promise<void> {
    await providerCall("OpenAI", `${this.baseUrl}/v1/models?limit=1`, this.auth);
  }

  /**
   * A cover (16:9) by default; `square` for small pictures such as a material's (ADR 0210). Medium quality unless the
   * caller asks for another.
   */
  async generate(
    prompt: string,
    shape: "cover" | "square" = "cover",
    quality: "low" | "medium" | "high" = "medium",
  ): Promise<Buffer> {
    const ask = (model: string, size: string) =>
      providerCall<{ data?: { b64_json?: string }[] }>("OpenAI", `${this.baseUrl}/v1/images/generations`, this.auth, {
        body: { model, prompt, size, quality, output_format: "jpeg", n: 1 },
        timeoutMs: 180_000,
        maxResponseBytes: MAX_IMAGE_JSON_BYTES,
      });
    let res;
    try {
      res = await ask("gpt-image-2", shape === "square" ? "1024x1024" : `${COVER_WIDTH}x${COVER_HEIGHT}`);
    } catch (err) {
      // Accounts without the newest model: the previous one, at its nearest size.
      if (!(
        err instanceof ProviderError &&
        (err.status === 400 || err.status === 403 || err.status === 404) &&
        (err.code === "model_not_found" || /model/i.test(err.message))
      ))
        throw err;
      res = await ask("gpt-image-1.5", shape === "square" ? "1024x1024" : "1536x1024");
    }
    return decodeProviderPicture("OpenAI", res?.data?.[0]?.b64_json, MAX_PICTURE_BYTES);
  }

  /**
   * OpenAI's moderation of the finished picture with its description (free with every key, ADR 0288):
   * true when it flags them as sexual (for the description also: sexual involving minors), null when
   * it can't be asked (a key limited to pictures, an outage). The filter before the call has run already.
   */
  async moderate(picture: Buffer, description: string): Promise<boolean | null> {
    const type = picture[0] === 0x89 ? "image/png" : picture[0] === 0x52 ? "image/webp" : "image/jpeg";
    try {
      const res = await providerCall<{ results?: { flagged?: boolean; categories?: Record<string, boolean> }[] }>(
        "OpenAI",
        `${this.baseUrl}/v1/moderations`,
        this.auth,
        {
          body: {
            model: "omni-moderation-latest",
            input: [
              { type: "text", text: description.slice(0, 4000) },
              { type: "image_url", image_url: { url: `data:${type};base64,${picture.toString("base64")}` } },
            ],
          },
          timeoutMs: 60_000,
        },
      );
      const result = res.results?.[0];
      if (!result) return null;
      return Boolean(result.categories?.["sexual"] || result.categories?.["sexual/minors"]);
    } catch {
      return null;
    }
  }
}

/** Pexels: free photos; a link to Pexels and the photographer is shown with results and on the cover. */
export class Pexels {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private call<T>(path: string) {
    return providerCall<T>("Pexels", `${this.baseUrl}${path}`, { authorization: this.apiKey });
  }

  async check(): Promise<void> {
    await this.call("/v1/search?query=learning&per_page=1");
  }

  async search(q: string, page: number, locale?: string): Promise<StockSearchResult> {
    const params = new URLSearchParams({
      query: q,
      page: String(page),
      per_page: "24",
      orientation: "landscape",
      ...(locale ? { locale: pexelsLocale(locale) } : {}),
    });
    const r = await this.call<{ photos: PexelsPhoto[]; next_page?: string }>(`/v1/search?${params}`);
    return { items: r.photos.map(toPexels), page, hasMore: Boolean(r.next_page) };
  }

  async picture(id: string): Promise<{ bytes: Buffer; image: StockImage }> {
    const photo = await this.call<PexelsPhoto>(`/v1/photos/${encodeURIComponent(id)}`);
    // Pexels resizes on request: a 1920 px wide, compressed JPEG is plenty for a cover.
    const url = `${photo.src.original}${photo.src.original.includes("?") ? "&" : "?"}auto=compress&cs=tinysrgb&w=1920`;
    return { bytes: await downloadPicture("Pexels", url), image: toPexels(photo) };
  }
}

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  alt?: string;
  photographer: string;
  photographer_url?: string;
  src: { original: string; large: string; medium: string };
}

const toPexels = (p: PexelsPhoto): StockImage => ({
  id: String(p.id),
  provider: "pexels",
  thumbUrl: p.src.medium,
  width: p.width,
  height: p.height,
  alt: p.alt ?? "",
  author: p.photographer,
  authorUrl: p.photographer_url ?? null,
  pageUrl: p.url,
});

/** Pexels wants a full locale (de-DE); our interface languages are two letters. */
const pexelsLocale = (l: string) =>
  ({ de: "de-DE", en: "en-US", fr: "fr-FR", es: "es-ES", it: "it-IT" })[l.slice(0, 2)] ?? "en-US";

/**
 * Pixabay: free photos. Pictures must be downloaded rather than linked; search answers are kept
 * for 24 hours as its terms ask (per process, which is enough at our request rates).
 */
export class Pixabay {
  private static cache = new Map<string, { at: number; value: unknown }>();

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async call<T>(params: Record<string, string>): Promise<T> {
    const q = new URLSearchParams({ key: this.apiKey, ...params });
    const cacheKey = `${this.apiKey.slice(-6)}:${new URLSearchParams(params)}`;
    const hit = Pixabay.cache.get(cacheKey);
    if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.value as T;
    try {
      const value = await providerCall<T>("Pixabay", `${this.baseUrl}/api/?${q}`, {});
      Pixabay.cache.set(cacheKey, { at: Date.now(), value });
      if (Pixabay.cache.size > 2000) Pixabay.cache.delete(Pixabay.cache.keys().next().value!);
      return value;
    } catch (err) {
      // Pixabay answers a wrong key with 400 "Invalid or missing API key", as plain text with no code (ADR 0527).
      if (err instanceof ProviderError && err.status === 400 && /key/i.test(err.message))
        throw new ProviderError("Pixabay", 401, err.message);
      throw err;
    }
  }

  async check(): Promise<void> {
    await this.call({ q: "learning", per_page: "3" });
  }

  async search(q: string, page: number, locale?: string): Promise<StockSearchResult> {
    const r = await this.call<{ totalHits: number; hits: PixabayHit[] }>({
      q: q.slice(0, 100),
      page: String(page),
      per_page: "24",
      image_type: "photo",
      orientation: "horizontal",
      safesearch: "true",
      lang: (locale ?? "en").slice(0, 2),
    });
    return { items: r.hits.map(toPixabay), page, hasMore: page * 24 < r.totalHits };
  }

  async picture(id: string): Promise<{ bytes: Buffer; image: StockImage }> {
    const r = await this.call<{ hits: PixabayHit[] }>({ id });
    const hit = r.hits[0];
    if (!hit) throw new ProviderError("Pixabay", 404, "the picture no longer exists");
    return { bytes: await downloadPicture("Pixabay", hit.largeImageURL), image: toPixabay(hit) };
  }
}

interface PixabayHit {
  id: number;
  pageURL: string;
  tags: string;
  webformatURL: string;
  largeImageURL: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
}

const toPixabay = (h: PixabayHit): StockImage => ({
  id: String(h.id),
  provider: "pixabay",
  thumbUrl: h.webformatURL,
  width: h.imageWidth,
  height: h.imageHeight,
  alt: h.tags,
  author: h.user,
  authorUrl: `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/`,
  pageUrl: h.pageURL,
});

export type StockClient = Pexels | Pixabay;
export const isStock = (p: string): p is StockProvider => p === "pexels" || p === "pixabay";
