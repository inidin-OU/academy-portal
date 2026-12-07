import { languageName as nameOf } from "@academy/contracts";

/** A language's English name from its code with or without region ("fr-CA" → "French"), for prompts. */
export const languageName = (code: string) => nameOf(code.slice(0, 2));
