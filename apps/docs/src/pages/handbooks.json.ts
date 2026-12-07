// Every public handbook as one file, for programs that answer from it, such as the marketing site's
// assistant (ADR 0274): per language and handbook its pages with title, text (Markdown) and address.
// Built with the site; the address of the site comes from DOCS_SITE_URL, without it paths stay relative.
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { HANDBOOKS } from "../handbooks.ts";

// English only (ADR 0274); the list stays, so readers of the file need no change for a later language.
const LOCALES = ["en"] as const;

export const GET: APIRoute = async ({ site }) => {
  const entries = await getCollection("docs");
  const address = (path: string) => (site ? new URL(path, site).href : path);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const languages = LOCALES.map((locale) => ({
    locale,
    handbooks: HANDBOOKS.map((h) => {
      const start = byId.get(`${locale}/${h.id}`);
      const pages = entries
        .filter((e) => e.id.startsWith(`${locale}/${h.id}/`))
        .sort((a, b) => (a.data.sidebar.order ?? 0) - (b.data.sidebar.order ?? 0))
        .map((e) => ({
          id: e.id.split("/").pop(),
          title: e.data.title,
          url: address(`/${e.id}/`),
          markdown: e.body ?? "",
        }));
      return {
        id: h.id,
        title: start?.data.title ?? h.label[locale],
        intro: start?.body?.trim() ?? "",
        url: address(`/${locale}/${h.id}/`),
        pages,
      };
    }),
  }));
  return Response.json({ generated: new Date().toISOString(), languages });
};
