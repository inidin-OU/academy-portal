/** Studio → AI avatars: the providers' catalogues read live with the organisation's key, and spoken scripts. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  presentationText,
  VideoProvider,
  VideoScriptRequest,
  videoProviders,
  type AgentStyle,
  type AiAvatar,
  type AiCredits,
  type AiPage,
  type AiProviderStatus,
  type AiTemplate,
  type AiVoice,
  type CanvasDeck,
  type PresentationKind,
  type VideoScript,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { AiGateway } from "../../ai/gateway.js";
import { InvalidOutputError, RefusalError, type Source } from "../../ai/provider.js";
import { splitText } from "../../ai/split-text.js";
import { VIDEO_SCRIPT_SYSTEM } from "../../ai/prompts.js";
import { ProviderError } from "../../integrations/http.js";
import { credentials, heygenClient, integrationRow, synthesiaClient } from "../../integrations/settings.js";
import {
  creditsOf,
  listOf,
  pageOf,
  SYNTHESIA_AVATARS,
  toAvatar,
  toTemplate,
  toTemplateDetail,
  toVoice,
} from "../../integrations/catalog.js";
import { catalogReady, heygenAvatars, pageOfList, searchAvatars } from "../../integrations/avatar-catalog.js";
import { withConsent } from "../../policy/likeness.js";
import type { MediaProxy } from "../../media/proxy.js";
import { debugIgnored } from "../../logging/ignored.js";

const ProviderParams = z.object({ provider: VideoProvider });
const PageQuery = z.object({ token: z.string().max(500).optional() });
const AvatarQuery = PageQuery.extend({
  ownership: z.enum(["public", "private"]).optional(),
  q: z.string().trim().max(100).optional(),
  gender: z.enum(["female", "male"]).optional(),
});
const VoiceQuery = PageQuery.extend({
  language: z.string().max(40).optional(),
  gender: z.enum(["male", "female"]).optional(),
});

const ScriptOutput = z.object({
  scenes: z
    .array(z.object({ script: z.string().trim().min(1).max(5000) }))
    .min(1)
    .max(10),
});

/**
 * Studio → AI avatars: what the organisation's providers offer (avatars, voices, templates,
 * languages, credits), read live from the provider with the organisation's key, and spoken
 * scripts drafted from course material by the Academy's own AI.
 */
export async function aiStudioRoutes(app: FastifyInstance, deps: StudioDeps) {
  const ctx = studioCtx(app, deps);
  registerStudioCatalogue(app, ctx);
  registerHeygenExtras(app, ctx);
  registerVideoScript(app, ctx);
}

type StudioDeps = { sql: Sql; keyring: Keyring; config: Config; gateway: AiGateway; proxy: MediaProxy };

/** What the Studio routes share, built once per registration: the guard, previews and the provider's client. */
type StudioCtx = ReturnType<typeof studioCtx>;

/** The authoring guard, the proxied previews and the provider runner, over the routes' dependencies. */
function studioCtx(app: FastifyInstance, { sql, keyring, config, gateway, proxy }: StudioDeps) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  // Providers' preview pictures and sounds reach the browser only through our API (ADR 0336).
  const previews = async <T extends AiAvatar | AiVoice | AiTemplate | AgentStyle>(
    req: FastifyRequest,
    page: AiPage<T>,
  ): Promise<AiPage<T>> => ({
    ...page,
    items: await proxy.items(
      page.items,
      { imageUrl: "image", previewUrl: "audio" } as { [K in keyof T]?: "image" | "audio" },
      { tenantId: req.user.tid },
    ),
  });

  /** Runs `fn` with the provider's client; provider errors become clear answers. */
  async function withProvider<P extends VideoProvider, T>(
    req: FastifyRequest,
    provider: P,
    fn: (
      client: P extends "heygen" ? ReturnType<typeof heygenClient> : ReturnType<typeof synthesiaClient>,
      apiKey: string,
    ) => Promise<T>,
  ): Promise<T> {
    const tenantId = req.user.tid;
    const creds = await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, provider));
    if (!creds) throw new HttpError(409, "not_connected", `connect ${provider} under Admin → AI video first`);
    const client = (
      provider === "heygen" ? heygenClient(config, creds.apiKey) : synthesiaClient(config, creds.apiKey)
    ) as Parameters<typeof fn>[0];
    try {
      return await fn(client, creds.apiKey);
    } catch (err) {
      if (err instanceof ProviderError && err.unauthorized)
        throw new HttpError(409, "integration_key_invalid", `${err.provider} no longer accepts the saved key`);
      if (err instanceof ProviderError)
        throw new HttpError(502, "integration_provider", `${err.provider}: ${err.message}`);
      throw err;
    }
  }

  const heygenOnly = (provider: VideoProvider) => {
    if (provider !== "heygen") throw notFound("route");
  };

  return { sql, gateway, proxy, authoring, previews, withProvider, heygenOnly };
}

