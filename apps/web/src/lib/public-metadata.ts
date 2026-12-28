// Public pages' metadata from the API, fetched on the server with the page request's id.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { apiUrlFor } from "./api-base";
import { getPortalContext } from "./portal-server";
import { requestIdHeader } from "./request-id";

/**
 * Server side only: page metadata (title, description, preview image) for the public pages, read
 * from the public API so search engines and link previews see the organisation, course or trainer.
 */

/** Where the server finds the API: API_INTERNAL_URL, NEXT_PUBLIC_API_URL, or derived like the browser does. */
async function apiBase(): Promise<string> {
  const configured = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured;
  const h = await headers();
  const first = (v: string | null) => v?.split(",")[0]?.trim() || null;
  const host = (first(h.get("x-forwarded-host")) ?? first(h.get("host")) ?? "localhost").replace(/:\d+$/, "");
  return apiUrlFor(`${first(h.get("x-forwarded-proto")) ?? "http"}:`, host);
}

/** A public API document, or null when it is missing (unpublished, unknown) or the API can't be reached. */
export async function fetchPublic<T>(path: string): Promise<{ data: T; api: string } | null> {
  const api = await apiBase();
  try {
    // The page's request id goes along, so the API's lines name it too (ADR 0667).
    const res = await fetch(`${api}${path}`, {
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
      headers: requestIdHeader(await headers()),
    });
    if (!res.ok) return null;
    return { data: (await res.json()) as T, api };
  } catch {
    return null;
  }
}

/** Title, description and preview image; `image` is relative to the API. The site's name is the operator's product (ADR 0269). */
export async function publicMetadata({
  title,
  description,
  image,
  api,
}: {
  title: string;
  description?: string;
  image?: string | null;
  api: string;
}): Promise<Metadata> {
  const siteName = (await getPortalContext()).operator.product;
  const text = description?.replace(/\s+/g, " ").trim().slice(0, 300) || undefined;
  const images = image ? [{ url: `${api}${image}` }] : undefined;
  return {
    title,
    description: text,
    openGraph: { title, description: text, images, siteName, type: "website" },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title,
      description: text,
      images: images?.map((i) => i.url),
    },
  };
}

/** For pages that don't exist publicly: keep them out of search results. */
export async function hiddenMetadata(): Promise<Metadata> {
  return { title: (await getPortalContext()).operator.product, robots: { index: false, follow: false } };
}
