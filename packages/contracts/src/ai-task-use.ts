import {
  AI_FACTORY_PURPOSES,
  AI_PURPOSE_ROLE,
  AI_ROLE_STANDINS,
  AI_SINGLE_PROVIDER,
  aiEffortFor,
  aiModelFor,
  aiOwnOnly,
  aiPurposeSource,
  aiRoleKind,
  type AiChatRole,
  type AiConnectionView,
  type AiModelView,
  type AiPurpose,
  type AiSetupView,
} from "./ai-connections";

/**
 * What serves a task by a set-up (ADR 0109, 0173, 0181): the course factory's own pick, and the task's
 * provider, model and effort as the settings page shows them. Apart from ai-connections.ts for its size.
 */

/** A provider as the factory tells them apart: a vendor once, an own server by its address (ADR 0173). */
const factoryProvider = (c: AiConnectionView) => {
  if (c.vendor !== "compatible") return c.vendor;
  try {
    return `compatible:${c.endpoint ? new URL(c.endpoint).host : c.id}`;
  } catch {
    return `compatible:${c.id}`;
  }
};

/** What a factory task without providers of its own takes now (the server's kitCandidates); null when no provider can. */
export function aiFactoryPick(
  connections: AiConnectionView[],
  routes: Partial<Record<AiPurpose, string[]>>,
  purpose: AiPurpose,
): { connection: AiConnectionView; model: AiModelView } | null {
  const own = routes[purpose]?.[0];
  if (own) {
    const c = connections.find((x) => x.id === own);
    const m = c && aiModelFor(c, purpose);
    return c && m ? { connection: c, model: m.model } : null;
  }
  const given = new Set(Object.values(routes).flat());
  const writer =
    purpose === "chat.studio.block_check"
      ? aiFactoryPick(connections, routes, "chat.studio.blocks")?.connection
      : undefined;
  const pool = connections.filter(
    (c) => given.has(c.id) && (!writer || factoryProvider(c) !== factoryProvider(writer)),
  );
  const role = AI_PURPOSE_ROLE[purpose];
  if (aiRoleKind(role) !== "chat") return null;
  const over = (c: AiConnectionView) => c.monthlyBudget !== null && c.spentThisMonth >= c.monthlyBudget;
  const weight = (m: AiModelView) =>
    m.inputPrice === null && m.outputPrice === null
      ? Number.POSITIVE_INFINITY
      : (m.inputPrice ?? 0) + (m.outputPrice ?? 0) / 4;
  for (const r of AI_ROLE_STANDINS[role as AiChatRole]) {
    const found = pool.flatMap((c) => (c.models[r] ? [{ connection: c, model: c.models[r]! }] : []));
    if (found.length)
      return found.sort(
        (a, b) => Number(over(a.connection)) - Number(over(b.connection)) || weight(a.model) - weight(b.model),
      )[0]!;
  }
  return null;
}

export interface AiTaskUse {
  connection: AiConnectionView;
  model: AiModelView;
  standIn: boolean;
  /** own: the task's own provider; inherited: another task's (`from`); factory: the course factory's pick. */
  via: "own" | "inherited" | "factory";
  from: AiPurpose | null;
  backups: number;
  effort: ReturnType<typeof aiEffortFor>;
}

/** What serves a task now, by a set-up: provider, model and effort; null when nothing does. */
export function aiTaskUse(
  setup: Pick<AiSetupView, "connections" | "routes" | "efforts" | "defaultEffort" | "knowledgeProtection">,
  purpose: AiPurpose,
): AiTaskUse | null {
  const { connections, routes } = setup;
  const fallback = setup.defaultEffort ?? "medium";
  const byId = (id: string | undefined) => (id ? connections.find((c) => c.id === id) : undefined);
  const has = (p: AiPurpose) => (routes[p] ?? []).some((id) => byId(id) && aiModelFor(byId(id)!, p));
  if (AI_FACTORY_PURPOSES.includes(purpose) && !has(purpose)) {
    const pick = aiFactoryPick(connections, routes, purpose);
    return pick
      ? {
          connection: pick.connection,
          model: pick.model,
          standIn: pick.model.role !== AI_PURPOSE_ROLE[purpose],
          via: "factory",
          from: null,
          backups: 0,
          effort: aiEffortFor(pick.connection.vendor, pick.model, setup.efforts[purpose], fallback),
        }
      : null;
  }
  const source = aiOwnOnly(setup, purpose) ? (has(purpose) ? purpose : null) : aiPurposeSource(purpose, has);
  if (!source) return null;
  const serving = (routes[source] ?? []).flatMap((id) => {
    const c = byId(id);
    const m = c && aiModelFor(c, purpose);
    return c && m ? [{ c, m }] : [];
  });
  const first = serving[0]!;
  return {
    connection: first.c,
    model: first.m.model,
    standIn: first.m.standIn,
    via: source === purpose ? "own" : "inherited",
    from: source === purpose ? null : source,
    backups: AI_SINGLE_PROVIDER.includes(purpose) ? 0 : serving.length - 1,
    effort: aiEffortFor(first.c.vendor, first.m.model, setup.efforts[purpose], fallback),
  };
}
