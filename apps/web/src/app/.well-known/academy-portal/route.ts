import type { NextRequest } from "next/server";
export async function GET(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  const res = await fetch(
    (process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000") +
      "/v1/portal/probe?host=" +
      encodeURIComponent(host),
    { cache: "no-store", signal: AbortSignal.timeout(5000) },
  );
  return new Response(await res.text(), {
    status: res.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
