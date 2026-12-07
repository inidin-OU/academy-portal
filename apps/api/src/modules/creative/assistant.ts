/** The canvas assistant's routes: whether it is there for me in a room, and a request turned into a plan. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  AskCanvasAssistant,
  CanvasPlan,
  type CanvasAssistantAccess,
  type CanvasAssistantAnswer,
  type CreativeMemberRole,
  type CreativeScope,
} from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { can } from "../../auth/plugin.js";
import { admitPlatformAi, premiumActive } from "../../auth/premium.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import type { AiGateway } from "../../ai/gateway.js";
import { redact } from "../../ai/gateway.js";
import { retrieve, toSource } from "../../ai/knowledge.js";
import { InvalidOutputError, RefusalError, type LlmProvider, type Source } from "../../ai/provider.js";
import { learnerAi } from "../mentor/access.js";
import { creativeActor, requireCreativeMember, withCreative, type CreativeActor } from "./access.js";
import { loadArtifact, requireArtifactEditor } from "./artifact-access.js";

const Params = z.object({ id: z.uuid(), artifactId: z.uuid() });
const SpaceParams = z.object({ id: z.uuid() });
type Room = { id: string; scope: CreativeScope; role: CreativeMemberRole; assistant: boolean };

/**
 * Who may use the assistant in a room, on whose AI (ADR 0122): learners only where the room's
 * trainers allow it; in platform rooms and for the platform's own learners only with Pro (their own
 * quota), never on the free plan; trainers on their organisation's AI, an organisation's learners on
 * its AI once it switched AI on for them.
 */
async function assistantAccess(
  sql: Sql,
  claims: Claims,
  actor: CreativeActor,
  room: Room,
): Promise<CanvasAssistantAccess> {
  const manages = ["owner", "trainer"].includes(room.role);
  const no = (reason: CanvasAssistantAccess["reason"]): CanvasAssistantAccess => ({
    available: false,
    whose: null,
    reason,
  });
  if (!manages && !room.assistant) return no("room_off");
  const pro = async (): Promise<CanvasAssistantAccess> =>
    (await premiumActive(sql, actor.accountId))
      ? { available: true, whose: "platform", reason: null }
      : no("free_plan");
  if (room.scope === "platform" || !actor.tenantId || !actor.userId) return pro();
  if (manages) return { available: true, whose: "organisation", reason: null };
  const ai = await learnerAi(sql, claims);
  if (ai.platform) return pro();
  return ai.allowed ? { available: true, whose: "organisation", reason: null } : no("org_off");
}
const roomOf = async (tx: Tx, id: string): Promise<Room> => {
  const s = await requireCreativeMember(tx, id);
  const [row] = await tx<{ assistant: boolean }[]>`select assistant from creative_spaces where id = ${id}`;
  return { id, scope: s.scope, role: s.role, assistant: row?.assistant ?? false };
};

const SYSTEM = `You are the assistant of an endless canvas in a learning portal. People ask you to put something on their canvas: to collect ideas, structure a topic, compare, plan, explain or prepare an exercise.
Answer with a plan of canvas parts, never with anything else:
- reply: one or two sentences to the person about what you put on the canvas, in their language.
- template: when one of the listed templates fits the request well, its id; then fill gives up to four short texts per step, in the template's order, and sheets stays empty. Otherwise null.
- sheets: otherwise up to six sheets, each with a short name and up to twelve parts:
  note (text, at most about 25 words; color one of yellow, blue, green, violet, orange, teal, pink, the same color for what belongs together),
  text (a longer explanation), table (rows; the first row is the header), mermaid (Mermaid source: flowchart, mindmap, timeline, sequenceDiagram and others),
  swatch (colors as #rrggbb), source (ref: the number of a search result you quote, text: what it says, in your words).
Write everything in the person's language. Keep notes short and concrete. Use the canvas content given to you when the request refers to it.
Only quote sources that are given to you as search results, by their number; never invent sources, titles, quotes or links. Facts from your general knowledge go into notes or text without a source.`;

/** The error code when the assistant is not available here, by the reason the access check gives. */
function unavailableCode(reason: CanvasAssistantAccess["reason"]) {
  return reason === "free_plan"
    ? "assistant_pro_only"
    : reason === "room_off"
      ? "assistant_room_off"
      : "ai_not_enabled";
}

/** Research in the organisation's course material the person may open (none for platform rooms). */
async function researchSources(
  sql: Sql,
  claims: Claims,
  actor: CreativeActor,
  space: Room,
  instruction: string,
): Promise<Source[]> {
  return actor.tenantId && actor.userId && space.scope !== "platform"
    ? (
        await withTenant(sql, { tenantId: actor.tenantId }, (tx) =>
          retrieve(tx, {
            query: instruction,
            includeDrafts: can(claims, "teach"),
            userId: actor.userId!,
            limit: 6,
          }),
        )
      ).map(toSource)
    : [];
}

