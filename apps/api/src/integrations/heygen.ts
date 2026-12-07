import { providerCall, hmacMatches, ProviderError, type Call } from "./http.js";

/**
 * HeyGen API v3 (v1/v2 are retired on 2026-11-01). Only what the Academy uses: account, avatars,
 * voices, templates, brand kits, videos (avatar, multi-scene studio, template), the Video Agent,
 * translations, assets and webhooks. Answers are `{ data: … }`.
 */
export class HeyGen {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private async call<T>(path: string, call: Call = {}): Promise<T> {
    const json = await providerCall<{ data?: T } & T>(
      "HeyGen",
      `${this.baseUrl}${path}`,
      { "x-api-key": this.apiKey },
      call,
    );
    return (json && typeof json === "object" && "data" in json && json.data !== undefined ? json.data : json) as T;
  }

  /** Lists keep their envelope: `{ data: [...], has_more, next_token }`. */
  private list(path: string): Promise<unknown> {
    return providerCall<unknown>("HeyGen", `${this.baseUrl}${path}`, { "x-api-key": this.apiKey });
  }

  private query(params: Record<string, string | number | undefined>): string {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
    return q.size ? `?${q}` : "";
  }

  /** The account behind the key (also checks the key). */
  me() {
    return this.call<{ name?: string; email?: string; username?: string; billing_type?: string; [k: string]: unknown }>(
      "/v3/users/me",
    );
  }

  avatars(params: { ownership?: "public" | "private"; token?: string } = {}) {
    return this.list(`/v3/avatars${this.query({ limit: 50, ...params })}`);
  }

  looks(params: { group_id?: string; avatar_type?: string; ownership?: "public" | "private"; token?: string } = {}) {
    return this.list(`/v3/avatars/looks${this.query({ limit: 50, ...params })}`);
  }

  voices(params: { language?: string; type?: "public" | "private"; gender?: string; token?: string } = {}) {
    return this.list(`/v3/voices${this.query({ limit: 50, ...params })}`);
  }

  templates(params: { token?: string } = {}) {
    return this.list(`/v3/templates${this.query({ limit: 50, ...params })}`);
  }

  template(id: string) {
    return this.call<unknown>(`/v3/templates/${encodeURIComponent(id)}`);
  }

  brandKits() {
    return this.call<unknown>("/v3/brand-kits");
  }

  translationLanguages() {
    return this.list("/v3/video-translations/languages");
  }

  /** Starts a video (type avatar or studio); `jobId` makes retries safe and comes back in webhooks. */
  createVideo(body: Record<string, unknown>, jobId: string) {
    return this.call<{ video_id: string }>("/v3/videos", {
      body: { ...body, callback_id: jobId },
      headers: { "idempotency-key": `academy-${jobId}` },
    });
  }

  createFromTemplate(templateId: string, body: Record<string, unknown>, jobId: string) {
    return this.call<{ video_id: string }>(`/v3/templates/${encodeURIComponent(templateId)}`, {
      body: { ...body, callback_id: jobId },
      headers: { "idempotency-key": `academy-${jobId}` },
    });
  }

  createAgent(body: Record<string, unknown>, jobId: string) {
    return this.call<{ session_id: string }>("/v3/video-agents", {
      body,
      headers: { "idempotency-key": `academy-${jobId}` },
    });
  }

  /** The looks the Video Agent offers (`style_id`). */
  agentStyles() {
    return this.list("/v3/video-agents/styles");
  }

  agent(sessionId: string) {
    return this.call<{ status: string; video_id?: string | null; failure_message?: string | null }>(
      `/v3/video-agents/${encodeURIComponent(sessionId)}`,
    );
  }

  video(videoId: string) {
    return this.call<{
      status: string;
      video_url?: string | null;
      subtitle_url?: string | null;
      captioned_video_url?: string | null;
      duration?: number | null;
      failure_message?: string | null;
    }>(`/v3/videos/${encodeURIComponent(videoId)}`);
  }

  createTranslation(body: Record<string, unknown>, jobId: string) {
    return this.call<{ video_translation_ids: string[] }>("/v3/video-translations", {
      body,
      headers: { "idempotency-key": `academy-${jobId}` },
    });
  }

