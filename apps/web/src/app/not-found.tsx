"use client";

import { usePathname } from "next/navigation";
import { MascotErrorPage } from "@/components/mascot/error-page";
import { useI18n } from "@/lib/i18n";

/**
 * A page that doesn't exist (404), with the mascot's oops pose and a way back (ADR 0368). /explore,
 * the course catalogue the portal had before the split, says it isn't published yet: the site's menu
 * linked it, and browsers keep the site's permanent redirect here. The catalogue is the
 * site's (its app/explore), never a public page of the portal.
 */
export default function NotFound() {
  const { t } = useI18n();
  const catalogue = /^\/explore(\/|$)/.test(usePathname() ?? "");
  return catalogue ? (
    <MascotErrorPage title={t("mascot.notFound.catalogueTitle")} text={t("mascot.notFound.catalogueText")} />
  ) : (
    <MascotErrorPage title={t("mascot.notFound.title")} text={t("mascot.notFound.text")} />
  );
}
