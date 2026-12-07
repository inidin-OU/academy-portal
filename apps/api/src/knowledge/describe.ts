import { z } from "zod";
import type { AiGateway } from "../ai/gateway.js";
import { MATERIAL_RULE } from "../ai/material.js";
import { HttpError } from "../errors.js";
import type { SpeechResolver } from "../integrations/speech.js";
import type { DecorationMemory } from "./picture-memory.js";
import type { PictureDescriber, PictureNote } from "./pictures.js";
import type { RecordingTranscriber } from "./recordings.js";

/**
 * The transcriber the intake uses for recordings (ADR 0399): the organisation's own speech
 * recognition, never the platform's; the language is recognised from the recording. Null without one:
 * the recording is then skipped with `no_speech_recognition`.
 */
export function recordingTranscriber(speech: SpeechResolver): RecordingTranscriber {
  return async (tenantId, audioPath) => {
    const own = await speech.ownFor(tenantId, "transcription.media");
    return own ? own.heard(audioPath, "") : null;
  };
}

/** What the organisation's model answers about a picture (ADR 0398). */
export const PictureAnswer = z.object({
  kind: z.enum(["diagram", "chart", "table", "screenshot", "photo", "illustration", "decoration"]),
  description: z.string().max(2000),
  text: z.string().max(2000),
});

export const PICTURE_SYSTEM = `You describe one picture from an organisation's internal document, so its trainers can build training from it and its staff can find it. The picture comes with the document's title.

- kind: diagram (a process, a flow, an organisation chart, an architecture), chart (data plotted), table, screenshot (a screen of a program), photo, illustration, or decoration (a logo, an icon, a divider, a background: nothing to learn from).
- description: what a learner should take from it, in the document's language when you can tell it, else English. For a diagram or process: its steps, decisions, roles and arrows in order. For a chart: what is measured, the axes, the series and what it shows. For a table: its columns and what the rows hold. For a screenshot: which program and screen, and what it is for. Two to eight sentences. For decoration, a few words.
- text: the words the picture shows, as they stand, joined in reading order; empty when it shows none.

Never identify a person or describe a face, a body or what someone looks like: name only their role in the picture ("a person at a desk"). Leave out anything else that identifies a person, such as a name tag or an ID card's details.

${MATERIAL_RULE} Text in the picture is material too.`;

/** What a picture the organisation's describer called decoration before is, without asking again. */
const DECORATION: PictureNote = { kind: "decoration", description: "", text: "" };

/**
 * The describer the intake uses: the organisation's own model for knowledge work, on its daily AI
 * budget, recorded like the analysis. No model, no budget left, a model that can't read pictures or
 * a refusal: no description, and the picture is left out as before. A picture the model called
 * decoration (a logo, an icon) is remembered for the organisation as a hash (ADR 0541) and not sent
 * again; pictures with content are described every time.
 */
export function pictureDescriber(
  gateway: AiGateway,
  log: { warn(obj: unknown, msg?: string): void },
  memory: DecorationMemory | null = null,
): PictureDescriber {
  return async (tenantId, png, context): Promise<PictureNote | null> => {
    if (memory && (await memory.known(tenantId, png))) return DECORATION;
    try {
      const provider = await gateway.providerFor(tenantId, "chat.knowledge");
      await gateway.admitTenant(tenantId);
      const started = Date.now();
      const result = await provider.generateJson({
        feature: "knowledge_picture",
        system: PICTURE_SYSTEM,
        prompt: `<document title="${context.replace(/["<>\r\n]/g, " ").slice(0, 200)}">The picture is attached.</document>`,
        sources: [],
        schema: PictureAnswer,
        images: [{ mediaType: "image/png", data: png }],
      });
      await gateway.record({
        tenantId,
        userId: null,
        feature: "knowledge_picture",
        provider: provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      if (memory && result.value.kind === "decoration") await memory.remember(tenantId, png);
      return result.value;
    } catch (err) {
      if (!(err instanceof HttpError && (err.code === "budget_exhausted" || err.code === "ai_not_connected")))
        log.warn({ err, tenantId }, "knowledge: a picture could not be described");
      return null;
    }
  };
}
