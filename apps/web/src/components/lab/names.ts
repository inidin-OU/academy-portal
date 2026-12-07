import { labLanguageNames, type LabProjectLanguage } from "@academy/contracts";

/** The name of a project's language; a web project and a workplace lab (ADR 0549) are named in the reader's language. */
export function projectLanguageName(
  language: LabProjectLanguage,
  t: (key: "lab.web" | "lab.workplace") => string,
): string {
  if (language === "web") return t("lab.web");
  if (language === "workplace") return t("lab.workplace");
  return labLanguageNames[language];
}
