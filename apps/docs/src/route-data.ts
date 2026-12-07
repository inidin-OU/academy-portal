// Every handbook page with a description for search engines and link previews: its own from the
// front matter, else its first paragraph (src/seo.mjs). Most pages name none, and Starlight then
// leaves the description out.
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { summaryOf, withDescription } from "./seo.mjs";

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  if (route.entry.data.description) return;
  const description = summaryOf(route.entry.body);
  if (description) route.head = withDescription(route.head, description);
});