/** The providers' connection state, and their avatars, voices and templates. */
function registerStudioCatalogue(app: FastifyInstance, ctx: StudioCtx) {
  const { sql, proxy, authoring, previews, withProvider } = ctx;
  app.get("/v1/ai-video/providers", authoring, async (req) => {
    const providers: AiProviderStatus[] = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      Promise.all(
        videoProviders.map(async (provider) => {
          const row = await integrationRow(tx, provider);
          return { provider, connected: Boolean(row), webhook: Boolean(row?.webhookId) };
        }),
      ),
    );
    return { providers };
  });

  app.get("/v1/ai-video/:provider/avatars", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const q = AvatarQuery.parse(req.query);
    if (provider === "synthesia") {
      // No list API: the stock catalogue (custom avatar ids are pasted in the Studio).
      await withProvider(req, provider, async () => null);
      return pageOfList(q.ownership === "private" ? [] : searchAvatars(SYNTHESIA_AVATARS, q.q, q.gender), q.token);
    }
    const ownership = q.ownership ?? "public";
    // Own avatars carry the consent of the person shown (ADR 0288): without a given one they are blocked.
    const marked = async (page: AiPage<AiAvatar>) =>
      previews(req, {
        ...page,
        items: await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
          withConsent(tx, "heygen", "avatar", page.items, ownership === "private"),
        ),
      });
    return withProvider(req, "heygen", async (heygen, apiKey) => {
      const all = heygenAvatars(heygen, req.user.tid, apiKey, ownership);
      // The first page of an unfiltered gallery comes straight from HeyGen while the whole list
      // loads in the background, so the gallery opens at once; searches wait for the whole list.
      if (!q.q && !q.gender && !q.token && !catalogReady(req.user.tid, apiKey, ownership)) {
        // swallow-ok: the whole list loads in the background; a search awaits it and says its failure
        all.catch(() => {});
        const live = pageOf(await heygen.looks({ ownership }), toAvatar);
        // The whole list has the same order: "more" goes on after these.
        return marked({ ...live, next: live.next ? String(live.items.length) : null });
      }
      return marked(pageOfList(searchAvatars(await all, q.q, q.gender), q.token));
    });
  });

  app.get("/v1/ai-video/:provider/voices", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const q = VoiceQuery.parse(req.query);
    // Synthesia: each avatar speaks with its own voice unless a voice id is pasted.
    if (provider === "synthesia") return { items: [], next: null };
    return withProvider(req, "heygen", async (heygen) => {
      const page = pageOf(await heygen.voices({ language: q.language, gender: q.gender, token: q.token }), toVoice);
      return previews(req, {
        ...page,
        items: await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
          withConsent(tx, "heygen", "voice", page.items),
        ),
      });
    });
  });

  app.get("/v1/ai-video/:provider/templates", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const q = PageQuery.parse(req.query);
    if (provider === "heygen")
      return withProvider(req, "heygen", async (heygen) =>
        previews(req, pageOf(await heygen.templates({ token: q.token }), toTemplate)),
      );
    return withProvider(req, "synthesia", async (synthesia): Promise<AiPage<AiTemplate>> => {
      const offset = Number(q.token ?? 0) || 0;
      const { items } = listOf(await synthesia.templates({ offset }));
      const page = items.map(toTemplate).filter((x): x is AiTemplate => x !== null);
      return previews(req, { items: page, next: items.length >= 100 ? String(offset + 100) : null });
    });
  });

  app.get("/v1/ai-video/:provider/templates/:id", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    const { id } = z.object({ id: z.string().min(1).max(200) }).parse(req.params);
    const detail = await withProvider(req, provider, async (client) => toTemplateDetail(await client.template(id)));
    if (!detail) throw notFound("template");
    const [imageUrl] = await proxy.addresses([detail.imageUrl], "image", { tenantId: req.user.tid });
    return { template: { ...detail, imageUrl: imageUrl ?? null } };
  });
}

