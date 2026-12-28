/**
 * Google's Gemini image models ("Nano Banana", ADR 0661) through the Gemini API's generateContent, with the
 * organisation's own key: one 16:9 picture per call, answered in the same response as Base64. Google adds its SynthID
 * watermark to every picture. The Gemini API offers no EU region; the setup guide says so.
 */
import { ProviderError, providerCall } from "./http.js";
import { decodeProviderPicture } from "./images.js";

/** What a Gemini picture may weigh: a 2K picture comes as PNG, which can be several megabytes. */
export const MAX_GEMINI_PICTURE_BYTES = 16 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * Math.ceil(MAX_GEMINI_PICTURE_BYTES / 3) + 256 * 1024;
/** Google advises a generous timeout for image models. */
const TIMEOUT_MS = 300_000;
/** The finish reasons with which Google declines a description or a picture for its content. */
const DECLINED = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
  "RECITATION",
]);

interface Part {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
}
interface Answer {
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: Part[] } }[];
}

/** The picture's Base64 in a part, in either spelling the API uses. */
const dataOf = (p: Part) => p.inlineData?.data ?? p.inline_data?.data;

/** A Gemini image model with an organisation's key. */
export class GeminiImages {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model = "gemini-3-pro-image",
  ) {}

  private get auth() {
    return { "x-goog-api-key": this.apiKey };
  }

  /** Google answers a wrong key with 400 API_KEY_INVALID: as a key it didn't accept. */
  private static keyError(err: unknown): unknown {
    if (err instanceof ProviderError && err.status === 400 && err.code === "API_KEY_INVALID")
      return new ProviderError(err.provider, 401, err.message, err.code);
    return err;
  }

  /** Checks the key and that it may use the chosen model: asking about the model costs nothing. */
  async check(): Promise<void> {
    await providerCall("Google Gemini", `${this.baseUrl}/v1beta/models/${encodeURIComponent(this.model)}`, this.auth)
      .then(() => undefined)
      .catch((err: unknown) => {
        throw GeminiImages.keyError(err);
      });
  }

  /** One 16:9 picture: 2K where the model has it, else the model's 1K. */
  async generate(prompt: string): Promise<Buffer> {
    const size = this.model.includes("lite") ? "1K" : "2K";
    const answer = await providerCall<Answer>(
      "Google Gemini",
      `${this.baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:generateContent`,
      this.auth,
      {
        body: {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: { aspectRatio: "16:9", imageSize: size },
          },
        },
        timeoutMs: TIMEOUT_MS,
        maxResponseBytes: MAX_JSON_BYTES,
      },
    ).catch((err: unknown) => {
      throw GeminiImages.keyError(err);
    });
    return pictureOf(answer);
  }
}

/** The finished picture of an answer (a model that thinks may send drafts first), or why there is none. */
export function pictureOf(answer: Answer): Buffer {
  if (answer.promptFeedback?.blockReason)
    throw new ProviderError("Google Gemini", 422, "the description was declined by the provider's content filter");
  const candidate = answer.candidates?.[0];
  const parts = (candidate?.content?.parts ?? []).filter((p) => !p.thought && dataOf(p));
  const last = parts[parts.length - 1];
  if (!last) {
    if (candidate?.finishReason && DECLINED.has(candidate.finishReason))
      throw new ProviderError("Google Gemini", 422, "the picture was declined by the provider's content filter");
    throw new ProviderError("Google Gemini", 502, "the picture could not be made");
  }
  return decodeProviderPicture("Google Gemini", dataOf(last), MAX_GEMINI_PICTURE_BYTES);
}
