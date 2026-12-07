// The kit translation tests' shared fixtures: the block bodies, the claims check a base version carries,
// a DeepL stand-in and the sense check's model; used by kits-translate.test.ts and its organisation part.
import type { KitBlockBody } from "@academy/contracts";
import type { DeepL, TranslateOptions } from "../src/integrations/deepl.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";

/** A fenced code block of the German explanation, which must never go to DeepL. */
export const FENCE = '```bash\ngit commit -m "Erster Stand"\n```';
/** The German base block of the Git topic; `n` marks which version of it this is. */
export const body = (n: number): KitBlockBody => ({
  objectives: ["Einen Stand mit `git commit` festhalten"],
  explanation: `Ein Commit hält den Stand fest (Fassung ${n}). Mit \`git commit\` speicherst du ihn.\n\n${FENCE}\n\nMehr unter https://git-scm.com/docs/git-commit.`,
  examples: [],
  exercises: [],
  mistakes: [{ title: "Nichts vorgemerkt", symptom: "`nothing to commit`", fix: "Erst `git add` ausführen." }],
  questions: [
    {
      key: "q1",
      kind: "choice",
      prompt: "Was hält ein Commit fest?",
      options: ["Einen Stand", "Eine Person"],
      correct: [0],
      why: "Ein Commit ist ein Stand.",
    },
  ],
  flashcards: [{ front: "Commit", back: "Ein festgehaltener Stand" }],
  claims: [
    {
      key: "commit",
      sentence: "Ein Commit speichert einen Stand des Projekts.",
      kind: "api",
      sourceUrl: "https://git-scm.com/docs/git-commit",
    },
  ],
  sources: [{ url: "https://git-scm.com/docs/git-commit", title: "git-commit", license: "GPL-2.0", use: "text" }],
});
/** A block of a Spanish course explained in German: the Spanish stays, the German is written anew. */
export const spanish: KitBlockBody = {
  objectives: ["Sich auf Spanisch begrüßen"],
  explanation:
    "„Hola“ sagt man zu allen. Anders als im Deutschen gibt es kein „Guten Tag“ für Fremde: „Buenos días“ bis zum Mittag.",
  examples: [],
  exercises: [],
  mistakes: [
    { title: "„Buenos día“", symptom: "Deutschsprachige lassen das s weg.", fix: "Immer „Buenos días“, mit s." },
  ],
  questions: [
    {
      key: "q1",
      kind: "choice",
      prompt: "Was sagst du morgens?",
      options: ["Buenos días", "Buenas noches"],
      correct: [0],
      why: "„Buenos días“ gilt bis zum Mittag.",
    },
  ],
  flashcards: [{ front: "Hola", back: "Hallo" }],
  claims: [],
  sources: [],
};

/** The claims check of a base version whose claims were all proven, for the body with this hash. */
export const claimsCheck = (hash: string) => ({
  claims: {
    at: new Date().toISOString(),
    bodyHash: hash,
    by: null,
    passed: true,
    notes: "1 of 1 proven",
    results: [{ key: "commit", passed: true, note: "the page says it" }],
  },
});

/** DeepL: puts "EN:" before each part and leaves its <x> pieces alone; remembers the context it got. */
export function fakeDeepl() {
  const calls: { texts: string[]; opts: TranslateOptions }[] = [];
  const deepl = {
    translate: (texts: string[], opts: TranslateOptions) => {
      calls.push({ texts, opts });
      return Promise.resolve(texts.map((t) => ({ text: `EN:${t}`, detected: null })));
    },
  } as unknown as DeepL;
  return { deepl, calls };
}

/** The sense check (openai); the factory may pick any provider for it, DeepL is the author. */
export const picker =
  (answers: ScriptedAnswers): KitModelPicker =>
  () =>
    Promise.resolve({ llm: scriptedLlm(answers, "openai-model"), provider: "openai", model: "openai-model" });
