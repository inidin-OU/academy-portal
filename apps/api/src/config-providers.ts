/**
 * The outside providers' addresses (payments, pictures, model lists, DeepL, web search, AI video), the platform's
 * payment accounts and the control database: parts of `Config`. The addresses change only for test doubles.
 */
import type { FetchLimits } from "./commons/fetch.js";
import type { StripeConfig } from "./payments/stripe.js";
import type { MollieConfig } from "./payments/mollie.js";
import type { MangopayConfig } from "./payments/mangopay.js";
import type { AdyenConfig } from "./payments/adyen.js";
import type { VivaConfig } from "./payments/viva.js";

/** The providers' addresses and the knowledge base's workers, as config.ts has parsed them. */
interface ProvidersEnv {
  STRIPE_API_URL: string;
  MOLLIE_API_URL: string;
  MOLLIE_OAUTH_URL: string;
  MANGOPAY_API_URL: string;
  ADYEN_API_URL: string;
  VIVA_API_URL: string;
  BFL_API_URL: string;
  GEMINI_IMAGES_URL: string;
  FIREFLY_API_URL: string;
  ADOBE_IMS_URL: string;
  OPENAI_IMAGES_URL: string;
  PEXELS_API_URL: string;
  PIXABAY_API_URL: string;
  ANTHROPIC_API_URL: string;
  OPENAI_API_URL: string;
  MISTRAL_API_URL: string;
  GEMINI_API_URL: string;
  DEEPL_API_URL?: string;
  MOJEEK_API_URL: string;
  BRAVE_SEARCH_API_URL: string;
  COMMONS_FETCH_ALLOW_PRIVATE: boolean;
  COMMONS_WORKERS: number;
  WIKIMEDIA_COMMONS_URL: string;
  HEYGEN_API_URL: string;
  SYNTHESIA_API_URL: string;
  SYNTHESIA_UPLOAD_URL: string;
  SYNTHESIA_DEVELOPER_URL: string;
  LIVEAVATAR_API_URL: string;
  AI_VIDEO_WORKERS: number;
}

/** The control database and the analytics job, as config.ts has parsed them. */
interface AccountsEnv {
  DATABASE_URL: string;
  CONTROL_DATABASE_URL?: string;
  BKT_FIT_HOURS: number;
}

/** `stripeApiUrl` to `aiVideo`: where the API reaches each outside provider. */
export function providerSettings(parsed: ProvidersEnv) {
  return {
    /** Stripe API base for every account (test doubles only). */
    stripeApiUrl: parsed.STRIPE_API_URL.replace(/\/$/, ""),
    /** Mollie's API and OAuth hosts (test doubles only). */
    mollieApiUrl: parsed.MOLLIE_API_URL.replace(/\/$/, ""),
    mollieOauthUrl: parsed.MOLLIE_OAUTH_URL.replace(/\/$/, ""),
    /** Mangopay's API host for a test double; empty: the sandbox or production. */
    mangopayApiUrl: parsed.MANGOPAY_API_URL.replace(/\/$/, ""),
    /** One host for Adyen's APIs in a test double; empty: Adyen's own hosts. */
    adyenApiUrl: parsed.ADYEN_API_URL.replace(/\/$/, ""),
    /** One host for Viva's APIs in a test double; empty: Viva's own hosts. */
    vivaApiUrl: parsed.VIVA_API_URL.replace(/\/$/, ""),
    images: {
      bflUrl: parsed.BFL_API_URL.replace(/\/$/, ""),
      openaiUrl: parsed.OPENAI_IMAGES_URL.replace(/\/$/, ""),
      pexelsUrl: parsed.PEXELS_API_URL.replace(/\/$/, ""),
      pixabayUrl: parsed.PIXABAY_API_URL.replace(/\/$/, ""),
      geminiUrl: parsed.GEMINI_IMAGES_URL.replace(/\/$/, ""),
      fireflyUrl: parsed.FIREFLY_API_URL.replace(/\/$/, ""),
      adobeImsUrl: parsed.ADOBE_IMS_URL.replace(/\/$/, ""),
    },
    /** Where the models a key may use are listed (Admin → Integrations → Prüfen); bases for test doubles. */
    modelLists: {
      anthropicUrl: parsed.ANTHROPIC_API_URL.replace(/\/$/, ""),
      openaiUrl: parsed.OPENAI_API_URL.replace(/\/$/, ""),
      mistralUrl: parsed.MISTRAL_API_URL.replace(/\/$/, ""),
      geminiUrl: parsed.GEMINI_API_URL.replace(/\/$/, ""),
    },
    /** DeepL API base for every key, or null to pick api.deepl.com / api-free.deepl.com by the key. */
    deeplUrl: parsed.DEEPL_API_URL ? parsed.DEEPL_API_URL.replace(/\/$/, "") : null,
    /** The shared knowledge base of the course factory (ADR 0123): web search and reading pages. */
    commons: {
      search: {
        mojeekUrl: parsed.MOJEEK_API_URL.replace(/\/$/, ""),
        braveUrl: parsed.BRAVE_SEARCH_API_URL.replace(/\/$/, ""),
      },
      fetch: {
        timeoutMs: 20_000,
        maxBytes: 10 * 1024 * 1024,
        allowPrivate: parsed.COMMONS_FETCH_ALLOW_PRIVATE,
      } as FetchLimits,
      workers: parsed.COMMONS_WORKERS,
      // The source agent's budgets: the console's (operator/settings.ts), these its defaults.
      verifyMonthlyEur: 5,
      scoutMonthlyEur: 5,
      wikimediaUrl: parsed.WIKIMEDIA_COMMONS_URL.replace(/\/$/, ""),
    },
    aiVideo: {
      heygenUrl: parsed.HEYGEN_API_URL.replace(/\/$/, ""),
      synthesiaUrl: parsed.SYNTHESIA_API_URL.replace(/\/$/, ""),
      synthesiaUploadUrl: parsed.SYNTHESIA_UPLOAD_URL.replace(/\/$/, ""),
      synthesiaDeveloperUrl: parsed.SYNTHESIA_DEVELOPER_URL.replace(/\/$/, ""),
      liveAvatarUrl: parsed.LIVEAVATAR_API_URL.replace(/\/$/, ""),
      workers: parsed.AI_VIDEO_WORKERS,
    },
  };
}

/** `stripe` to `bktFitHours`: the platform's payment accounts (read from the database), the control database. */
export function accountSettings(parsed: AccountsEnv) {
  return {
    /**
     * The platform's Stripe account as last read from the database (payments/platform-stripe.ts).
     * Left out, the database decides; a value given here (test doubles) stays fixed.
     */
    stripe: undefined as StripeConfig | null | undefined,
    /** The platform's Mollie account as last read from the database (payments/platform-mollie.ts, ADR 0205). */
    mollie: null as MollieConfig | null,
    /** The platform's Mangopay account as last read from the database (payments/platform-mangopay.ts, ADR 0205). */
    mangopay: null as MangopayConfig | null,
    /** The platform's Adyen account as last read from the database (payments/platform-adyen.ts, ADR 0205). */
    adyen: null as AdyenConfig | null,
    /** The platform's Viva.com accounts as last read from the database (payments/platform-viva.ts, ADR 0205). */
    viva: null as VivaConfig | null,
    controlDatabaseUrl: parsed.CONTROL_DATABASE_URL ?? parsed.DATABASE_URL,
    bktFitHours: parsed.BKT_FIT_HOURS,
  };
}
