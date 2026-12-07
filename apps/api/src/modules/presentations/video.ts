import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  estimateMinutes,
  PresentationVideoPromptRequest,
  richText,
  SlideScriptsRequest,
  tableText,
  type CanvasDeck,
  type DeckFrame,
  type PresentationKind,
  type SlideScripts,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import type { AiGateway } from "../../ai/gateway.js";
import { InvalidOutputError, RefusalError, type Source } from "../../ai/provider.js";
import { SLIDE_SCRIPT_SYSTEM } from "../../ai/prompts.js";

const IdParams = z.object({ id: z.uuid() });
/** HeyGen's limit for a Video Agent prompt, with a little room. */
const MAX_PROMPT = 9800;

/** One slide of a presentation as a video sees it: what is written on it and what is said over it. */
export interface VideoSlide {
  title: string;
  text: string;
  script: string;
}

interface PresentationRow {
  title: string;
  kind: PresentationKind;
  deck: CanvasDeck | null;
  pages: { text: string }[];
}

/**
 * The slides in the order a video shows them: a canvas deck's path (a frame shown twice counts
 * twice), each with its text and its presenter's script (else the speaker notes); a PDF's pages.
 */
export function videoSlides(p: PresentationRow): VideoSlide[] {
  if (p.kind === "pdf") return p.pages.map((page, i) => ({ title: `${i + 1}`, text: page.text.trim(), script: "" }));
  if (!p.deck) return [];
  const deck = p.deck;
  const frames = new Map(deck.items.filter((i): i is DeckFrame => i.type === "frame").map((f) => [f.id, f]));
  return deck.path.flatMap((id) => {
    const f = frames.get(id);
    if (!f) return [];
    const text = deck.items
      .filter((i) => i.parent === f.id)
      .map((i) => (i.type === "text" ? (i.doc ? richText(i.doc) : i.text) : i.type === "table" ? tableText(i) : ""))
      .map((s) => s.trim())
      .filter(Boolean)
      .join("\n");
    return [{ title: f.title, text, script: f.script?.trim() || f.notes.trim() }];
  });
}

const LANGUAGES: Record<string, string> = {
  en: "English",
  de: "German",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  nl: "Dutch",
  pt: "Portuguese",
  pl: "Polish",
};
const TONES = {
  professional: "professional and clear, like a good corporate trainer",
  friendly: "friendly and approachable, speaking to the viewer as a colleague",
  energetic: "energetic and motivating, with a lively pace",
  calm: "calm and reassuring, with an unhurried pace",
} as const;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const seconds = (text: string) => Math.max(4, Math.round((text.split(/\s+/).filter(Boolean).length / 140) * 60));

/**
 * The brief for HeyGen's Video Agent, in the shape its prompting guide asks for: length and
 * orientation first, then what the video is and for whom, the material, a style paragraph (the
 * deck's colours), and the script scene by scene with times and what to show. The agent fills
 * every gap a prompt leaves, so it says as much as the presentation knows; the trainer can change
 * it before it is sent. Long decks shorten what is quoted per slide until it fits HeyGen's limit.
 */
export function videoAgentPrompt(
  p: { title: string; deck: CanvasDeck | null; kind: PresentationKind },
  slides: VideoSlide[],
  opts: z.infer<typeof PresentationVideoPromptRequest>,
): string {
  const code = opts.language.slice(0, 2).toLowerCase();
  const language = LANGUAGES[code] ?? opts.language;
  const spoken = slides.map((s) => s.script).filter(Boolean);
  const minutes =
    opts.minutes ?? (opts.useScripts && spoken.length ? estimateMinutes(spoken) : Math.max(1, slides.length * 0.4));
  const length = minutes < 1 ? `${Math.round(minutes * 60)}-second` : `${Math.round(minutes * 10) / 10}-minute`;
  const design = p.deck?.design;
  const style = !opts.describeStyle
    ? []
    : [
        "",
        `Style: ${design?.name ? `"${design.name}", ` : ""}a clean, modern e-learning look.${
          design
            ? ` Palette: background ${design.content.fill}, headings ${design.content.heading}, body text ${design.content.text}, accent ${design.accent}; title cards use ${design.title.fill} with ${design.title.heading}.`
            : p.deck
              ? ` Palette: background ${p.deck.background}, dark text #0f172a, accent #0ea5e9.`
              : ""
        } Flat motion graphics, generous white space and a clear sans-serif typeface; key terms and numbers appear as short on-screen callouts. Elements enter with short, calm fades and slides, nothing flashy. Scenes change with simple cross-fades or pushes. The overall feel is trustworthy, focused and easy to follow.`,
      ];

  const build = (budget: number) => {
    const lines = [
      `Create a ${length} ${opts.orientation === "portrait" ? "portrait (9:16)" : "landscape (16:9)"} training video titled "${p.title}".`,
      `Audience: ${opts.audience || "employees and learners taking an online course"}.`,
      `Goal: ${opts.goal || "explain the content of the presentation clearly, so viewers understand it and can apply it"}.`,
      `Language: all narration and on-screen text in ${language}.`,
      `Tone: ${TONES[opts.tone]}.`,
      "A presenter (the chosen avatar) speaks on camera in the opening and the closing scene; in between, the slide content takes the screen and the presenter appears as a small picture-in-picture or as a voice-over where the slide needs the room.",
      "",
      opts.withSlides
        ? `Material: the attached images are the presentation's slides, in order (file 1 is slide 1, file 2 is slide 2, …). Show each slide large or full screen while it is discussed. Keep its text legible and never change its wording, figures, charts or diagrams; you may highlight, zoom into or animate parts of it.`
        : p.kind === "pdf"
          ? "Material: the attached PDF is the presentation; follow its pages in order."
          : "Material: the slides are described below; build matching visuals from them.",
      "Use only facts from the slides and the script. Do not invent numbers, names, quotes, sources or claims.",
      ...style,
      "",
    ];
    if (opts.useScripts && spoken.length) {
      lines.push("Script (scene by scene; speak the quoted lines word for word):");
      let at = 0;
      slides.forEach((s, i) => {
        const said = clip(oneLine(s.script), budget * 2);
        const end = at + (said ? seconds(said) : 4);
        const shown =
          i === 0
            ? `presenter on camera, slide ${i + 1} beside them`
            : i === slides.length - 1
              ? `slide ${i + 1}, then the presenter on camera to close`
              : `slide ${i + 1} large, presenter small or as a voice`;
        lines.push(
          `Scene ${i + 1} (${at}-${end}s) - ${shown}${s.title && s.title !== `${i + 1}` ? `: "${clip(oneLine(s.title), 120)}"` : ""}.`,
        );
        if (s.text && budget >= 120) lines.push(`On the slide: ${clip(oneLine(s.text), budget)}`);
        lines.push(
          said ? `"${said}"` : "(No line: a short pause on the slide, or one sentence that leads to the next.)",
        );
        at = end;
      });
    } else {
      lines.push(
        `Outline (write the narration yourself, about ${Math.round(minutes * 140)} words in total, one scene per slide):`,
      );
      slides.forEach((s, i) => {
        lines.push(
          `Slide ${i + 1}${s.title && s.title !== `${i + 1}` ? `: ${clip(oneLine(s.title), 120)}` : ""}${s.text ? ` - ${clip(oneLine(s.text), budget)}` : ""}`,
        );
      });
    }
    lines.push(
      "",
      opts.callToAction
        ? `Closing: end with a short summary and a closing card that says: "${opts.callToAction}".`
        : `Closing: end with a one-sentence summary and a calm closing card with the title "${p.title}".`,
    );
    return lines.join("\n");
  };
  for (const budget of [600, 350, 200, 120, 60]) {
    const prompt = build(budget);
    if (prompt.length <= MAX_PROMPT) return prompt;
  }
  return clip(build(40), MAX_PROMPT);
}

