/** The topic kits' background jobs: the block factory and the source register. */

import { isFileSource, readKitFile } from "../kits/files.js";
import { factoryWorkers, KitFactory } from "../kits/factory.js";
import { KitSourceChecker } from "../kits/sources.js";
import { contentHashes } from "../kits/knowledge-links.js";
import { checkerFirst, platformKitPicker } from "../kits/models.js";
import { kitDeepL } from "../kits/translate.js";
import { personalAcademy } from "../commons/academy.js";
import { orgPassages } from "../commons/org-courses.js";
import type { JobContext } from "./context.js";

/** The topic kits' block factory and their source register, where the factory runs at all. */
export function startKits({ services, log, config }: JobContext) {
  // The block factory of the topic kits (ADR 0181): one job at a time, where the factory runs at all.
  const kitFactory = new KitFactory({
    sql: services.sql,
    holdNew: () => services.maintenance.holdNewWork(),
    // A block or design is written only when its check has a provider other than the writer's (ADR 0181).
    pick: checkerFirst(platformKitPicker(services.aiRouter)),
    defaultEffort: config.ai.effort,
    // A person's course from an order goes into the platform's academy (ADR 0251).
    academy: () => personalAcademy(services.sql, config.cell),
    sandbox: services.sandbox,
    // Translation jobs (ADR 0241): an organisation's topic on its own DeepL, the platform's on the platform's key (ADR 0266).
    deepl: kitDeepL({ sql: services.sql, keyring: services.keyring, kms: services.kms, config }),
    read: async (url, language) => {
      // The platform's own files: their text as it was read in, sealed (ADR 0404).
      if (isFileSource(url)) return readKitFile(services.sql, services.kms, url);
      const page = await services.commons.store.readOnce(url, { language });
      return page
        ? {
            title: page.title,
            trust: page.trust,
            license: page.license,
            text: page.passages.map((p) => (p.heading ? `## ${p.heading}\n${p.text}` : p.text)).join("\n\n"),
          }
        : null;
    },
    // Knowledge providers by API (ADR 0232), an organisation's for its topics (ADR 0245): their text held for the reader, an hour in memory.
    providers: async (q, language, tenantId = null) => {
      const hits = await services.commons.providers.search(tenantId, q, language);
      services.commons.store.remember(
        hits.map((h) => ({ url: h.url, title: h.title, markdown: h.text, trust: h.provider.trust as never })),
      );
      return hits;
    },
    // The pages below a section a person gave a topic (ADR 0230).
    links: (url) => services.commons.store.links(url),
    // An organisation's knowledge sources for its internal course (ADR 0245), with the rights of the person who started the job.
    orgKnowledge: async (tenantId, accountId, query, kitTopic) => {
      if (!accountId) return [];
      const [user] = await services.sql<
        { id: string }[]
      >`select id from users where tenant_id = ${tenantId} and account_id = ${accountId} and erased_at is null`;
      if (!user) return [];
      // Only what the topic may read (ADR 0402): sources given to it, and for an internal topic those given to none.
      const hits = await orgPassages(
        services.sql,
        services.keyring,
        { tenantId, userId: user.id },
        { query, limit: 8, kitTopic },
      );
      // Each passage with its document as it is now: the course knows what it stands on (ADR 0515).
      const hashes = await contentHashes(
        services.sql,
        tenantId,
        hits.map((h) => h.documentId),
      );
      return hits.map((h) => ({
        url: h.link ?? `${config.webUrl.replace(/\/$/, "")}/knowledge?document=${h.documentId}`,
        title: h.title,
        text: h.heading ? `## ${h.heading}\n${h.text}` : h.text,
        origin: h.origin ?? null,
        document: { documentId: h.documentId, chunkId: h.chunkId, contentHash: hashes.get(h.documentId) ?? null },
      }));
    },
    // The research agent searches with the platform's web search, when an account is set up.
    search: async (q, language) => {
      if (!(await services.commons.search.available())) return { hits: [], costEur: 0 };
      const found = await services.commons.search.search(q, { count: 8, language });
      return { hits: found.hits, costEur: found.costEur };
    },
    // Its lines name the factory as their component, and each job's its kind and id (ADR 0667).
    log: log.child({ component: "portal-factory" }),
    // As many at once as the platform's setting says, never above this node's ceiling (ADR 0397).
    workers: () => factoryWorkers(services.sql, config.commons.workers),
  });
  if (config.commons.workers > 0) kitFactory.start();
  // The topic kits' source register (ADR 0228): the catalogue, pruning, the monthly check of sources and the verify jobs.
  const kitSources = new KitSourceChecker({
    sql: services.sql,
    inspect: (url) => services.commons.store.inspect(url),
    budgets: config.commons,
    log,
  });
  if (config.commons.workers > 0) kitSources.start();
  return { kitFactory, kitSources };
}
