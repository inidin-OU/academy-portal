import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { I18nProvider, useI18n } from "./index";

it("includes public content and English messages in server HTML before browser locale detection", () => {
  function PublicContent() {
    const { locale, t } = useI18n();
    return createElement(
      "main",
      { lang: locale },
      createElement("h1", null, "Learn more. Make it yours."),
      t("nav.myCourses"),
    );
  }
  const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(PublicContent)));
  expect(html).toContain('<main lang="en">');
  expect(html).toContain("Learn more. Make it yours.");
  expect(html).toContain("My courses");
});
