// Starlight's search, scoped to the handbook one is reading (ADR 0274). Vite maps Starlight's
// import of @pagefind/default-ui here (astro.config.mjs); this class only adds the handbook
// filter, ticked when the search opens. Unticking it searches every handbook.
import { PagefindUI as Base } from "@pagefind/default-ui/npm_dist/mjs/ui-core.mjs";

export class PagefindUI extends Base {
  constructor(options) {
    // The page names its handbook (src/components/PageTitle.astro), e.g. "Handbuch:Lernen".
    const mark = document.querySelector("[data-pagefind-filter]")?.getAttribute("data-pagefind-filter");
    const [key, value] = mark ? mark.split(":") : [];
    super({ ...options, openFilters: key ? [key] : [] });
    if (key && value) this.triggerFilters({ [key]: [value] });
  }
}
