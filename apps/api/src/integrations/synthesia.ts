import { providerCall, hmacMatches, type Call } from "./http.js";

/**
 * Synthesia Video API v2 (and the Developer API for credits). Only what the Academy uses: templates,
 * videos (from scenes or a template), assets, dubbing and webhooks. Synthesia has no API to list
 * avatars or voices: the Studio offers a catalogue and accepts ids copied from Synthesia.
 */
export class Synthesia {
  constructor(
    private readonly urls: { api: string; upload: string; developer: string },
    private readonly apiKey: string,
  ) {}

  private call<T>(path: string, call: Call = {}, base = this.urls.api): Promise<T> {
    return providerCall<T>("Synthesia", `${base}${path}`, { authorization: this.apiKey }, call);
  }

  /** Checks the key (any read needs a key with API access). */
  check() {
    return this.call<{ videos?: unknown[] }>("/v2/videos?limit=1");
  }

  templates(params: { source?: "workspace" | "synthesia"; offset?: number } = {}) {
    const q = new URLSearchParams({
      limit: "100",
      source: params.source ?? "workspace",
      offset: String(params.offset ?? 0),
    });
    return this.call<unknown>(`/v2/templates?${q}`);
  }

  template(id: string) {
    return this.call<unknown>(`/v2/templates/${encodeURIComponent(id)}`);
  }

  /** Credits of the account (Developer API). */
  credits() {
    return this.call<unknown>("/api/billing/credits", {}, this.urls.developer);
  }

  createVideo(body: Record<string, unknown>, jobId: string) {
    return this.call<{ id: string }>("/v2/videos", { body: { ...body, callbackId: jobId } });
  }

  createFromTemplate(body: Record<string, unknown>, jobId: string) {
    return this.call<{ id: string }>("/v2/videos/fromTemplate", { body: { ...body, callbackId: jobId } });
  }

  video(id: string) {
    return this.call<{
      id: string;
      status: string;
      download?: string | null;
      captions?: { srt?: string; vtt?: string } | null;
      duration?: string | number | null;
    }>(`/v2/videos/${encodeURIComponent(id)}`);
  }

  /**
   * Deletes a video (`DELETE /v2/videos/{id}`, ADR 0315). Synthesia's API deletes nothing else:
   * dubbings, uploaded files, custom avatars and voices stay in the account until deleted there.
   */
  deleteVideo(id: string) {
    return this.call<unknown>(`/v2/videos/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  /** Uploads a video (for dubbing) or a picture (a scene's background) to Synthesia; returns the asset id. */
  async uploadAsset(bytes: Buffer, contentType: string): Promise<string> {
    const asset = await this.call<{ id: string }>(
      "/v2/assets",
      { raw: bytes, contentType, timeoutMs: 30 * 60_000 },
      this.urls.upload,
    );
    return asset.id;
  }

  uploadVideo(bytes: Buffer, contentType: string): Promise<string> {
    return this.uploadAsset(bytes, contentType);
  }

  createDubbing(body: Record<string, unknown>) {
    return this.call<{ id: string }>("/v2/dubbing", { body });
  }

  /** A dubbing job: one result per target language once done. */
  dubbing(id: string) {
    return this.call<Record<string, unknown>>(`/v2/dubbing/${encodeURIComponent(id)}`);
  }

  registerWebhook(url: string) {
    return this.call<{ id: string; secret: string }>("/v2/webhooks", {
      body: { url, events: ["video.completed", "video.failed"] },
    });
  }

  deleteWebhook(id: string) {
    return this.call(`/v2/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
}

/**
 * Synthesia signs `${Synthesia-Timestamp}.${raw body}` with HMAC-SHA256 (header Synthesia-Signature);
 * events older than ten minutes are refused.
 */
export function verifySynthesia(
  secret: string,
  raw: Buffer,
  timestamp: string | undefined,
  signature: string | undefined,
  now = Date.now(),
): boolean {
  if (!timestamp || !/^\d+$/.test(timestamp)) return false;
  const ms = timestamp.length > 11 ? Number(timestamp) : Number(timestamp) * 1000;
  if (Math.abs(now - ms) > 10 * 60_000) return false;
  return hmacMatches(secret, Buffer.concat([Buffer.from(`${timestamp}.`), raw]), signature);
}

/** The video a Synthesia webhook is about, and our job id (callbackId). */
export function synthesiaEventIds(event: unknown): { ids: string[]; jobId: string | null } {
  const data = (event as { data?: Record<string, unknown> } | null)?.data ?? {};
  return {
    ids: typeof data.id === "string" ? [data.id] : [],
    jobId: typeof data.callbackId === "string" ? data.callbackId : null,
  };
}

/** Finished dubs in a dubbing answer, whatever its exact shape: language, video link, subtitles. */
export function dubbingResults(answer: Record<string, unknown>): {
  status: string;
  results: { language: string; url: string; captions: string | null }[];
} {
  const status = String(answer.status ?? "");
  const results: { language: string; url: string; captions: string | null }[] = [];
  const visit = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(visit);
    const o = v as Record<string, unknown>;
    const url = [o.download, o.downloadUrl, o.videoUrl, o.url].find(
      (x): x is string => typeof x === "string" && /^https?:/.test(x),
    );
    const language = [o.language, o.targetLanguage, o.lang].find((x): x is string => typeof x === "string");
    if (url && language) {
      const captions = o.captions as { vtt?: string } | undefined;
      results.push({ language, url, captions: typeof captions?.vtt === "string" ? captions.vtt : null });
      return;
    }
    Object.values(o).forEach(visit);
  };
  visit(answer);
  return { status, results };
}
