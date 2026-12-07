// The docs site (ADR 0274): the public handbooks in src/content/docs, one sidebar and one search
// scope per handbook. Static output, served by nginx on the docs host of the installation.
import sitemap from "@astrojs/sitemap";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightOpenAPI, { createOpenAPISidebarGroup } from "starlight-openapi";
import starlightSidebarTopics from "starlight-sidebar-topics";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HANDBOOKS } from "./src/handbooks.ts";
import { sidebarItems } from "./src/sidebar-groups.mjs";
import { inSitemap } from "./src/seo.mjs";

// The product's name and logo from the operator's data (scripts/brand.mjs); without them a plain title.
const brandFile = new URL("./src/brand/brand.json", import.meta.url);
const brand = existsSync(brandFile) ? JSON.parse(readFileSync(brandFile, "utf8")) : { product: null, logo: null };

// Only the site's own files: Starlight's small inline scripts and styles, the search's WebAssembly,
// pictures also as data: addresses. Forms and other sites' frames have no place here.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

// The automation API's reference, generated from docs/integrations/openapi-v1.json (kept current by
// apps/api/test/openapi.test.ts), as a group in the handbook develop.
const apiReference = createOpenAPISidebarGroup();

export default defineConfig({
  // The address of the site, set by the deploy; the code names no operator (ADR 0269). Without it
  // the pages work the same, only the sitemap and canonical links are left out.
  site: process.env.DOCS_SITE_URL || undefined,
  integrations: [
    // Starlight's own sitemap, without the forwarding pages of the old /de/ addresses (src/seo.mjs);
    // Starlight leaves its own out when this one is there.
    sitemap({ filter: inSitemap }),
    starlight({
      title: brand.product ? `${brand.product} handbooks` : "Academy handbooks",
      ...(brand.logo
        ? { logo: { src: `./src/brand/${brand.logo.file}`, alt: brand.logo.alt, replacesTitle: true } }
        : {}),
      favicon: "/favicon.ico",
      // Everything the pages load comes from the site itself (ADR 0274): no fonts, scripts or pictures
      // from third parties, which would hand them the reader's address. The browser holds the pages to it.
      head: [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP } }],
      // The Academy's look (ADR 0274): its font and colours (src/styles/academy.css).
      customCss: ["@fontsource-variable/inter", "./src/styles/academy.css"],
      // English only for the beta and the first release (ADR 0274); /de/… leads to the English page
      // (src/pages/de/[...slug].astro). The address keeps /en/, so a later language needs no new links.
      defaultLocale: "en",
      locales: { en: { label: "English", lang: "en" } },
      lastUpdated: false,
      // A description for every page, from its first paragraph where it names none (src/route-data.ts).
      routeMiddleware: "./src/route-data.ts",
      pagination: true,
      // Who runs the site under every page (Footer, src/footer.mjs) and a theme choice kept only when
      // the reader makes one (ThemeSelect).
      components: {
        Footer: "./src/components/Footer.astro",
        PageTitle: "./src/components/PageTitle.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
      },
      plugins: [
        starlightOpenAPI([
          {
            base: "en/develop/api",
            schema: "../../docs/integrations/openapi-v1.json",
            sidebar: { label: "API reference", group: apiReference, operations: { badges: true } },
          },
        ]),
        starlightSidebarTopics(
          HANDBOOKS.map((h) => ({
            id: h.id,
            label: h.label,
            icon: h.icon,
            link: `${h.id}/`,
            // Each handbook's pages in groups (src/sidebar-groups.mjs).
            items: sidebarItems(h.id, { "@api": apiReference }),
          })),
          // The start pages ask what the reader wants to do; they belong to no handbook.
          { exclude: ["en"], topics: { develop: ["/en/develop/api", "/en/develop/api/**"] } },
        ),
      ],
    }),
  ],
  redirects: { "/": "/en/" },
  vite: {
    // Starlight's search with the handbook filter (src/pagefind-ui.js).
    resolve: {
      alias: [
        {
          find: /^@pagefind\/default-ui$/,
          replacement: fileURLToPath(new URL("./src/pagefind-ui.js", import.meta.url)),
        },
      ],
    },
  },
});
