// The portal's context for the host a page is asked for, fetched on the server once per request with its request id.
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { PortalContext } from "@academy/contracts";
import { requestIdHeader } from "./request-id";
/** Only this operator-configured loopback service is fetched; never the caller's host. */
export const getPortalContext = cache(async (): Promise<PortalContext> => {
  const h = await headers();
  const host = (h.get("host") ?? "localhost").toLowerCase().replace(/:\d+$/, "");
  const res = await fetch(
    (process.env.ACADEMY_INTERNAL_API_URL ?? "http://127.0.0.1:4000") +
      "/v1/portal/context?host=" +
      encodeURIComponent(host),
    // The page's request id goes along, so the API's lines name it too (ADR 0667).
    { cache: "no-store", signal: AbortSignal.timeout(5000), headers: requestIdHeader(h) },
  );
  if (!res.ok) notFound();
  return res.json() as Promise<PortalContext>;
});
