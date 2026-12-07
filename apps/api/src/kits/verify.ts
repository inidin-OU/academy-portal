import { z } from "zod";
import type { KitBlockBody } from "@academy/contracts";
import type { JobRow, Stage } from "./factory.js";
import { research, type ResearchTools } from "./research.js";
import { CHECK_EVERY, registerSources } from "./sources.js";

/**
 * A verify job (ADR 0228): for a topic's approved statements that rest on a model's check, one per
 * run, the research agent looks for a source. A source that says it makes the source the statement's
 * basis; one that says otherwise sends it to a person; none leaves it on the model's check until the
 * next month.
 */

const Verdict = z.object({
  verdict: z.enum(["supported", "contradicted", "unclear"]),
  quote: z.string().describe("The source's words the verdict rests on"),
});

export async function verifyStep(t: ResearchTools, job: JobRow): Promise<Stage | null> {
  const [row] = await t.sql<
    { id: string; claimKey: string; title: string; language: string; body: KitBlockBody | null }[]
  >`
    select b.id, b.claim_key, c.title, c.language, v.body
    from kit_catalog_basis b
    join kit_catalog c on c.id = b.entry_id
    join kit_topics t on kit_topic_key(t.tenant_id, t.key) = c.topic_key
    left join kit_block_versions v on v.id = c.version_id
    where t.id = ${job.topicId} and b.basis = 'model' and b.next_check_at <= now()
    order by b.next_check_at
    limit 1
  `;
  if (!row) return null;
  const later = (note: string) =>
    t.sql`update kit_catalog_basis set checked_at = now(), next_check_at = now() + ${CHECK_EVERY}::interval, note = ${note} where id = ${row.id}`;
  const sentence = row.body?.claims.find((c) => c.key === row.claimKey)?.sentence;
  if (!sentence) {
    await t.sql`update kit_catalog_basis set next_check_at = null where id = ${row.id}`;
    return "verify";
  }
  const [found] = await research(
    t,
    job,
    "verify",
    [
      {
        question: `Is this statement correct, and which official source says so? "${sentence}"`,
        why: `a statement of "${row.title}" rests on a model's check; a source would prove it`,
      },
    ],
    row.language,
  );
  if (!found?.answer || !found.sources.length) {
    await later("no usable source found yet");
    await t.note(job, "verify", `${row.claimKey}: no usable source yet`);
    return "verify";
  }
  const out = await t.ask(job, "claims", null, {
    system:
      "You judge a statement of a course by what sources say about it. supported: they say it (quote the words). contradicted: they say otherwise (quote it). unclear: they don't settle it. Judge by the sources only.",
    prompt: `Statement: ${sentence}\n\nWhat the sources say: ${found.answer}\n${found.sources.map((s) => `${s.url}: "${s.quote}"`).join("\n")}`,
    schema: Verdict,
  });
  const url = found.sources[0]!.url;
  if (out.value.verdict === "supported") {
    const ids = await registerSources(t.sql, found.sources);
    await t.sql`
      update kit_catalog_basis set basis = 'source', source_id = ${ids.get(url) ?? null}, status = 'ok', note = ${`source found: ${url}`}, checked_at = now(), next_check_at = null
      where id = ${row.id}
    `;
    await t.note(job, "verify", `${row.claimKey}: now rests on ${url}`);
  } else if (out.value.verdict === "contradicted") {
    await t.sql`
      update kit_catalog_basis set status = 'review', note = ${`contradicted by ${url}`}, checked_at = now(),
        next_check_at = now() + ${CHECK_EVERY}::interval
      where id = ${row.id}
    `;
    await t.note(job, "verify", `${row.claimKey}: contradicted by ${url}, a person must look`);
  } else {
    await later(`a source was found (${url}) but doesn't settle it`);
    await t.note(job, "verify", `${row.claimKey}: ${url} doesn't settle it`);
  }
  return "verify";
}
