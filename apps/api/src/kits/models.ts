import { aiPurposeSource, type AiChatPurpose, type AiEffort, type AiPurpose, type KitTask } from "@academy/contracts";
import { chainFor, type ChainLink, type ProviderLink } from "../ai/connections.js";
import type { LlmProvider, RequestEffort } from "../ai/provider.js";
import { linkProvider, type AiRouter } from "../ai/resolver.js";
import { RoutedProvider } from "../ai/routed.js";
import { limitsFor } from "../ai/stream-watch.js";
import { HttpError } from "../errors.js";

/**
 * Which model does which task of the block factory (report "Kursfabrik Prozess Ist und Soll",
 * section 12; ADR 0181). Writing and repairing take a standard model, checking a reasoning model
 * of another provider than the author's. Exactly the providers set for the task in Admin console → AI,
 * else those it takes from ("as Standard"), in their order (ADR 0420): the factory no longer picks
 * the cheapest model of the role among all providers by itself.
 */
export const KIT_TASK_PROFILE: Record<
  KitTask,
  { purpose: AiChatPurpose; role: "standard" | "reasoning"; apart: boolean; effort?: RequestEffort }
> = {
  // The check list before writing (ADR 0505): the writer's model plans what it will deliver.
  checklist: { purpose: "chat.studio.blocks", role: "standard", apart: false },
  write: { purpose: "chat.studio.blocks", role: "standard", apart: false },
  repair: { purpose: "chat.studio.blocks", role: "standard", apart: false },
  review: { purpose: "chat.studio.block_check", role: "reasoning", apart: true },
  // Checking sentences against the page they name is reading, not reasoning (ADR 0414): little thinking.
  claims: { purpose: "chat.studio.block_check", role: "reasoning", apart: true, effort: "low" },
  security: { purpose: "chat.studio.block_check", role: "reasoning", apart: true },
  // Planning (ADR 0185): the large models plan, another provider critiques; reading the research is standard work.
  plan: { purpose: "chat.studio.plan", role: "reasoning", apart: false },
  critique: { purpose: "chat.studio.check", role: "reasoning", apart: true },
  // The research agent reads and answers from pages: standard work with little thinking (ADR 0414). A consensus asks providers other than the author's.
  research: { purpose: "chat.studio.blocks", role: "standard", apart: false, effort: "low" },
  consensus: { purpose: "chat.studio.third_check", role: "reasoning", apart: true },
  // The consensus's last check (ADR 0420): a web search's titles and snippets read against the statement, little thinking.
  search_check: { purpose: "chat.studio.third_check", role: "reasoning", apart: true, effort: "low" },
  // A project's acceptance tests (ADR 0196): from the spec, by another provider than the code's author.
  tests: { purpose: "chat.studio.check", role: "reasoning", apart: true },
  // The sense check of a DeepL translation (ADR 0241): reading two texts side by side is standard work.
  translate: { purpose: "chat.studio.block_check", role: "standard", apart: false, effort: "low" },
  // A language course's explanations written for speakers of another language (ADR 0256): writing work.
  adapt: { purpose: "chat.studio.blocks", role: "standard", apart: false },
};

/** A model picked for a task: the provider (a vendor, or an own server by its address) and its model. */
export interface PickedModel {
  llm: LlmProvider;
  provider: string;
  model: string;
  /** The first model's price per million tokens (euro), for the estimate before a call; absent or null: unknown. */
  price?: { input: number | null; output: number | null; cacheRead?: number | null; cacheWrite?: number | null };
  /** The first model's vendor, and the effort set for it or its task (null: the default), for the estimate (ADR 0418). */
  vendor?: ChainLink["vendor"];
  effort?: ChainLink["effort"];
  modelId?: string;
  /** Who answered, by the model id a routed call reports (a later candidate when the first failed). */
  served?: (modelId: string | undefined) => { provider: string; model: string };
}

/** Picks the model for a task; `avoid` are providers a check must not be (the author's, and for a consensus the voters so far). */
/** `tenantId`: an organisation's topic runs on its own AI (ADR 0245); null: the platform's. */
export type KitModelPicker = (task: KitTask, avoid: string[], tenantId?: string | null) => Promise<PickedModel>;

/** Names a provider as the consensus does (ADR 0173): a vendor once, an own server by its address. */
export const providerOf = (p: Pick<ProviderLink, "vendor" | "endpoint" | "connectionId">): string =>
  p.vendor === "compatible" ? `compatible:${p.endpoint ? new URL(p.endpoint).host : p.connectionId}` : p.vendor;

/**
 * The candidates for a task, in the order set (ADR 0420). Pure: the providers come from the
 * platform's set-up. The task's own providers, else those it takes from (its default, "as Standard"),
 * with the model each has for the task's kind; a check leaves out the providers it must not be (the
 * author's, a consensus's voters so far). Nothing else: no provider the task isn't given, no price
 * order. Empty when the set-up leaves none; the picker then says which task to set.
 */
