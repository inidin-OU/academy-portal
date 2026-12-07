/**
 * DeepL for the catalogs (ADR 0240): XML texts with their context, the language's polite form where
 * DeepL has one, else an instruction; `<ph/>`, `<num>` and `<keep>` are left as they are.
 */
export interface DeepLRun {
  key: string;
  /** Characters sent (DeepL bills these; context is free). */
  billed: number;
}

/** Languages DeepL takes `formality` for (`GET /v3/languages`). */
const FORMALITY = new Set(["de", "fr", "es", "it", "nl", "pl", "pt"]);

export function deeplTarget(locale: string): string {
  return ({ en: "EN-GB", pt: "PT-PT" } as Record<string, string>)[locale] ?? locale.toUpperCase();
}

export async function translate(
  run: DeepLRun,
  texts: string[],
  locale: string,
  context: string,
  extra: string[] = [],
): Promise<string[]> {
  const host = run.key.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
  const formal = FORMALITY.has(locale);
  const body = {
    text: texts,
    source_lang: "EN",
    target_lang: deeplTarget(locale),
    tag_handling: "xml",
    ignore_tags: ["ph", "num", "keep"],
    preserve_formatting: true,
    model_type: "quality_optimized",
    context,
    ...(formal ? { formality: "prefer_more" } : {}),
    custom_instructions: [
      "This is user-interface text of an online learning portal. Translate the meaning, as a native speaker would write it, concise and natural; never word by word.",
      ...(formal ? [] : ["Address the reader with the polite, formal form of 'you' throughout."]),
      ...extra,
    ],
  };
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${host}/v2/translate`, {
      method: "POST",
      headers: { Authorization: `DeepL-Auth-Key ${run.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      run.billed += texts.reduce((n, t) => n + t.length, 0);
      return ((await res.json()) as { translations: { text: string }[] }).translations.map((t) => t.text);
    }
    // Too many requests or a passing fault: wait and try again, a few times.
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`DeepL ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
