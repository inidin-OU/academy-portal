import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { PortalContext } from "@academy/contracts";
/** Only this operator-configured loopback service is fetched; never the caller's host. */
export const getPortalContext = cache(async (): Promise<PortalContext> => {
  const h = await headers();
  const host = (h.get("host") ?? "localhost").toLowerCase().replace(/:\d+$/, "");
  const res = await fetch(
    (process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000") +
      "/v1/portal/context?host=" +
      encodeURIComponent(host),
    { cache: "no-store", signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) notFound();
  return res.json() as Promise<PortalContext>;
});
