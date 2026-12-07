// /llms.txt (llmstxt.org): the handbooks for AI assistants, one list per handbook with every page's
// title, address and description. The pages themselves are the content; this only points to them.
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { HANDBOOKS } from "../handbooks.ts";
import { llmsTxt, summaryOf } from "../seo.mjs";

export const GET: APIRoute = async ({ site }) => {
  const entries = await getCollection("docs", (e) => e.id === "en" || e.id.startsWith("en/"));
  const text = llmsTxt({
    site,
    home: entries.find((e) => e.id === "en")?.data,
    handbooks: HANDBOOKS.map((h) => ({
      id: h.id,
      label: h.label.en,
      start: entries.find((e) => e.id === `en/${h.id}`)?.data,
      pages: entries
        .filter((e) => e.id.startsWith(`en/${h.id}/`))
        .sort((a, b) => (a.data.sidebar.order ?? 0) - (b.data.sidebar.order ?? 0) || a.id.localeCompare(b.id))
        .map((e) => ({ id: e.id, title: e.data.title, description: e.data.description ?? summaryOf(e.body) })),
    })),
  });
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
};
