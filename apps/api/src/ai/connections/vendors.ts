/**
 * What the AI connection store knows about the vendors themselves: their names, their default
 * addresses and which of them serve language models and embeddings. No database access.
 */
import { aiVendorOffers, speechOnly, type AiVendor, type LlmVendor } from "@academy/contracts";

/** The vendors' names as people read them, for new providers' names and for messages. */
export const VENDOR_NAMES: Record<AiVendor, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral AI",
  azure: "Azure AI Speech",
  elevenlabs: "ElevenLabs",
  gemini: "Google Gemini",
  compatible: "Own server",
};

/** Where a vendor's OpenAI-style embeddings and audio are, when the provider names no address. */
export const EMBEDDINGS_BASE: Partial<Record<AiVendor, string>> = {
  openai: "https://api.openai.com",
  mistral: "https://api.mistral.ai",
};

/** Whether a vendor can make embeddings for us: OpenAI, Mistral and own OpenAI-compatible servers. */
export const embedsWith = (vendor: AiVendor) => aiVendorOffers(vendor, "embeddings");

/**
 * A provider's vendor where a language model is wanted: Azure AI Speech and ElevenLabs have none
 * (ADR 0202, 0436).
 */
export function chatVendor(vendor: AiVendor): LlmVendor {
  if (speechOnly(vendor)) throw new Error(`${VENDOR_NAMES[vendor]} offers no language models`);
  return vendor;
}

/** Where a provider's embeddings and audio are: its own address, else the vendor's. */
export const serverBase = (c: { vendor: AiVendor; endpoint: string | null }): string =>
  c.endpoint ?? EMBEDDINGS_BASE[c.vendor] ?? "https://api.openai.com";

/** Who serves embeddings or speech recognition at an address given in the one-step set-up. */
export function embeddingsVendor(url: string | null): AiVendor {
  if (!url || /^https:\/\/api\.openai\.com/i.test(url)) return "openai";
  if (/^https:\/\/api\.mistral\.ai/i.test(url)) return "mistral";
  return "compatible";
}
