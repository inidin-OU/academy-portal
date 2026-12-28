/** Reading a job's pages: only from the register or the job, a person's given pages as theirs (ADR 0228, 0395). */
import { pathRules } from "../../paths.js";
import { markOwn } from "../../research.js";
import { describeSource, vetSource } from "../../scout.js";
import { admitted, approveSource } from "../../sources.js";
import type { FactoryHost } from "../host.js";
import { type JobRow, SOURCE_CHARS } from "../types.js";
import { debugIgnored } from "../../../logging/ignored.js";

/**
 * Reads pages for the job, only sources in the register (ADR 0228). Pages a person gave when
 * starting the job go into it as the person's: they answer for them.
 */
/**
 * Addresses a model wrote (a block's sources, a claim's source) are read only when the job already
 * knows them: read for it, or in the register for its owner (ADR 0395). An address an instruction
 * in some material made up (one carrying an organisation's text in its query, say) is never fetched.
 */
export async function knownOnly(f: FactoryHost, job: JobRow, urls: string[]): Promise<string[]> {
  const known: string[] = [];
  const dropped: string[] = [];
  for (const url of urls) {
    if (url in (job.state.sources ?? {}) || (await admitted(f.deps.sql, url, job.tenantId))) known.push(url);
    else dropped.push(url);
  }
  if (dropped.length) {
    const host = (u: string) => {
      try {
        return new URL(u).host;
      } catch {
        return "an invalid address";
      }
    };
    const hosts = [...new Set(dropped.map(host))].join(", ");
    await f.note(
      job,
      "sources",
      `left out ${dropped.length} address(es) the writer named that the job hadn't read and the register doesn't hold (${hosts})`,
    );
  }
  return known;
}

/** A page read for the job goes into the register as the organisation's or the person's where it belongs (ADR 0245). */
async function approveRead(f: FactoryHost, job: JobRow, named: Parameters<typeof approveSource>[1], given: boolean) {
  // An organisation's approvals are its own entries, never the shared register's (ADR 0245).
  if (given) {
    const [by] = await f.deps.sql<{ createdBy: string | null }[]>`select created_by from kit_jobs where id = ${job.id}`;
    await approveSource(
      f.deps.sql,
      named,
      { kind: "person", account: by?.createdBy ?? null, basis: "given by a person when starting the job" },
      job.tenantId,
    );
  }
  // An organisation's internal course reads what it chose, as its own entry (ADR 0245).
  if (!pathRules(job.workPath).register && job.tenantId) {
    await approveSource(
      f.deps.sql,
      named,
      { kind: "internal", basis: "read for the organisation's internal course" },
      job.tenantId,
    );
  }
}

/** Reads the pages a step names into the job: those in the register or let in by the source agent; others left out. */
export async function readSources(
  f: FactoryHost,
  job: JobRow,
  urls: string[],
  language: string,
  given = false,
): Promise<void> {
  job.state.sources ??= {};
  for (const url of urls) {
    if (url in job.state.sources) continue;
    const page = await f.deps
      .read(url, language)
      .catch(debugIgnored("kits.page-read", "a page that can't be read is left out", null));
    const named = page ? { url, title: page.title, trust: page.trust, license: page.license } : null;
    if (named) await approveRead(f, job, named, given);
    // A page the writer named that isn't in the register yet: the source agent checks it first.
    if (
      page &&
      !(await admitted(f.deps.sql, url, job.tenantId)) &&
      !(await vetSource(f.tools, job, { url, title: page.title, language }))
    ) {
      job.state.sources[url] = null;
      await f.note(job, "sources", `left out ${url}: its use isn't clearly allowed (not in the source register)`);
      continue;
    }
    // A page the research agent read for this job counts too.
    job.state.sources[url] = page ? { title: page.title, text: page.text.slice(0, SOURCE_CHARS) } : null;
    if (page?.own) markOwn(job, url);
    await f.note(job, "sources", page ? `read ${url}` : `could not read ${url} (site rules, or not reachable)`);
    // A source without its summary yet gets one, in the platform's own words (ADR 0244).
    if (page) await describeSource(f.tools, job, url, page.text);
  }
}