const ScriptsOutput = z.object({
  scenes: z
    .array(z.object({ script: z.string().trim().min(1).max(5000) }))
    .min(1)
    .max(50),
});

/**
 * A presentation as a video (ADR 0171): the brief for HeyGen's Video Agent, and spoken texts the
 * Academy's AI suggests for slides that have none. The videos themselves are AI avatar jobs.
 */
export async function presentationVideoRoutes(
  app: FastifyInstance,
  { sql, gateway }: { sql: Sql; gateway: AiGateway },
) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };

  const load = (tenantId: string, id: string) =>
    withTenant(sql, { tenantId }, async (tx) => {
      const [p] = await tx<PresentationRow[]>`select title, kind, deck, pages from presentations where id = ${id}`;
      if (!p) throw notFound("presentation");
      return p;
    });

  app.post("/v1/presentations/:id/video/prompt", authoring, async (req): Promise<{ prompt: string }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(PresentationVideoPromptRequest, req.body ?? {});
    const p = await load(req.user.tid, id);
    const slides = videoSlides(p).map((s, i) =>
      body.scripts?.[i] !== undefined ? { ...s, script: body.scripts[i]!.trim() } : s,
    );
    if (!slides.length) throw new HttpError(409, "no_slides", "the presentation has no slides yet");
    return { prompt: videoAgentPrompt(p, slides, body) };
  });

  app.post("/v1/presentations/:id/video/scripts", authoring, async (req): Promise<SlideScripts> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SlideScriptsRequest, req.body);
    const user = req.user;
    const p = await load(user.tid, id);
    const slides = videoSlides(p);
    const wanted = [...new Set(body.slides)].filter((n) => n < slides.length);
    if (!wanted.length) throw new HttpError(400, "invalid", "those slides are not in the presentation");
    // One source per slide asked for, in that order, with its neighbours' titles for context.
    const sources = wanted.map((n): Source => {
      const s = slides[n]!;
      const around = [slides[n - 1]?.title, slides[n + 1]?.title].filter(Boolean).join(" / ");
      return {
        title: `Slide ${n + 1}${s.title ? `: ${s.title}` : ""}`,
        uri: `academy:presentation:${id}#${n + 1}`,
        text: [s.text || s.title || "(a slide without text)", around ? `(Slides around it: ${around})` : ""]
          .filter(Boolean)
          .join("\n"),
      };
    });
    const provider = await gateway.providerFor(user.tid, "chat.assist");
    await gateway.admit(user.tid, user.sub);
    const started = Date.now();
    let result;
    try {
      result = await provider.generateJson({
        feature: "video_script",
        system: SLIDE_SCRIPT_SYSTEM,
        prompt: `Write the presenter's text for "${p.title}" in exactly ${wanted.length} scene${wanted.length === 1 ? "" : "s"}, one per slide given, in that order, about ${Math.round((body.seconds / 60) * 140)} spoken words each, in this language: ${body.language}.`,
        sources,
        schema: ScriptsOutput,
      });
    } catch (err) {
      if (err instanceof RefusalError) throw new HttpError(422, "refused", "no text could be written for these slides");
      if (err instanceof InvalidOutputError)
        throw new HttpError(502, "bad_generation", "could not write valid texts; try again");
      throw err;
    }
    await gateway.record({
      tenantId: user.tid,
      userId: user.sub,
      feature: "video_script",
      provider: provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    return {
      scripts: wanted.flatMap((slide, i) =>
        result.value.scenes[i] ? [{ slide, script: result.value.scenes[i]!.script }] : [],
      ),
    };
  });
}
