import { locales, type SpeechLanguagesView } from "@academy/contracts";
import { readsIn } from "./audio.js";
import type { ChainLink } from "./connections.js";

/**
 * The language the assistants speak with a person (ADR 0238): their portal language when one of the
 * providers reading the companion's answers reads it, else English, so text and voice stay in one
 * language. Without any speech output there is nothing to read, and they write in the person's language.
 */
export async function agentLanguage(
  links: ChainLink[],
  wanted: string,
): Promise<{ language: string; wanted: string; fallback: boolean }> {
  if (!links.length || wanted.slice(0, 2) === "en") return { language: wanted, wanted, fallback: false };
  for (const link of links) if (await readsIn(link, wanted)) return { language: wanted, wanted, fallback: false };
  return { language: "en", wanted, fallback: true };
}

/** For a side's AI set-up: which of the 22 languages its speech output reads, and with which providers. */
export async function speechLanguages(links: ChainLink[]): Promise<SpeechLanguagesView> {
  const languages = await Promise.all(
    locales.map(async (code) => {
      const vendors = [
        ...new Set(
          (await Promise.all(links.map(async (l) => ((await readsIn(l, code)) ? l.vendor : null)))).filter(
            (v) => v !== null,
          ),
        ),
      ];
      return { code, reads: !links.length || vendors.length > 0, vendors };
    }),
  );
  return { speech: links.length > 0, languages };
}
