// The presentations list's parts: the template and design choices of a new presentation as plain render
// functions, and what a failed PowerPoint import says.
import type { SlideDesignChoices } from "@academy/contracts";
import { DesignPreview } from "@/components/presentations/design-preview";
import { templates, type Template } from "@/lib/deck";
import type { useI18n } from "@/lib/i18n";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** The templates a new presentation starts from, the chosen one marked. */
export function templatesElement(t: T, template: Template, setTemplate: (x: Template) => void) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-3">
      <legend className="mb-2 text-sm font-medium">{t("studio.presentations.create.template")}</legend>
      {templates.map((x) => (
        <label
          key={x}
          className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${template === x ? "border-teal-500 bg-teal-50 dark:bg-teal-950/30" : "border-slate-200 dark:border-slate-700"}`}
        >
          <input
            type="radio"
            name="template"
            className="mt-0.5 accent-brand-600"
            checked={template === x}
            onChange={() => setTemplate(x)}
          />
          <span>
            <span className="block font-medium">{t(`studio.presentations.create.templates.${x}`)}</span>
            <span className="block text-xs text-slate-500">{t(`studio.presentations.create.hints.${x}`)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** What the design choice shows: the designs, the chosen one, the title for the previews and the design's name. */
export interface DesignsOf {
  choices: SlideDesignChoices;
  design: string;
  setDesign: (id: string) => void;
  title: string;
  designName: (d: SlideDesignChoices["designs"][number]) => string;
}

/** The slide designs a new presentation can take, each previewed with its title, or none. */
export function designsElement(t: T, { choices, design, setDesign, title, designName }: DesignsOf) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <legend className="mb-2 text-sm font-medium">{t("studio.presentations.designs.choose")}</legend>
      {choices.designs.map((d) => (
        <label
          key={d.id}
          className={`cursor-pointer space-y-1.5 rounded-lg border p-2 text-sm ${design === d.id ? "border-teal-500 bg-teal-50 dark:bg-teal-950/30" : "border-slate-200 dark:border-slate-700"}`}
        >
          <DesignPreview design={d} title={title.trim() || designName(d)} />
          <span className="flex items-center gap-2">
            <input
              type="radio"
              name="design"
              className="accent-brand-600"
              checked={design === d.id}
              onChange={() => setDesign(d.id)}
            />
            {designName(d)}
          </span>
        </label>
      ))}
      <label
        className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${design === "none" ? "border-teal-500 bg-teal-50 dark:bg-teal-950/30" : "border-slate-200 dark:border-slate-700"}`}
      >
        <input
          type="radio"
          name="design"
          className="accent-brand-600"
          checked={design === "none"}
          onChange={() => setDesign("none")}
        />
        {t("studio.presentations.designs.none")}
      </label>
    </fieldset>
  );
}

/** What a failed PowerPoint import says: not a .pptx, too large, no slides, or the error itself. */
export function importError(t: T, err: unknown, errorText: (err: unknown) => string) {
  const message = err instanceof Error ? err.message : "";
  return message.includes("not a .pptx")
    ? t("studio.presentations.import.notPptx")
    : message.includes("too large")
      ? t("studio.presentations.import.tooLarge")
      : message.includes("no slides")
        ? t("studio.presentations.import.empty")
        : errorText(err);
}
