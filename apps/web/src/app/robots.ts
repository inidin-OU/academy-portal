import type { MetadataRoute } from "next";

/**
 * /robots.txt: nothing of the portal is for search engines or AI crawlers. Everything here is signed
 * in (the owner's rule: only the marketing site and the handbooks are public), and the few pages
 * reachable without signing in (the way in, a shared badge, protocol endpoints) are no pages to find.
 * The marketing site has its own robots.txt and sitemap (its docs/seo.md).
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
