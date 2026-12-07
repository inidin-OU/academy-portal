// /robots.txt: the handbooks are public and meant to be found, by search engines and AI assistants
// alike; the old /de/ addresses are only forwarding pages (noindex, left out of the sitemap). The
// sitemap's address comes from DOCS_SITE_URL; without it the file names none.
import type { APIRoute } from "astro";
import { robotsTxt } from "../seo.mjs";

export const GET: APIRoute = ({ site }) =>
  new Response(robotsTxt(site), { headers: { "content-type": "text/plain; charset=utf-8" } });
