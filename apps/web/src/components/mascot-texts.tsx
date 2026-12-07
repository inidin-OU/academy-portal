"use client";

import { isPrepared, LANGUAGES, type MascotTextOrigin, type OrganisationMascotView } from "@academy/contracts";
import { TextsPerLanguage } from "@/components/texts-per-language";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { languageList, type Language } from "@/lib/texts-per-language";

/**
 * An organisation's mascot texts per language (ADR 0376): the About text or a slot's alt texts in
 * every language the platform has for content, named in the person's language. "Translate with
 * DeepL" only when the organisation connected its own DeepL account.
 */
export function MascotTexts({
  view,
  token,
  kind,
  texts,
  origin,
  required,
  readOnly,
  busy,
  hint,
  saveLabel,
  cancel,
  save,
}: {
  view: OrganisationMascotView;
  token: string;
  kind: "about" | "alt";
  texts: Record<string, string>;
  origin: MascotTextOrigin | null | undefined;
  required?: string[];
  readOnly: boolean;
  busy: boolean;
  hint?: string;
  saveLabel: string;
  cancel?: () => void;
  save: (texts: Record<string, string>, origin: MascotTextOrigin) => void;
}) {
  const { locale } = useI18n();
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([locale], { type: "language" });
  } catch {
    names = null;
  }
  const name = (code: string) => names?.of(code) ?? (isPrepared(code) ? LANGUAGES[code].native : code);
  const platform: Language[] = view.registry.languages.map((code) => ({
    code,
    name: name(code),
    deepl: isPrepared(code),
  }));
  return (
    <TextsPerLanguage
      languages={languageList(platform, texts, name)}
      texts={texts}
      origin={origin}
      preferred={locale.slice(0, 2)}
      max={kind === "about" ? view.limits.about : view.limits.alt}
      multiline={kind === "about"}
      required={required}
      readOnly={readOnly}
      busy={busy}
      translate={
        view.deepl ? (from, text, to) => api.translateOrganisationMascotText(token, { kind, from, text, to }) : null
      }
      hint={hint}
      saveLabel={saveLabel}
      cancel={cancel}
      save={save}
    />
  );
}