/** Asks the model for a plan of canvas parts; a refusal or an unusable answer becomes an HTTP error. */
async function canvasPlan(provider: LlmProvider, body: ReturnType<typeof AskCanvasAssistant.parse>, sources: Source[]) {
  try {
    return await provider.generateJson({
      feature: "canvas_plan",
      system: SYSTEM,
      prompt: [
        `Language: ${body.language}.`,
        body.catalogue ? `Templates:\n${body.catalogue}` : "",
        body.context
          ? `Canvas content:\n<canvas>\n${redact(body.context)}\n</canvas>`
          : "The canvas part in question is empty.",
        body.previous
          ? `Your previous plan, which the person saw as a preview:\n<plan>\n${body.previous}\n</plan>\nChange it as the person now asks and answer with the whole changed plan.`
          : "",
        sources.length
          ? `Search results are numbered 1 to ${sources.length} in the order given.`
          : "No search results are given.",
        `Request:\n${redact(body.instruction)}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      sources,
      schema: CanvasPlan,
    });
  } catch (err) {
    if (err instanceof RefusalError) throw new HttpError(422, "refused", "the assistant declined this request");
    if (err instanceof InvalidOutputError)
      throw new HttpError(502, "bad_generation", "the assistant's answer could not be used; try again");
    throw err;
  }
}

/**
 * The canvas assistant (ADR 0120): a request becomes a plan of canvas parts. Whose account, whose
 * AI: the platform's for platform rooms and its own learners, else the organisation's (its switch
 * for learners); one request per person at a time, within the usual limits; costs recorded.
 */
export async function creativeAssistantRoutes(
  app: FastifyInstance,
  { sql, redis, gateway }: { sql: Sql; redis: Redis; gateway: AiGateway },
) {
  const authed = { preHandler: [app.authenticateAccount] };
  /** Whether the assistant is there for me in this room; the canvas greys it out otherwise, saying why. */
  app.get("/v1/creative/spaces/:id/assistant", authed, async (req): Promise<CanvasAssistantAccess> => {
    const { id } = SpaceParams.parse(req.params);
    const actor = await creativeActor(sql, req.user);
    const room = await withCreative(sql, actor, (tx) => roomOf(tx, id));
    return assistantAccess(sql, req.user, actor, room);
  });
  app.post(
    "/v1/creative/spaces/:id/artifacts/:artifactId/assistant",
    authed,
    async (req): Promise<CanvasAssistantAnswer> => {
      const { id, artifactId } = Params.parse(req.params);
      const body = parseBody(AskCanvasAssistant, req.body);
      const actor = await creativeActor(sql, req.user);
      const space = await withCreative(sql, actor, async (tx) => {
        const room = await roomOf(tx, id);
        const s = await requireCreativeMember(tx, id);
        if (s.status !== "active") throw new HttpError(409, "archived", "the room is archived");
        const a = await loadArtifact(tx, id, artifactId);
        requireArtifactEditor(a);
        if (a.kind !== "whiteboard" || !a.canvasRole)
          throw new HttpError(400, "invalid_body", "the assistant works on canvases");
        return room;
      });

      // Whose account, whose AI (ADR 0109, 0122).
      const access = await assistantAccess(sql, req.user, actor, space);
      if (!access.available)
        throw new HttpError(403, unavailableCode(access.reason), "the assistant is not available here");
      const platform = access.whose === "platform";
      const provider: LlmProvider = platform
        ? await gateway.platformProvider("chat.canvas")
        : await gateway.providerFor(actor.tenantId!, "chat.canvas");
      if (actor.tenantId && actor.userId) await gateway.admit(actor.tenantId, actor.userId);
      if (platform) await admitPlatformAi(sql, redis, actor.accountId);

      // One request per person at a time.
      const lock = `creative:assistant:${actor.accountId}`;
      if ((await redis.set(lock, "1", "EX", 120, "NX")) !== "OK")
        throw new HttpError(429, "assistant_busy", "the assistant is still working on your last request");
      try {
        const sources = await researchSources(sql, req.user, actor, space, body.instruction);
        const started = Date.now();
        const result = await canvasPlan(provider, body, sources);
        if (actor.tenantId)
          await gateway.record({
            tenantId: actor.tenantId,
            userId: actor.userId,
            feature: "canvas_plan",
            provider: platform ? `platform:${provider.name}` : provider.name,
            model: result.model,
            usage: result.usage,
            latencyMs: Date.now() - started,
            stopReason: result.stopReason,
            servedBy: result.servedBy,
          });
        return { plan: result.value, sources: sources.map((s) => ({ title: s.title })) };
      } finally {
        await redis.del(lock);
      }
    },
  );
}
