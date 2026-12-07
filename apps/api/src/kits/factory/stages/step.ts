/** One stage of a block job: the stage's function by the job's stage. */
import { ensureGiven, pickGiven } from "../../given.js";
import type { FactoryHost } from "../host.js";
import type { BlockStage, JobRow, Stage } from "../types.js";
import { claims } from "./claims.js";
import { context } from "./common.js";
import { repair } from "./repair.js";
import { review } from "./review.js";
import { run } from "./run.js";
import { security } from "./security.js";
import { readSources } from "./sources.js";
import { originality, units } from "./units.js";
import { checklist, write } from "./write.js";

export async function step(f: FactoryHost, job: JobRow): Promise<Stage | null> {
  switch (job.stage as BlockStage | "finish" | null) {
    case "finish":
      return null;
    case "sources":
    case null: {
      const { topic } = await context(f, job);
      await readSources(f, job, job.state.sourceUrls ?? [], topic.language, true);
      // The pages a person gave the topic that fit this block (ADR 0230).
      const { block } = await context(f, job);
      const given = await ensureGiven(f.tools, job);
      if (given.length) await readSources(f, job, pickGiven(given, `${block.title} ${block.brief}`, 5), topic.language);
      return job.kind === "write" ? "checklist" : "units";
    }
    case "checklist":
      return checklist(f, job);
    case "write":
      return write(f, job);
    case "units":
      return units(f, job);
    case "originality":
      return originality(f, job);
    case "run":
      return run(f, job);
    case "review":
      return review(f, job);
    case "claims":
      return claims(f, job);
    case "security":
      return security(f, job);
    case "repair":
      return repair(f, job);
  }
}
