import { withTestKitBudget } from "./public-fixtures.js";
// The course planning tests' shared fixtures (ADR 0185, 0224): a scripted course design for a paragraph of a
// law, the research agent's answers, the checks' answers, and a course factory with scripted models on the
// test app. kits-plan*.test.ts are one topic in two files (each builds its own app and topic).
import { randomBytes } from "node:crypto";
import type { KitJobView } from "@academy/contracts";
import { HttpError } from "../src/errors.js";
import { KitFactory } from "../src/kits/factory.js";
import { scriptedLlm, type ScriptedAnswers } from "./scripted-llm.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { bearer, type TestContext } from "./helpers.js";

/** The topic's key, one per worker: topic keys are unique per organisation, and each file signs up its own. */
export const key = `dsgvo-${randomBytes(3).toString("hex")}`;
/** The law's paragraph the research agent reads. */
export const LAW = "https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32016R0679#art30";

// ── A scripted course design for a paragraph of a law ──

export const understanding = {
  subject: "Das Verzeichnis von Verarbeitungstätigkeiten nach Art. 30 DSGVO",
  context:
    "Teil der Rechenschaftspflicht (Art. 5 Abs. 2, Art. 24 DSGVO); Grundlage für die Datenschutz-Folgenabschätzung und für Anfragen der Aufsicht",
  meaning:
    "Wer personenbezogene Daten verarbeitet, dokumentiert jede Verarbeitungstätigkeit mit Zweck, Kategorien, Empfängern, Fristen und Schutzmaßnahmen",
  practice: "Fachabteilungen liefern die Angaben; fehlt das Verzeichnis, drohen Bußgelder nach Art. 83 Abs. 4",
  learner: "Teamleitungen ohne juristische Vorbildung, die das Verzeichnis ihres Bereichs pflegen",
  mustBeAbleTo: ["einen Eintrag vollständig erstellen", "beurteilen, ob die Ausnahme nach Abs. 5 greift"],
  boundaries: "Keine Datenschutz-Folgenabschätzung, keine Auftragsverarbeitungsverträge im Detail",
  openQuestions: ["Gibt es eine Vorlage des Unternehmens?"],
};
export const objectives = {
  title: "Das Verarbeitungsverzeichnis sicher führen",
  summary: "Teamleitungen lernen, das Verzeichnis ihres Bereichs nach Art. 30 DSGVO zu führen.",
  audience: "Teamleitungen ohne juristische Vorbildung",
  prerequisites: ["Grundbegriffe personenbezogener Daten"],
  objectives: [
    {
      key: "Eintrag",
      statement: "Die Lernenden können einen vollständigen Eintrag erstellen.",
      level: "apply",
      assessedBy: "Eintrag zu einem Fall in der Abschlussprüfung",
    },
    {
      key: "Ausnahme",
      statement: "Die Lernenden können beurteilen, ob Abs. 5 greift.",
      level: "evaluate",
      assessedBy: "Fallfrage",
    },
  ],
  assessment: {
    final: "both",
    description: "Fallaufgabe und Fragen",
    passMark: "70 %",
    alongTheWay: "Wissenschecks je Block",
  },
};
export const structure = {
  competencies: [
    {
      key: "grundlagen",
      title: "Grundlagen",
      observable: "erklärt Zweck und Pflichtangaben",
      level: "beginner",
      mandatory: true,
      evidence: "Quiz",
      requires: [],
      objective: "Eintrag",
    },
    {
      key: "eintrag",
      title: "Eintrag",
      observable: "erstellt einen Eintrag",
      level: "intermediate",
      mandatory: true,
      evidence: "Fallaufgabe",
      requires: ["grundlagen"],
      objective: "Eintrag",
    },
    {
      key: "ausnahme",
      title: "Ausnahme",
      observable: "prüft Abs. 5",
      level: "intermediate",
      mandatory: true,
      evidence: "Fallfrage",
      requires: ["grundlagen"],
      objective: "Ausnahme",
    },
  ],
  modules: [
    {
      key: "M1 Grundlagen",
      title: "Grundlagen",
      goal: "Wozu das Verzeichnis dient",
      objectives: ["Eintrag"],
      finalTask: { title: "Zweck erklären", task: "Erkläre einem Kollegen den Zweck." },
      blocks: [
        {
          key: "zweck",
          title: "Wozu ein Verzeichnis?",
          minutes: 60,
          competencies: [{ key: "grundlagen", role: "teaches" }],
          outline: ["Rechenschaftspflicht", "Pflichtangaben"],
        },
        {
          key: "angaben",
          title: "Die Pflichtangaben",
          minutes: 60,
          competencies: [{ key: "grundlagen", role: "practises" }],
          outline: ["Zweck", "Kategorien", "Fristen"],
        },
      ],
    },
    {
      key: "M2 Fuehren",
      title: "Das Verzeichnis führen",
      goal: "Einträge erstellen und pflegen",
      objectives: ["Eintrag", "Ausnahme"],
      finalTask: { title: "Eigener Eintrag", task: "Erstelle den Eintrag für eine Tätigkeit deines Bereichs." },
      blocks: [
        {
          key: "eintrag",
          title: "Ein Eintrag Schritt für Schritt",
          minutes: 60,
          competencies: [{ key: "eintrag", role: "teaches" }],
          outline: ["Vorlage", "Beispiel"],
        },
        {
          key: "ausnahme",
          title: "Die Ausnahme nach Abs. 5",
          minutes: 60,
          competencies: [{ key: "ausnahme", role: "teaches" }],
          outline: ["250 Beschäftigte", "Rückausnahmen"],
        },
      ],
    },
  ],
  project: {
    key: "eigenes-vvt",
    title: "Das Verzeichnis des eigenen Bereichs",
    summary: "Die Lernenden erstellen die Einträge ihres Bereichs.",
    spec: "Mindestens drei vollständige Einträge",
    milestones: [
      {
        key: "erster-eintrag",
        title: "Erster Eintrag",
        goal: "Ein vollständiger Eintrag",
        module: "M2 Fuehren",
        competencies: ["eintrag"],
      },
    ],
  },
  rationale: "Erst verstehen, dann führen.",
};
export const didactics = {
  blocks: ["zweck", "angaben", "eintrag", "ausnahme"].map((k) => ({
    key: k,
    approach: "Fall zuerst, dann Regel",
    practice: { kind: "written", task: "Fallaufgabe", checks: [] },
    quizQuestions: 3,
    diagrams: k === "ausnahme" ? [{ kind: "flow", purpose: "Entscheidungsbaum zur Ausnahme" }] : [],
    images: [],
    video: false,
    research: k === "ausnahme" ? ["aktuelle Stellungnahmen der Aufsichtsbehörden zu Abs. 5"] : [],
  })),
  modules: [
    { key: "M1 Grundlagen", quiz: 5, assessment: "Quiz" },
    { key: "M2 Fuehren", quiz: 5, assessment: "Fallaufgabe" },
  ],
  finalExam: { questions: 15, practical: "Eintrag zu einem Fall", minutes: 45 },
  environment: null,
  localEnvironment: null,
  milestones: [{ key: "erster-eintrag", checks: [], keepsData: false }],
  rationale: "Fälle statt Folien.",
};

