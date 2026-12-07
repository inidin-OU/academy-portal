/**
 * Where to report a vulnerability (RFC 9116, ADR 0322): the installation's security contact, as the
 * API has it (the admin console's security contact). Not found until one is set.
 */
export async function GET() {
  const res = await fetch(`${process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000"}/v1/security.txt`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!res?.ok)
    return new Response("Not found\n", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  return new Response(await res.text(), {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
  });
}
