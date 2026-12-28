/**
 * Adobe Firefly Services (ADR 0661): text to image with the organisation's own OAuth server-to-server credentials.
 * Adobe's sign-in service (IMS) gives an access token for a day, kept per credentials in this process; every job is
 * asynchronous: started, then asked about until its picture's address comes, which is valid for an hour and downloaded
 * at once. Adobe attaches its own Content Credentials to every picture; the file is kept as it came (ADR 0290).
 */
import { createHash } from "node:crypto";
import { downloadPicture } from "./images.js";
import { ProviderError, providerCall } from "./http.js";

/** What a Firefly picture may weigh: up to 2688 × 1536 as JPEG. */
export const MAX_FIREFLY_PICTURE_BYTES = 16 * 1024 * 1024;
/** The scopes Adobe asks for in a Firefly Services token. */
const SCOPES = "openid,AdobeID,session,additional_info,read_organizations,firefly_api,ff_apis";
const NAME = "Adobe Firefly";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The client id and secret as stored together under one sealed key: `<client id>:<secret>`. */
export function fireflyCredentials(stored: string): { clientId: string; secret: string } {
  const at = stored.indexOf(":");
  if (at < 1) throw new ProviderError(NAME, 401, "the stored credentials are incomplete: connect Firefly again");
  return { clientId: stored.slice(0, at), secret: stored.slice(at + 1) };
}

/** Adobe Firefly with one organisation's credentials and the model it chose. */
export class Firefly {
  private static tokens = new Map<string, { token: string; until: number }>();

  constructor(
    private readonly urls: { api: string; ims: string },
    private readonly clientId: string,
    private readonly secret: string,
    private readonly model = "image5",
  ) {}

  /** An access token, from this process's store while it has more than an hour left. */
  private async token(): Promise<string> {
    const id = createHash("sha256").update(`${this.clientId}\n${this.secret}`).digest("base64url");
    const kept = Firefly.tokens.get(id);
    if (kept && kept.until > Date.now()) return kept.token;
    const form = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.clientId,
      client_secret: this.secret,
      scope: SCOPES,
    });
    const r = await providerCall<{ access_token?: string; expires_in?: number }>(
      NAME,
      `${this.urls.ims}/ims/token/v3`,
      {},
      { method: "POST", raw: Buffer.from(form.toString()), contentType: "application/x-www-form-urlencoded" },
    ).catch((err: unknown) => {
      // IMS answers wrong credentials with 400 invalid_client.
      if (err instanceof ProviderError && err.status === 400) throw new ProviderError(NAME, 401, err.message, err.code);
      throw err;
    });
    if (!r.access_token) throw new ProviderError(NAME, 401, "Adobe gave no access token");
    const life = Math.max(60, (r.expires_in ?? 86_400) - 3600) * 1000;
    Firefly.tokens.set(id, { token: r.access_token, until: Date.now() + life });
    if (Firefly.tokens.size > 500) Firefly.tokens.delete(Firefly.tokens.keys().next().value ?? "");
    return r.access_token;
  }

  private async headers(): Promise<Record<string, string>> {
    return { authorization: `Bearer ${await this.token()}`, "x-api-key": this.clientId };
  }

  /** Checks the credentials: Adobe gives a token only for a valid client id and secret. */
  async check(): Promise<void> {
    await this.token();
  }

  /** Only follow addresses on the API's own host. */
  private own(url: string | undefined): string | null {
    if (!url) return null;
    try {
      const u = new URL(url, this.urls.api);
      return u.host === new URL(this.urls.api).host ? u.toString() : null;
    } catch {
      return null;
    }
  }

  /** Starts a job: Image 5 on the v4 interface, the older models on v3. Returns where to ask about it. */
  private async start(prompt: string, kind: "photo" | "drawing"): Promise<string> {
    const auth = { ...(await this.headers()), "x-model-version": this.model };
    if (this.model === "image5") {
      const r = await providerCall<{ links?: { result?: { href?: string } } }>(
        NAME,
        `${this.urls.api}/v4/images/generate-async`,
        auth,
        { body: { prompt: prompt.slice(0, 1500), aspectRatio: "16:9", numVariations: 1 }, timeoutMs: 60_000 },
      ).catch(declined);
      const url = this.own(r.links?.result?.href);
      if (!url) throw new ProviderError(NAME, 502, "Adobe gave no address to ask about the picture");
      return url;
    }
    const r = await providerCall<{ jobId?: string; statusUrl?: string }>(
      NAME,
      `${this.urls.api}/v3/images/generate-async`,
      auth,
      {
        body: {
          prompt: prompt.slice(0, 1024),
          numVariations: 1,
          size: { width: 2688, height: this.model === "image3" ? 1512 : 1536 },
          contentClass: kind === "photo" ? "photo" : "art",
        },
        timeoutMs: 60_000,
      },
    ).catch(declined);
    const url = this.own(r.statusUrl) ?? (r.jobId ? `${this.urls.api}/v3/status/${encodeURIComponent(r.jobId)}` : null);
    if (!url) throw new ProviderError(NAME, 502, "Adobe gave no address to ask about the picture");
    return url;
  }

  /** One 16:9 picture: a photograph or a drawn picture (Firefly's content class). */
  async generate(prompt: string, kind: "photo" | "drawing" = "photo", timeoutMs = 180_000): Promise<Buffer> {
    const status = await this.start(prompt, kind);
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      await sleep(1500);
      const r = await providerCall<StatusAnswer>(NAME, status, await this.headers()).catch(declined);
      if (r.status === "succeeded") {
        // A signed storage address of Adobe's (https), or the API's own host (test doubles).
        const url = r.result?.outputs?.[0]?.image?.url;
        if (!url || !(url.startsWith("https://") || this.own(url) !== null))
          throw new ProviderError(NAME, 502, "no picture in the answer");
        return downloadPicture(NAME, url, MAX_FIREFLY_PICTURE_BYTES);
      }
      if (r.status === "failed" || r.status === "cancelled" || r.status === "timeout") {
        if (r.error_code && /unsafe|denied|legal/.test(r.error_code))
          throw new ProviderError(NAME, 422, "the description was declined by the provider's content filter");
        throw new ProviderError(NAME, 502, "the picture could not be made");
      }
    }
    throw new ProviderError(NAME, 504, "the picture took too long");
  }
}

interface StatusAnswer {
  status?: string;
  error_code?: string;
  result?: { outputs?: { image?: { url?: string } }[] };
}

/** Adobe declines a description for its content with 451 (prompt_unsafe, …): as a declined description. */
function declined(err: unknown): never {
  if (err instanceof ProviderError && err.status === 451)
    throw new ProviderError(NAME, 422, "the description was declined by the provider's content filter", err.code);
  throw err;
}