/** The research agent's three calls: what to look up, how to search, the answer from the pages. */
export const researchAnswers = (prompt: string) => {
  if (prompt.startsWith("The step:"))
    return {
      questions: prompt.includes("understanding what a course is asked for")
        ? [{ question: "Wortlaut und Zweck von Art. 30 DSGVO", why: "den Paragraphen verstehen, bevor geplant wird" }]
        : [],
    };
  if (prompt.includes("Why it is needed"))
    return { queries: [prompt.includes("Art. 30") ? "Art. 30 DSGVO Wortlaut" : "nichts zu finden"] };
  return {
    found: true,
    answer: "Art. 30 verpflichtet jeden Verantwortlichen, ein Verzeichnis aller Verarbeitungstätigkeiten zu führen.",
    sources: [{ url: LAW, quote: "Jeder Verantwortliche … führt ein Verzeichnis aller Verarbeitungstätigkeiten" }],
  };
};

/** How often the factory searched the web, over the worker's kits-plan files: tests compare it before and after. */
export let searches = 0;
/** A check that finds nothing serious. */
export const fine = {
  score: 88,
  summary: "stimmig",
  strengths: ["Fälle zuerst"],
  fixed: [] as string[],
  issues: [] as { severity: string; where: string; problem: string; fix: string }[],
};
/** Which check a prompt is (ADR 0224). */
export const checkOf = (p: string) =>
  p.includes("Check the understanding of what is asked")
    ? "understanding"
    : p.includes("The learning objectives and the assessment to check")
      ? "objectives"
      : p.includes("The structure to check")
        ? "structure"
        : p.includes("The modules to check, in order")
          ? "modules"
          : p.includes("The didactic frame to check")
            ? "didactics"
            : `module ${/The module to check \((\d) of 2\)/.exec(p)?.[1] ?? "?"}`;

