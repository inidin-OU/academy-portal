import { linksResponse, noLinks } from "@/lib/app-links";

/**
 * WebAuthn related origins (ADR 0501): after a move to another domain the old host serves this file,
 * so that browsers let the web app's new address use the passkeys made for the old one. The list is
 * the API's configuration (PASSKEY_ORIGINS); without a move there is none.
 */
export async function GET() {
  const res = await fetch(
    `${process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000"}/v1/auth/passkey/related-origins`,
    { cache: "no-store", signal: AbortSignal.timeout(5000) },
  ).catch(() => null);
  return res?.ok ? linksResponse(await res.json()) : noLinks();
}
