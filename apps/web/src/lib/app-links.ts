/** The learning app's verified app links as the API has them (ADR 0343); null when it can't be asked. */
export async function appLinks(): Promise<{ android: unknown[]; apple: { applinks: { details: unknown[] } } } | null> {
  const res = await fetch(`${process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000"}/v1/oauth/app-links`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  return res?.ok ? res.json() : null;
}

/** JSON as the phones read it: no redirect, application/json, kept for an hour. */
export const linksResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
  });
export const noLinks = () =>
  new Response("Not found\n", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