/**
 * One test file's planning fixtures: requests as the file's trainer, the prompts the scripted models were
 * given (fresh for the file), a factory with scripted models, and running a job until it stops. `ctx` and
 * `token` give the file's app and trainer once its beforeAll made them.
 */
export function kitPlanFixtures(ctx: () => TestContext, token: () => string) {
  function api(method: "GET" | "POST" | "PUT", url: string, payload?: object) {
    return ctx().app.inject({
      method,
      url,
      headers: bearer(token()),
      ...(payload ? { payload: withTestKitBudget(method, url, payload) } : {}),
    });
  }

  const prompts: Record<string, string[]> = {};
  /** `price`: the planning model's per million tokens, for the estimate before a call. */
  function factory(answers: ScriptedAnswers, price?: { input: number; output: number }) {
    const order = ["openai", "mistral"];
    const pick: KitModelPicker = (task, avoid) => {
      if (task === "plan")
        return Promise.resolve({
          llm: scriptedLlm(answers, "anthropic-model"),
          provider: "anthropic",
          model: "anthropic-model",
          price,
        });
      if (task === "research" || task === "write" || task === "repair")
        return Promise.resolve({
          llm: scriptedLlm(answers, "anthropic-model"),
          provider: "anthropic",
          model: "anthropic-model",
        });
      const provider = order.find((p) => !avoid.includes(p));
      if (!provider) return Promise.reject(new HttpError(409, "kit_no_independent_provider", "none left"));
      return Promise.resolve({ llm: scriptedLlm(answers, `${provider}-model`), provider, model: `${provider}-model` });
    };
    return new KitFactory({
      sql: ctx().services.sql,
      pick,
      sandbox: null,
      read: (url) =>
        Promise.resolve(
          url === LAW
            ? {
                title: "Verordnung (EU) 2016/679",
                trust: "official",
                license: "official_work",
                text: "Artikel 30. Jeder Verantwortliche … führt ein Verzeichnis aller Verarbeitungstätigkeiten, die seiner Zuständigkeit unterliegen.",
              }
            : null,
        ),
      search: (q) => (
        (searches += 1),
        Promise.resolve({ hits: q.includes("Art. 30") ? [{ url: LAW, title: "DSGVO" }] : [], costEur: 0 })
      ),
      log: { error: () => {} },
    });
  }
  const seen = (task: string, answer: unknown) => (p: string) => ((prompts[task] ??= []).push(p), answer);

  async function untilStop(f: KitFactory, jobId: string): Promise<KitJobView> {
    for (let i = 0; i < 40; i++) {
      const job = (await api("GET", `/v1/admin/kits/jobs/${jobId}`)).json().job as KitJobView;
      if (!["queued", "running"].includes(job.status)) return job;
      await f.processNext();
    }
    throw new Error("the job didn't stop");
  }
  return { api, prompts, factory, seen, untilStop };
}