  translation(id: string) {
    return this.call<{
      status: string;
      output_language?: string;
      video_url?: string | null;
      vtt_caption_url?: string | null;
      srt_caption_url?: string | null;
      failure_message?: string | null;
    }>(`/v3/video-translations/${encodeURIComponent(id)}`);
  }

  /**
   * Uploads a file for use in videos (backgrounds, Video Agent material, videos to translate).
   * Small files in one request, larger ones through a direct upload.
   */
  async uploadAsset(bytes: Buffer, filename: string, contentType: string): Promise<string> {
    if (bytes.length <= 30 * 1024 * 1024) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(bytes)], { type: contentType }), filename);
      const asset = await this.call<{ asset_id?: string; id?: string }>("/v3/assets", {
        raw: form,
        timeoutMs: 10 * 60_000,
      });
      return asset.asset_id ?? asset.id ?? "";
    }
    const upload = await this.call<{
      asset_id?: string;
      id?: string;
      upload_url: string;
      upload_headers?: Record<string, string>;
    }>("/v3/assets/direct-uploads", {
      body: { filename, content_type: contentType, size_bytes: bytes.length },
    });
    const put = await fetch(upload.upload_url, {
      method: "PUT",
      headers: { "content-type": contentType, ...upload.upload_headers },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(30 * 60_000),
    }).catch((err: unknown) => {
      throw new ProviderError("HeyGen", 0, `upload failed: ${err instanceof Error ? err.message : String(err)}`);
    });
    if (!put.ok) throw new ProviderError("HeyGen", put.status, `upload failed with ${put.status}`);
    const id = upload.asset_id ?? upload.id ?? "";
    await this.call(`/v3/assets/${encodeURIComponent(id)}/complete`, { method: "POST", body: {} });
    return id;
  }

  // ── Deleting (ADR 0315): what the organisation deletes in the Academy goes at HeyGen too ──

  /** A video and its files (`DELETE /v3/videos/{id}`). */
  deleteVideo(videoId: string) {
    return this.call<unknown>(`/v3/videos/${encodeURIComponent(videoId)}`, { method: "DELETE" });
  }

  /** A translated video (`DELETE /v3/video-translations/{id}`). */
  deleteTranslation(id: string) {
    return this.call<unknown>(`/v3/video-translations/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** An uploaded file: a slide picture, a PDF, a video to translate (`DELETE /v3/assets/{id}`). */
  deleteAsset(id: string) {
    return this.call<unknown>(`/v3/assets/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** An own avatar look, the id a video names as its avatar (`DELETE /v3/avatars/looks/{id}`). */
  deleteLook(id: string) {
    return this.call<unknown>(`/v3/avatars/looks/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** An own (cloned) voice (`DELETE /v3/models/audio/voices/{id}`). */
  deleteVoice(id: string) {
    return this.call<unknown>(`/v3/models/audio/voices/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** Registers our webhook; the secret is only shown in this answer. */
  registerWebhook(url: string) {
    return this.call<{ endpoint_id?: string; id?: string; secret: string }>("/v3/webhooks/endpoints", {
      body: {
        url,
        events: [
          "avatar_video.success",
          "avatar_video.fail",
          "video_translate.success",
          "video_translate.fail",
          "video_agent.success",
          "video_agent.fail",
        ],
      },
    });
  }

  deleteWebhook(id: string) {
    return this.call(`/v3/webhooks/endpoints/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
}

/** HeyGen signs webhooks with a hex HMAC-SHA256 of the raw body (header `signature`). */
export const verifyHeyGen = (secret: string, raw: Buffer, signature: string | undefined) =>
  hmacMatches(secret, raw, signature);

/** The ids a HeyGen webhook is about (video, translation, agent session) and our job id, if given. */
export function heygenEventIds(event: unknown): { ids: string[]; jobId: string | null } {
  const data = (event as { event_data?: Record<string, unknown> } | null)?.event_data ?? {};
  const ids = ["video_id", "video_translation_id", "session_id", "id"]
    .map((k) => data[k])
    .filter((v): v is string => typeof v === "string");
  return { ids, jobId: typeof data.callback_id === "string" ? data.callback_id : null };
}
