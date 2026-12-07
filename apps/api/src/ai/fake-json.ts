/**
 * The fake provider's JSON answers, one function per feature: deterministic values that drive the tests. Kept in
 * tables the provider looks up in a fixed order, so that a feature is always answered by the same function.
 */
import type { JsonRequest } from "./provider.js";

/** The first sentence of a text (or its first 160 characters), as the fake model quotes it. */
export const firstSentence = (text: string) => (text.match(/^[^.!?]+[.!?]/)?.[0] ?? text.slice(0, 160)).trim();

/** One feature's fake answer to a JSON request. */
type Fake = (req: JsonRequest<unknown>) => unknown;
type Feature = JsonRequest<unknown>["feature"];

/** A goal when the learner says what they want; "forget" drops the first note. */
function companionMemory(req: JsonRequest<unknown>) {
  const said = req.prompt.match(/^Learner: (.*)$/m)?.[1] ?? "";
  const goal = said.match(/\b(?:I want to|I'd like to|ich möchte|ich will)\s+([^.!?]+)/i)?.[1];
  return {
    add: goal ? [{ kind: "goal", text: `Wants to ${goal.trim()}.` }] : [],
    update: [],
    remove: /\bforget\b|vergiss/i.test(said) && /^m1 /m.test(req.prompt) ? ["m1"] : [],
  };
}

/** Area first (choices), then the level (a scale), then the summary; a confirmed summary ends it. */
function companionPlan(req: JsonRequest<unknown>) {
  const known = JSON.parse(req.prompt.match(/<wish>\n(.*)\n<\/wish>/)?.[1] ?? "{}") as Record<string, unknown>;
  const now = req.prompt.match(/^Learner now: (.*)$/m)?.[1] ?? "";
  const wish: Record<string, unknown> = {
    topic: null,
    goal: null,
    purpose: null,
    area: null,
    technologies: [],
    level: null,
    prior: null,
    hoursPerWeek: null,
    deadline: null,
    language: "en",
    formats: [],
    context: null,
    kind: "subject",
    targetLanguage: null,
    helpLanguage: null,
    knownLanguages: [],
    ...known,
  };
  wish.topic ??= now.slice(0, 80);
  if (!wish.area && /frontend|backend|fullstack|builder/i.test(now)) wish.area = now;
  if (wish.area && !wish.level && /^[1-5]$/.test(now.trim()))
    wish.level = Number(now) <= 2 ? "beginner" : Number(now) === 3 ? "intermediate" : "advanced";
  const none = { question: "", options: [], low: "", high: "", mood: "curious" };
  return /confirmed the summary/.test(req.prompt)
    ? { ...none, mood: "thanks", text: "Thank you. I'll look for fitting courses now.", element: "none", wish }
    : !wish.area
      ? {
          ...none,
          text: "Websites are a wide field. What do you want to be able to do in the end?",
          element: "choice",
          question: "What do you want to be able to do?",
          options: [
            { label: "Design and build pages (frontend)", hint: "What people see in the browser.", icon: "layout" },
            { label: "Data, logins and servers (backend)", hint: "What runs behind the page.", icon: "server" },
            { label: "I don't know yet", hint: "We find out together.", icon: "nonsense" },
          ],
          wish,
        }
      : !wish.level
        ? {
            ...none,
            text: "How well do you know HTML already?",
            element: "scale",
            question: "How well do you know HTML?",
            low: "Not at all",
            high: "Very well",
            wish,
          }
        : { ...none, text: "Here is what I understood.", element: "summary", question: "Does this fit?", wish };
}

/** Every course fits; the first well, the others partly. */
function companionMatch(req: JsonRequest<unknown>) {
  const ids = [...req.prompt.matchAll(/^(c\d+): /gm)].map((m) => m[1]!);
  return {
    text: ids.length ? "Here is what I found for you." : "No course fits this yet.",
    courses: ids.map((id, i) => ({
      id,
      fit: i === 0 ? "good" : "partly",
      reason: "It teaches what you want.",
      gap: i === 0 ? "" : "It leaves out the second half.",
    })),
  };
}

/** One question per passage: which sentence comes from it? The first option is right. */
function companionPlacement(req: JsonRequest<unknown>) {
  const count = Number(req.prompt.match(/exactly (\d+) questions/)?.[1] ?? 3);
  return {
    questions: req.sources.slice(0, count).map((s, i) => ({
      prompt: `Which is true about ${s.title}?`,
      options: [s.text.slice(0, 60), "Something else", "Neither"],
      correct: 0,
      explanation: "The source says so.",
      passage: i,
    })),
  };
}

/** What the learner first asked. */
function companionSummary(req: JsonRequest<unknown>) {
  const first = req.prompt.match(/^Learner: (.*)$/m)?.[1] ?? "";
  return { summary: `Asked about: ${first.slice(0, 120)}` };
}

/** Facts when asked to research; bullets onto "slide N" (or "Folie N") when named; a picture when asked for one. */
function slideAssistant(req: JsonRequest<unknown>) {
  const last = req.prompt;
  const slide = Number(last.match(/(?:slide|Folie) (\d+)/i)?.[1] ?? 0) || null;
  const empty = { heading: null, bullets: [], paragraph: null, prompt: null, image: null, table: [] };
  const table = /table|Tabelle/i.test(last);
  return {
    reply: slide ? `Done: slide ${slide}.` : "Here is what I know.",
    facts: /fact|Fakt/i.test(last) ? ["First fact.", "Second fact."] : [],
    actions: [
      ...(slide && table
        ? [
            {
              ...empty,
              type: "add_table",
              slide,
              table: [
                ["Year", "Cases"],
                ["2024", "12"],
                ["2025", "9"],
              ],
            },
          ]
        : []),
      ...(slide && !table && !/picture|Bild/i.test(last)
        ? [{ ...empty, type: "add_text", slide, bullets: ["First point", "Second point"] }]
        : []),
      ...(/picture|Bild/i.test(last)
        ? [{ ...empty, type: "propose_image", slide, prompt: "A friendly illustration of a first-aid kit" }]
        : []),
    ],
  };
}

/** One card per sentence of the text, as many as asked. */
function flashcards(req: JsonRequest<unknown>) {
  const count = Number(req.prompt.match(/exactly (\d+) flashcards/)?.[1] ?? 3);
  const sentences = (req.sources[0]?.text ?? "").split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10);
  return {
    cards: Array.from({ length: Math.min(count, Math.max(sentences.length, 1)) }, (_, i) => ({
      front: `What does the text say (${i + 1})?`,
      back: sentences[i] ?? "Nothing.",
    })),
  };
}

/** Answers returned as they are, without the schema check. */
export const UNCHECKED_FAKES: ReadonlyMap<Feature, Fake> = new Map<Feature, Fake>([
  ["companion_memory", companionMemory],
  ["companion_plan", companionPlan],
  ["companion_match", companionMatch],
  ["companion_placement", companionPlacement],
  ["companion_summary", companionSummary],
  ["slide_assistant", slideAssistant],
  ["flashcards", flashcards],
]);

/** One question per passage: which statement comes from the material? */
function practice(req: JsonRequest<unknown>) {
  const count = Number(req.prompt.match(/exactly (\d+) questions/)?.[1] ?? 3);
  const passages = req.sources.length
    ? req.sources
    : [{ title: "General", uri: "", text: "Review the course material." }];
  return {
    questions: Array.from({ length: count }, (_, i) => {
      const p = passages[i % passages.length]!;
      return {
        prompt: `Which statement matches "${p.title}"?`,
        options: [firstSentence(p.text), "None of the course material covers this."],
        correctOptionIndexes: [0],
        explanation: `From "${p.title}".`,
      };
    }),
  };
}

/** One sheet named after the request: a note, a table, and a quote of the first search result. */
function canvasPlan(req: JsonRequest<unknown>) {
  const request = req.prompt.split("Request:\n")[1]?.trim() ?? "";
  return {
    reply: `Placed a sheet on "${request.slice(0, 60)}".`,
    template: null,
    fill: null,
    sheets: [
      {
        name: request.slice(0, 60) || "Ideas",
        items: [
          { kind: "note", text: "First idea", color: "yellow" },
          {
            kind: "table",
            rows: [
              ["Aspect", "Note"],
              ["One", "Two"],
            ],
          },
          ...(req.sources.length ? [{ kind: "source", ref: 1, text: firstSentence(req.sources[0]!.text) }] : []),
        ],
      },
    ],
  };
}

/** One scene per passage, spoken from its first sentence. */
function videoScript(req: JsonRequest<unknown>) {
  const count = Number(req.prompt.match(/exactly (\d+) scenes?/)?.[1] ?? 1);
  const passages = req.sources.length ? req.sources : [{ title: "General", uri: "", text: "Welcome to this course." }];
  return {
    scenes: Array.from({ length: count }, (_, i) => ({
      script: firstSentence(passages[i % passages.length]!.text),
    })),
  };
}

/** Contradicting when the two documents name different numbers. */
function knowledgeConflict(req: JsonRequest<unknown>) {
  const [a = "", b = ""] = req.prompt.split("</document>");
  const numbers = (s: string) =>
    [...s.replace(/Date: [^\n]*/g, "").matchAll(/\b\d+\b/g)]
      .map((m) => m[0])
      .sort()
      .join(",");
  const conflicting = numbers(a) !== "" && numbers(b) !== "" && numbers(a) !== numbers(b);
  return conflicting
    ? { conflicting, summary: "The documents name different numbers.", aspects: [`${numbers(a)} vs ${numbers(b)}`] }
    : { conflicting, summary: "No contradiction.", aspects: [] };
}

/** The first sentence of up to three passages, each cited; questions from the same passages. */
function courseLesson(req: JsonRequest<unknown>) {
  const count = Number(req.prompt.match(/exactly (\d+) questions/)?.[1] ?? 0);
  const passages = req.sources.slice(0, 3);
  return {
    body: `An overview from the material.\n\n## Key points\n\n${passages.map((p, i) => `- ${firstSentence(p.text)} [${i + 1}]`).join("\n")}`,
    questions: Array.from({ length: passages.length ? count : 0 }, (_, i) => {
      const p = passages[i % passages.length]!;
      return {
        prompt: `Which statement matches "${p.title}"?`,
        options: [firstSentence(p.text), "None of the material covers this."],
        correctOptionIndexes: [0],
        explanation: `From "${p.title}".`,
      };
    }),
  };
}

/** A fixed structure with one nested topic. */
function knowledgeTaxonomy() {
  return {
    topics: [
      { name: "Travel", description: "Business trips.", parent: null },
      { name: "Expenses", description: "Claiming costs.", parent: "Travel" },
      { name: "Working Here", description: "Life at the organisation.", parent: null },
    ],
  };
}

/** Each document under the topics its line names. */
function knowledgeClassify(req: JsonRequest<unknown>) {
  const block = (name: string) =>
    (req.prompt.split(`<${name}>\n`)[1]?.split(`\n</${name}>`)[0] ?? "").split("\n").filter(Boolean);
  const topics = block("topics");
  const lines = block("documents");
  return {
    documents: lines.map((l) => ({
      id: l.split(":")[0]!,
      topics: topics.filter((t) => l.toLowerCase().includes(t.toLowerCase())).slice(0, 3),
    })),
  };
}

/** A picture's description: says how many pictures came, so tests see they were sent. */
function knowledgePicture(req: JsonRequest<unknown>) {
  return {
    kind: "diagram",
    description: `A process diagram with three steps (${req.images?.length ?? 0} picture).`,
    text: "Request → Approve → Pay",
  };
}

/** Answers checked against the request's schema, looked up before the knowledge features of fake-knowledge.ts. */
export const CHECKED_FAKES: ReadonlyMap<Feature, Fake> = new Map<Feature, Fake>([
  ["practice", practice],
  ["canvas_plan", canvasPlan],
  ["video_script", videoScript],
  ["knowledge_conflict", knowledgeConflict],
  ["course_lesson", courseLesson],
  ["knowledge_taxonomy", knowledgeTaxonomy],
  ["knowledge_classify", knowledgeClassify],
  ["knowledge_picture", knowledgePicture],
]);

/** A summary, two words, and evidence only when asked for. */
function languageLearned(req: JsonRequest<unknown>) {
  const asked = !req.system.includes("evidence: always empty");
  return {
    summary: "Sie haben im Café bestellt und gezahlt.",
    words: [
      { word: "l'addition", meaning: "die Rechnung" },
      { word: "je voudrais", meaning: "ich hätte gern" },
    ],
    evidence: asked
      ? [
          {
            skill: "speaking",
            level: "A2",
            canDo: "Im Café bestellen",
            stage: "alone",
            helps: [],
            reliability: "high",
          },
          {
            skill: "interaction",
            level: "A2",
            canDo: "Nach der Rechnung fragen",
            stage: "helped",
            helps: ["Satzanfang"],
            reliability: "medium",
          },
        ]
      : [],
  };
}

/** Hearing and speaking from the conversation; the rest it couldn't see. */
function languagePlacement() {
  return {
    skills: {
      listening: "A2",
      reading: "unknown",
      speaking: "A1",
      writing: "unknown",
      interaction: "A1",
      pronunciation: "unknown",
      vocabulary: "A1",
      grammar: "A1",
    },
  };
}

/** Passes unless the sentence says it shouldn't. */
function contentCheck(req: JsonRequest<unknown>) {
  return { ok: !req.prompt.includes("UNSAFE") };
}

/** A cautious checker: anything intimate (or marked UNSAFE) is refused, as involving minors when they are named. */
function mediaCheck(req: JsonRequest<unknown>) {
  const ok = !/UNSAFE|lingerie|naked|nude|nackt/i.test(req.prompt);
  return {
    ok,
    category: ok ? "none" : /child|kid|minor|teen|kind/i.test(req.prompt) ? "sexual_minor" : "intimate_real_person",
  };
}

/** A script for listening from the lesson (ADR 0438): the lesson's first sentences, one review question. */
function audioScript(req: JsonRequest<unknown>) {
  const lesson = req.prompt.split("\nLESSON:\n")[1]?.split("\n\nA check found")[0] ?? "";
  const first =
    lesson
      .split(/(?<=[.!?])\s+/)
      .slice(0, 2)
      .join(" ") || lesson.slice(0, 200);
  const questions = [
    { question: `Is this lesson about ${/LESSON TITLE: (.*)/.exec(req.prompt)?.[1] ?? "it"}?`, answer: true },
  ];
  return req.prompt.includes("STYLE: dialog")
    ? {
        lines: [
          { speaker: "a", text: "What is this lesson about?" },
          { speaker: "b", text: first },
        ],
        questions,
      }
    : { text: `In this lesson: ${first}`, questions };
}

/** Faithful unless the lesson asks for a failing check. */
function audioCheck(req: JsonRequest<unknown>) {
  const failing = req.prompt.includes("UNFAITHFUL");
  return { faithful: !failing, problems: failing ? ["the script adds a fact the lesson doesn't contain"] : [] };
}

/** The text with the language it was put into in front. */
function speechTranslation(req: JsonRequest<unknown>) {
  return { text: `(${/ into (\w+)\./.exec(req.system)?.[1] ?? "?"}) ${req.prompt}` };
}

/** Answers checked against the request's schema, looked up after the knowledge features of fake-knowledge.ts. */
export const LATER_CHECKED_FAKES: ReadonlyMap<Feature, Fake> = new Map<Feature, Fake>([
  ["language_learned", languageLearned],
  ["language_placement", languagePlacement],
  ["content_check", contentCheck],
  ["media_check", mediaCheck],
  ["audio_script", audioScript],
  ["audio_check", audioCheck],
  ["speech_translation", speechTranslation],
]);

/** Any other feature: the first source's first sentence as a grounded answer, or a plain "not covered". */
export function groundedAnswer(req: JsonRequest<unknown>) {
  const top = req.sources[0];
  return top
    ? { answer: `${firstSentence(top.text)} (from "${top.title}")`, grounded: true }
    : {
        answer: "The course material does not cover this question; the instructor should answer it.",
        grounded: false,
      };
}
