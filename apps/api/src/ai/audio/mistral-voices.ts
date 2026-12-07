/** Mistral's list of voices as it comes, page by page: a provider call of its own, read into speakers elsewhere. */
import type { AiVendor } from "@academy/contracts";
import { ProviderError, providerCall } from "../../integrations/http.js";
import { serverBase, VENDOR_NAMES } from "../connections.js";
import { auth } from "./common.js";

/** Mistral's list of voices: pages of a hundred, at most this many. */
const MISTRAL_VOICE_PAGES = 10;

/**
 * Mistral's voices, presets and the workspace's own: `GET /v2/audio/voices`, page by page with
 * `next_page_token` (the offset list under /v1 is retired). An API that only knows /v1 still answers.
 */
export async function mistralVoices(c: {
  vendor: AiVendor;
  endpoint: string | null;
  apiKey: string | null;
}): Promise<unknown[]> {
  const base = serverBase(c).replace(/\/$/, "").replace(/\/v1$/, "");
  const out: unknown[] = [];
  let token: string | null = null;
  for (let page = 0; page < MISTRAL_VOICE_PAGES; page++) {
    let reply: { data?: unknown; next_page_token?: unknown };
    try {
      reply = await providerCall(
        VENDOR_NAMES.mistral,
        `${base}/v2/audio/voices?page_size=100&type=all${token ? `&page_token=${encodeURIComponent(token)}` : ""}`,
        auth(c.apiKey),
        { timeoutMs: 15_000 },
      );
    } catch (err) {
      if (page === 0 && err instanceof ProviderError && err.status === 404) {
        const old = await providerCall<{ items?: unknown }>(
          VENDOR_NAMES.mistral,
          `${base}/v1/audio/voices?limit=100&type=all`,
          auth(c.apiKey),
          { timeoutMs: 15_000 },
        );
        return Array.isArray(old?.items) ? old.items : [];
      }
      throw err;
    }
    if (Array.isArray(reply?.data)) out.push(...reply.data);
    if (typeof reply?.next_page_token !== "string" || !reply.next_page_token) break;
    token = reply.next_page_token;
  }
  return out;
}