export function kitCandidates(
  byPurpose: Partial<Record<string, ProviderLink[]>>,
  task: KitTask,
  avoid: readonly string[],
  /** The tasks' own efforts (ADR 0416): the task's, else the model's. */
  efforts: Partial<Record<AiPurpose, AiEffort>> = {},
): { link: ChainLink; provider: string }[] {
  const profile = KIT_TASK_PROFILE[task];
  const allowed = (p: ProviderLink) => !(profile.apart && avoid.includes(providerOf(p)));
  const source = aiPurposeSource(profile.purpose, (p) => !!byPurpose[p]?.length);
  if (!source) return [];
  const given = byPurpose[source]!.filter(allowed);
  return chainFor({ enabled: true, byPurpose: { [profile.purpose]: given }, efforts }, profile.purpose).map((link) => ({
    link,
    provider: providerOf(link),
  }));
}

/** The task's name as the admin console and the organisation's AI page show it, for a message that says what to set. */
const TASK_NAMES: Partial<Record<AiChatPurpose, string>> = {
  "chat.studio.plan": "Course studio: planning",
  "chat.studio.check": "Course studio: review",
  "chat.studio.third_check": "Course studio: third review (third provider)",
  "chat.studio.blocks": "Course studio: writing blocks",
  "chat.studio.block_check": "Course studio: checking blocks (other provider)",
};

/** Where the AI is set up, as the menus name it: the platform's in the admin console, an organisation's in the portal’s Manage area. */
export const AI_SETUP_PLACE = {
  platform: "Admin console → AI → AI providers",
  org: "Manage → Integrations → AI → Providers & tasks",
} as const;
/** The tasks' tab of that page. */
export const aiTasksPlace = (tenantId: string | null) => `${AI_SETUP_PLACE[tenantId ? "org" : "platform"]} → Tasks`;

/** The picker: the platform's set-up, or an organisation's for its topics (ADR 0245), read through the router. */
export function platformKitPicker(router: AiRouter): KitModelPicker {
  return async (task, avoid, tenantId = null) => {
    const { chains } = await router.chains(tenantId);
    if (!chains.enabled) {
      throw tenantId
        ? new HttpError(409, "org_ai_off", `the organisation's AI is switched off (${AI_SETUP_PLACE.org})`)
        : new HttpError(409, "platform_ai_off", `the platform's AI is switched off (${AI_SETUP_PLACE.platform})`);
    }
    const candidates = kitCandidates(chains.byPurpose, task, avoid, chains.efforts);
    if (!candidates.length) {
      const name = TASK_NAMES[KIT_TASK_PROFILE[task].purpose] ?? KIT_TASK_PROFILE[task].purpose;
      const where = aiTasksPlace(tenantId);
      // A check is a second opinion, not a backup (ADR 0181): it never takes the provider whose work it checks.
      throw KIT_TASK_PROFILE[task].apart
        ? new HttpError(
            409,
            "kit_no_independent_provider",
            `a check never takes the provider whose work it checks, and no provider other than ${avoid.join(", ") || "the author's"} is set for “${name}”: add a second provider there (${where})`,
          )
        : new HttpError(
            409,
            "kit_task_unconfigured",
            `no provider with a model for it is set for “${name}”, nor for Standard (${where})`,
          );
    }
    // Behind the first, only the same provider's stand-ins would break the rule; the others step in when it fails.
    const head = candidates[0]!;
    // A model whose streamed JSON goes silent past the platform's limit hands over (ADR 0545), as a streamed answer does.
    const streaming = await router.streamingSetting();
    const llm = new RoutedProvider(
      candidates.map(({ link }) => ({ link, provider: linkProvider(link, router.effort) })),
      router.breaker,
      undefined,
      // A design is long: a model that cuts it off or breaks the JSON hands over to the next of the role.
      {
        invalidFallsBack: true,
        streamLimits: (link) => limitsFor(streaming, link.vendor),
        // The platform's factory reports a total outage of its chain to the console's log (ADR 0547).
        onOutage: router.outage(tenantId, KIT_TASK_PROFILE[task].purpose),
      },
    );
    const byModel = new Map(candidates.map((c) => [c.link.modelId, { provider: c.provider, model: c.link.model }]));
    return {
      llm,
      provider: head.provider,
      model: head.link.model,
      price: {
        input: head.link.inputPrice,
        output: head.link.outputPrice,
        cacheRead: head.link.cacheReadPrice,
        cacheWrite: head.link.cacheWritePrice,
      },
      vendor: head.link.vendor,
      effort: head.link.effort,
      modelId: head.link.modelId,
      served: (id) => (id && byModel.get(id)) || { provider: head.provider, model: head.link.model },
    };
  };
}

/** The writing task and the check that comes after it (ADR 0181): a block's review, a design's critique. */
const CHECKED_BY: Partial<Record<KitTask, KitTask>> = { write: "review", plan: "critique" };

/**
 * The picker that looks ahead: before a block or a design is written, it makes sure the check after
 * it has a provider other than the writer's. Without one the job stops at its first call, before
 * anything is spent, instead of after the writing (`kit_no_independent_provider`).
 */
export function checkerFirst(pick: KitModelPicker): KitModelPicker {
  return async (task, avoid, tenantId = null) => {
    const picked = await pick(task, avoid, tenantId);
    const check = CHECKED_BY[task];
    if (check) await pick(check, [picked.provider], tenantId);
    return picked;
  };
}