/** HeyGen's Video Agent looks, brand kits and translation languages, and either provider's credits. */
function registerHeygenExtras(app: FastifyInstance, ctx: StudioCtx) {
  const { authoring, previews, withProvider, heygenOnly } = ctx;
  /** The looks of HeyGen's Video Agent, to pick one instead of describing it in the prompt. */
  app.get("/v1/ai-video/:provider/agent-styles", authoring, async (req): Promise<{ styles: AgentStyle[] }> => {
    const { provider } = ProviderParams.parse(req.params);
    heygenOnly(provider);
    return withProvider(req, "heygen", async (heygen) => {
      const { items } = listOf(await heygen.agentStyles());
      const styles = items
        .map((o): AgentStyle | null => {
          const t = toTemplate({ ...o, id: o.style_id ?? o.id });
          return t ? { id: t.id, name: t.name, imageUrl: t.imageUrl } : null;
        })
        .filter((s): s is AgentStyle => s !== null);
      return { styles: (await previews(req, { items: styles, next: null })).items };
    });
  });

  app.get("/v1/ai-video/:provider/brand-kits", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    heygenOnly(provider);
    return withProvider(req, "heygen", async (heygen) => {
      const { items } = listOf(await heygen.brandKits());
      return {
        brandKits: items
          .map((o) => ({ id: String(o.id ?? o.brand_kit_id ?? ""), name: String(o.name ?? o.id ?? "") }))
          .filter((b) => b.id),
      };
    });
  });

  app.get("/v1/ai-video/:provider/translation-languages", authoring, async (req) => {
    const { provider } = ProviderParams.parse(req.params);
    heygenOnly(provider);
    return withProvider(req, "heygen", async (heygen) => {
      const json = await heygen.translationLanguages();
      // A list of names, or of { name } / { language } objects.
      const data = (json as { data?: unknown }).data ?? json;
      const raw: unknown[] = Array.isArray(data) ? data : listOf(json).items;
      const languages = raw
        .map((l) =>
          typeof l === "string"
            ? l
            : typeof l === "object" && l
              ? String((l as Record<string, unknown>).name ?? (l as Record<string, unknown>).language ?? "")
              : "",
        )
        .filter(Boolean);
      return { languages };
    });
  });

  app.get("/v1/ai-video/:provider/credits", authoring, async (req): Promise<AiCredits> => {
    const { provider } = ProviderParams.parse(req.params);
    if (provider === "heygen")
      return withProvider(req, "heygen", async (heygen) => ({ remaining: creditsOf(await heygen.me()) }));
    // The credits endpoint needs Developer API access; without it the Studio just doesn't show a number.
    return withProvider(req, "synthesia", async (synthesia) => ({
      remaining: creditsOf(
        await synthesia
          .credits()
          .catch(
            debugIgnored(
              "integrations.synthesia-credits",
              "without Developer API access the Studio shows no number",
              null,
            ),
          ),
      ),
    }));
  });
}

/** A spoken script drafted from course material by the Academy's own AI. */
function registerVideoScript(app: FastifyInstance, ctx: StudioCtx) {
  const { sql, gateway, authoring } = ctx;
  /** A spoken script from a lesson or presentation, by the Academy's AI (its budget and usage records apply). */
  app.post("/v1/ai-video/script", authoring, async (req): Promise<VideoScript> => {
    const body = parseBody(VideoScriptRequest, req.body);
    const user = req.user;
    const { title, sources } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (body.presentationId) {
        const [p] = await tx<
          { title: string; kind: PresentationKind; deck: CanvasDeck | null; pages: { text: string }[] }[]
        >`
          select title, kind, deck, pages from presentations where id = ${body.presentationId}
        `;
        if (!p) throw notFound("presentation");
        const parts = presentationText(p, { notes: true }).flatMap((text) => splitText(text));
        return {
          title: p.title,
          sources: parts.map((text, i): Source => ({
            title: `${p.title} (${i + 1})`,
            uri: `academy:presentation:${body.presentationId}`,
            text,
          })),
        };
      }
      const [lo] = await tx<
        { title: string }[]
      >`select title from learning_objects where id = ${body.learningObjectId!}`;
      if (!lo) throw notFound("learning object");
      const chunks = await tx<{ title: string; text: string }[]>`
        select title, text from knowledge_chunks where learning_object_id = ${body.learningObjectId!}
        order by start_ms nulls first, id limit 40
      `;
      return {
        title: lo.title,
        sources: chunks.map((c): Source => ({
          title: c.title,
          uri: `academy:lo:${body.learningObjectId}`,
          text: c.text,
        })),
      };
    });
    if (sources.length === 0) throw new HttpError(409, "no_material", "there is no text to write a script from yet");

    const provider = await gateway.providerFor(user.tid, "chat.assist");
    await gateway.admit(user.tid, user.sub);
    const started = Date.now();
    const words = Math.round(body.minutes * 140);
    let result;
    try {
      result = await provider.generateJson({
        feature: "video_script",
        system: VIDEO_SCRIPT_SYSTEM,
        prompt: `Write the script for "${title}" in exactly ${body.scenes} scene${body.scenes === 1 ? "" : "s"}, about ${words} spoken words in total, in this language: ${body.language}.${
          body.instructions ? ` The trainer adds: ${body.instructions}` : ""
        }`,
        sources: sources.slice(0, 40),
        schema: ScriptOutput,
      });
    } catch (err) {
      if (err instanceof RefusalError)
        throw new HttpError(422, "refused", "no script could be written for this material");
      if (err instanceof InvalidOutputError)
        throw new HttpError(502, "bad_generation", "could not write a valid script; try again");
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
    return { scenes: result.value.scenes.slice(0, body.scenes) };
  });
}
