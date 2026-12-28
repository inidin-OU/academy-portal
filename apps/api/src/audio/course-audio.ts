/** Courses as audio versions: scripts, episodes and the voices that read them (ADR 0438). */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { AiVendor, CourseFeatureKey } from "@academy/contracts";
import {
  markedSpeech,
  providerVoices,
  recordAudio,
  RoutedSpeech,
  type AudioServed,
  type RoutedAudio,
} from "../ai/audio.js";
import { Breaker } from "../ai/routed.js";
import { elevenDialogue } from "../ai/elevenlabs.js";
import type { ChainLink } from "../ai/connections.js";
import type { LlmProvider } from "../ai/provider.js";
import type { AiRouter } from "../ai/resolver.js";
import type { Config } from "../config.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { warnIgnored } from "../logging/ignored.js";

/** A script whose check failed (the model's answer): it counts as not checked, never as passed. */
const checkFailed = warnIgnored("audio.script-check", "a course audio script's check failed: not checked", null);

/**
 * A course as an audio version (ADR 0438): an episode per reading lesson, in one of three styles.
 * - `read`: the lesson read aloud as it stands (no script);
 * - `narrated`: a script for listening, written from the lesson and read by one voice;
 * - `dialog`: the same as a conversation of two voices.
 * A script for listening says only what the lesson says: a second model checks it sentence by
 * sentence, and one that fails twice is replaced by the lesson read aloud. Each script ends with two
 * or three yes-or-no review questions for listening without a screen. An episode is made once for
 * its lesson text, language, style and voices, and shared by every course with the same text; its
 * file carries our Content Credentials (Art. 50 (2) AI Act) and the playlist opens with a spoken
 * notice that the voices are AI voices.
 */

/** The three styles of an audio version. */
export type AudioStyle = "read" | "narrated" | "dialog";
/** The style each course feature makes. */
export const FEATURE_STYLE: Record<CourseFeatureKey, AudioStyle> = {
  read_aloud: "read",
  audio_narrated: "narrated",
  audio_dialog: "dialog",
};

/** Raised when the script's prompt or rules change, so episodes are made again. */
export const SCRIPT_VERSION = 1;
/** A course's text spoken in one go is kept within this many characters (the cost stays bounded). */
export const MAX_COURSE_CHARACTERS = 400_000;
/** A lesson's text sent to the script writer at most. */
const MAX_LESSON_CHARACTERS = 24_000;

/** A yes-or-no review question at the end of an episode. */
export interface Question {
  question: string;
  answer: boolean;
}
/** An episode's script: a text for one voice or lines for two, and its review questions. */
export interface Script {
  text?: string;
  lines?: { speaker: "a" | "b"; text: string }[];
  questions?: Question[];
}

/** The spoken notice at the start of every audio version, per language. */
export const NOTICE: Record<string, string> = {
  en: "This audio version is spoken by AI voices. Its content comes from your course.",
  de: "Diese Hörfassung sprechen KI-Stimmen. Der Inhalt stammt aus Ihrem Kurs.",
  fr: "Cette version audio est lue par des voix d’IA. Son contenu vient de votre formation.",
  es: "Esta versión en audio la leen voces de IA. Su contenido procede de tu curso.",
  it: "Questa versione audio è letta da voci IA. Il contenuto proviene dal tuo corso.",
  et: "Seda helivarianti loevad tehisintellekti hääled. Sisu pärineb teie kursuselt.",
};

/** The notice's title in the list of episodes and above the transcript, per language. */
export const NOTICE_TITLE: Record<string, string> = {
  en: "AI voices",
  de: "KI-Stimmen",
  fr: "Voix d’IA",
  es: "Voces de IA",
  it: "Voci IA",
  et: "Tehisintellekti hääled",
};
/** The notice's title in this language, English where there is none. */
export const noticeTitle = (language: string | null | undefined): string =>
  NOTICE_TITLE[(language ?? "en").slice(0, 2).toLowerCase()] ?? NOTICE_TITLE.en!;

/**
 * The lesson's Markdown as text to speak: pictures, links' addresses, code fences and tables become
 * words or are left out, as a listener can't see them.
 */
export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[picture:[^\]]+\]/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|.*\|\s*$/gm, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[*_`~]+/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const QuestionSchema = z.object({ question: z.string().min(3).max(300), answer: z.boolean() });
const NarratedSchema = z.object({ text: z.string().min(1).max(60_000), questions: z.array(QuestionSchema).max(3) });
const DialogSchema = z.object({
  lines: z
    .array(z.object({ speaker: z.enum(["a", "b"]), text: z.string().min(1).max(2000) }))
    .min(1)
    .max(400),
  questions: z.array(QuestionSchema).max(3),
});
const CheckSchema = z.object({ faithful: z.boolean(), problems: z.array(z.string().max(300)).max(20) });

const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
};

function writerPrompt(
  style: "narrated" | "dialog",
  language: string,
  title: string,
  text: string,
  problems: string[] = [],
): { system: string; prompt: string } {
  const lang = languageName(language);
  const system = [
    `You turn one lesson of a course into a script for listening, in ${lang}, for a learner on the bus, walking or driving: no screen.`,
    "Say only what the lesson says. Never add a fact, number, name, example or claim the lesson doesn't contain; leave out what can't be said aloud.",
    "Keep every number, name, date, paragraph and term exactly as the lesson gives it. Describe code, tables and pictures in a short sentence instead of reading them.",
    "No references to slides, pictures, pages or the screen. Short sentences. Start with what the lesson is about, end with a short summary.",
    style === "dialog"
      ? 'Write a conversation of two voices: "a" leads and asks, "b" explains. They take turns; neither knows more than the lesson.'
      : "Write it for one narrator.",
    "Add two or three review questions the listener answers with yes or no; each answer must follow from the lesson.",
  ].join(" ");
  const prompt = [
    `STYLE: ${style}`,
    `LESSON TITLE: ${title}`,
    "LESSON:",
    text.slice(0, MAX_LESSON_CHARACTERS),
    ...(problems.length
      ? ["", "A check found these problems in your last script; avoid them:", ...problems.map((p) => `- ${p}`)]
      : []),
  ].join("\n");
  return { system, prompt };
}

function checkPrompt(text: string, script: Script): { system: string; prompt: string } {
  const spoken = script.lines ? script.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n") : (script.text ?? "");
  const questions = (script.questions ?? []).map((q) => `${q.question} (${q.answer ? "yes" : "no"})`).join("\n");
  return {
    system:
      "You check a script for listening against the lesson it was written from. faithful is true only when every statement, number, name and review answer of the script is in the lesson or follows from it directly. List each problem (an added fact, a changed number, a wrong answer) in one short sentence.",
    prompt: `LESSON:\n${text.slice(0, MAX_LESSON_CHARACTERS)}\n\nSCRIPT:\n${spoken}\n\nQUESTIONS:\n${questions}`,
  };
}

/**
 * The script of one lesson: the lesson itself for `read`; for the others written and checked, with
 * one more try after a failed check, else the lesson read aloud.
 */
export async function scriptFor(
  ai: { writer: LlmProvider | null; checker: LlmProvider | null },
  style: AudioStyle,
  language: string,
  title: string,
  text: string,
): Promise<{ script: Script; checked: "not_needed" | "passed" | "read_instead" }> {
  if (style === "read" || !ai.writer)
    return { script: { text }, checked: style === "read" ? "not_needed" : "read_instead" };
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { system, prompt } = writerPrompt(style, language, title, text, problems);
    let script: Script;
    try {
      script =
        style === "dialog"
          ? (
              await ai.writer.generateJson({
                feature: "audio_script",
                system,
                prompt,
                sources: [],
                schema: DialogSchema,
              })
            ).value
          : (
              await ai.writer.generateJson({
                feature: "audio_script",
                system,
                prompt,
                sources: [],
                schema: NarratedSchema,
              })
            ).value;
    } catch {
      continue;
    }
    // Without a second model the writer's own model checks; the check is never skipped.
    const check = checkPrompt(text, script);
    const verdict = await (ai.checker ?? ai.writer)
      .generateJson({
        feature: "audio_check",
        system: check.system,
        prompt: check.prompt,
        sources: [],
        schema: CheckSchema,
      })
      .catch(checkFailed);
    if (verdict?.value.faithful) return { script, checked: "passed" };
    problems = verdict?.value.problems ?? ["the check could not be made"];
  }
  return { script: { text }, checked: "read_instead" };
}

/** Two voices for a conversation: the provider's, and another of the same language from its list. */
export function twoVoices(
  first: string | null,
  catalog: { id: string; languages?: string[] }[],
  language: string,
  vendor: AiVendor,
): [string | null, string | null] {
  const fixed = vendor === "openai" ? ["alloy", "onyx", "nova", "echo"] : [];
  const pool = [
    ...catalog.filter((v) => !v.languages?.length || v.languages.includes(language)).map((v) => v.id),
    ...fixed,
  ];
  const a = first ?? pool[0] ?? null;
  const b = pool.find((id) => id !== a) ?? a;
  return [a, b];
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** The key an episode is kept under: the same text, style, language and voices make the same episode. */
export const episodeKey = (style: string, language: string, text: string, voices: string) =>
  sha([style, language, SCRIPT_VERSION, sha(text), voices].join("\u0000"));

/** What making an audio version needs: the database, the AI, the store, the settings and a log. */
export interface AudioDeps {
  sql: Sql;
  router: AiRouter;
  store: ObjectStore;
  config: Config;
  log: { error(obj: unknown, msg?: string): void; info?(obj: unknown, msg?: string): void };
}

interface Lesson {
  id: string;
  title: string;
  body: string;
}

/** The course's reading lessons in its order, with its language and whose AI makes its audio. */
async function courseLessons(
  sql: Sql,
  courseId: string,
): Promise<{ tenantId: string; ownerAccountId: string | null; language: string; lessons: Lesson[] } | null> {
  // The language it is written in: a language course's instruction language, else its topic kit's.
  const [c] = await sql<{ tenantId: string; ownerAccountId: string | null; language: string | null }[]>`
    select c.tenant_id, c.owner_account_id,
      coalesce(c.instruction_language, (select t.language from kit_jobs j join kit_topics t on t.id = j.topic_id where j.course_id = c.id limit 1)) as language
    from courses c where c.id = ${courseId}`;
  if (!c) return null;
  const lessons = await sql<{ id: string; title: string; body: string | null }[]>`
    select lo.id, lo.title, lo.content->>'body' as body
    from learning_objects lo join course_modules m on m.id = lo.module_id
    where m.course_id = ${courseId} and lo.type = 'reading' and lo.trashed_at is null
    order by m.position, lo.position`;
  const language = (c.language ?? "en").slice(0, 2).toLowerCase();
  return {
    tenantId: c.tenantId,
    ownerAccountId: c.ownerAccountId,
    language,
    lessons: lessons.map((l) => ({ id: l.id, title: l.title, body: speakable(l.body ?? "") })).filter((l) => l.body),
  };
}

/**
 * Makes (or finds) the audio version of a course in one style and writes its playlist. The platform's
 * AI for a person's own course (owner account), the organisation's for one of its courses. Throws when
 * it can't be made (no voice, the provider failing, too long).
 */
export async function makeCourseAudio(
  deps: AudioDeps,
  courseId: string,
  style: AudioStyle,
): Promise<{ episodes: number; made: number; costEur: number }> {
  const { sql, router } = deps;
  const course = await courseLessons(sql, courseId);
  if (!course) throw new Error("the course is gone");
  if (!course.lessons.length) throw new Error("the course has no lesson to read");
  if (course.lessons.reduce((n, l) => n + l.body.length, 0) > MAX_COURSE_CHARACTERS)
    throw new Error("the course is too long for an audio version");
  const scope = course.ownerAccountId ? null : course.tenantId;
  const tenantOfRows = scope;
  let costEur = 0;
  const onServed = (served: AudioServed) => {
    costEur += served.costEur ?? 0;
    return recordAudio(sql, {
      tenantId: course.tenantId,
      userId: null,
      feature: "course_audio",
      purpose: "speech.lesson",
      platform: scope === null,
      served,
    });
  };
  const speaker = await router.speaker(scope, "speech.lesson", onServed);
  if (!speaker || !speaker.links.length) throw new Error("no voice is set up for lesson audio");
  const head = speaker.links[0]!;
  const voices = await providerVoiceList(head);
  const [voiceA, voiceB] =
    style === "dialog" ? twoVoices(head.voice, voices, course.language, head.vendor) : [head.voice, null];
  const voiceKey = `${head.connectionId}|${head.model}|${voiceA ?? ""}|${voiceB ?? ""}`;
  const writer = style === "read" ? null : await router.chat(scope, "chat.course");
  const checker =
    style === "read" ? null : (await router.independent(scope, "chat.studio.second_check", "chat.course")).provider;

  const items: { position: number; lessonId: string | null; episodeId: string; title: string }[] = [];
  let made = 0;
  // The spoken notice first: short, shared by every course in the language.
  const notice = NOTICE[course.language] ?? NOTICE.en!;
  const noticeId = await episodeFor(
    deps,
    {
      scope: tenantOfRows,
      style: "notice",
      language: course.language,
      key: episodeKey("notice", course.language, notice, voiceKey),
    },
    async () => {
      made++;
      return {
        script: { text: notice },
        checked: "not_needed",
        spoken: await speaker.speak(notice, { language: course.language }),
      };
    },
  );
  items.push({ position: 0, lessonId: null, episodeId: noticeId, title: noticeTitle(course.language) });

  for (const [i, lesson] of course.lessons.entries()) {
    const key = episodeKey(style, course.language, lesson.body, voiceKey);
    const id = await episodeFor(deps, { scope: tenantOfRows, style, language: course.language, key }, async () => {
      made++;
      const { script, checked } = await scriptFor(
        { writer, checker },
        style,
        course.language,
        lesson.title,
        lesson.body,
      );
      const spoken = script.lines
        ? await speakDialog(speaker, head, { lines: script.lines, voiceA, voiceB, language: course.language }, onServed)
        : await speaker.speak(spokenText(lesson.title, script), { language: course.language });
      return { script, checked, spoken };
    });
    items.push({ position: i + 1, lessonId: lesson.id, episodeId: id, title: lesson.title });
  }

  await sql.begin(async (tx) => {
    await tx`delete from course_audio_items where course_id = ${courseId} and style = ${style}`;
    for (const it of items) {
      await tx`insert into course_audio_items (course_id, style, position, learning_object_id, episode_id, title)
        values (${courseId}, ${style}, ${it.position}, ${it.lessonId}, ${it.episodeId}, ${it.title.slice(0, 300)})`;
    }
  });
  return { episodes: items.length, made, costEur };
}

/** What one voice reads: the lesson's title, its script, and its review questions at the end. */
export function spokenText(title: string, script: Script): string {
  const questions = (script.questions ?? []).map((q) => q.question);
  return [title, script.text ?? "", ...(questions.length ? [questions.join(" ")] : [])].filter(Boolean).join("\n\n");
}

/** A provider's voices, or none when the list can't be read. */
async function providerVoiceList(link: ChainLink): Promise<{ id: string; languages?: string[] }[]> {
  return (await providerVoices(link))?.voices ?? [];
}

/** What a conversation of two voices reads: its lines, the two voices and the language. */
interface Dialog {
  lines: { speaker: "a" | "b"; text: string }[];
  voiceA: string | null;
  voiceB: string | null;
  language: string;
}

/**
 * A conversation of two voices: ElevenLabs reads it as one (Text to Dialogue); every other provider
 * reads line after line with the two voices, joined into one file.
 */
export async function speakDialog(
  /** The task's speech output: its providers, and its report of a total outage (ADR 0547), which only the platform's chain has. */
  speaker: RoutedSpeech,
  head: ChainLink,
  dialog: Dialog,
  onServed: (s: AudioServed) => Promise<void> | void,
): Promise<RoutedAudio> {
  const { lines, voiceA, voiceB, language } = dialog;
  if (!lines.length) throw new Error("a spoken dialog needs at least one line");
  if (head.vendor === "elevenlabs" && voiceA && voiceB) {
    const spoken = await elevenDialogue(
      head,
      lines.map((l) => ({ voice: l.speaker === "a" ? voiceA : voiceB, text: l.text })),
      language,
    );
    await onServed({
      modelId: head.modelId,
      connectionId: head.connectionId,
      inputPrice: head.inputPrice,
      outputPrice: head.outputPrice,
      model: head.model,
      vendor: head.vendor,
      costEur: head.inputPrice === null ? null : (spoken.characters / 1_000_000) * head.inputPrice,
      characters: spoken.characters,
    });
    return {
      audio: spoken.audio,
      contentType: spoken.contentType,
      by: { connectionId: head.connectionId, vendor: head.vendor, model: head.model, voice: `${voiceA}+${voiceB}` },
    };
  }
  const parts: Buffer[] = [];
  let by: RoutedAudio["by"] | null = null;
  for (const line of lines) {
    const voice = line.speaker === "a" ? voiceA : voiceB;
    const one = new RoutedSpeech(
      [{ ...head, voice }, ...speaker.links.slice(1)],
      new Breaker(),
      "speech.lesson",
      onServed,
      speaker.onOutage,
    );
    const spoken = await one.speak(line.text, { language });
    parts.push(spoken.audio);
    by ??= spoken.by;
  }
  return { audio: Buffer.concat(parts), contentType: "audio/mpeg", by: { ...by!, voice: `${voiceA}+${voiceB}` } };
}

/**
 * The episode under its key, or made now: its file (with our Content Credentials) in the store and its
 * row. Two makers at once: the second finds the first's row.
 */
async function episodeFor(
  deps: AudioDeps,
  e: { scope: string | null; style: AudioStyle | "notice"; language: string; key: string },
  make: () => Promise<{ script: Script; checked: "not_needed" | "passed" | "read_instead"; spoken: RoutedAudio }>,
): Promise<string> {
  const { sql, store, config } = deps;
  const inScope = <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
    e.scope ? withTenant(sql, { tenantId: e.scope }, fn) : (sql.begin(fn) as Promise<T>);
  const found = await inScope(
    (tx) => tx<{ id: string }[]>`
    select id from audio_episodes where key = ${e.key} and ${e.scope ? tx`tenant_id = ${e.scope}` : tx`tenant_id is null`} and store_key is not null`,
  );
  if (found[0]) return found[0].id;
  const { script, checked, spoken } = await make();
  const audio = await markedSpeech(config, spoken, "narration");
  const storeKey = `course-audio/${e.scope ?? "platform"}/${e.key}.mp3`;
  await store.put(storeKey, audio);
  const characters = script.lines ? script.lines.reduce((n, l) => n + l.text.length, 0) : (script.text?.length ?? 0);
  const by = spoken.by;
  const rows = await inScope(
    (tx) => tx<{ id: string }[]>`
    insert into audio_episodes (tenant_id, key, style, language, script, checked, store_key, content_type, bytes, duration_ms, characters, spoken_by)
    values (${e.scope}, ${e.key}, ${e.style}, ${e.language}, ${tx.json(script as never)}, ${checked}, ${storeKey}, ${spoken.contentType}, ${audio.length},
            ${estimateMs(characters)}, ${characters}, ${`${by.vendor} ${by.model}${by.voice ? ` (${by.voice})` : ""}`})
    on conflict (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key) do update set store_key = excluded.store_key
    returning id`,
  );
  return rows[0]!.id;
}

/** About 15 characters a second of speech (as the conversation mode counts, ADR 0202). */
export const estimateMs = (characters: number) => Math.round((characters / 15) * 1000);
