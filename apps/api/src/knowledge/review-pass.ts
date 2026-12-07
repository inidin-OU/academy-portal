import { z } from "zod";
import {
  KNOWLEDGE_REVIEW_CHECK_SYSTEM,
  KNOWLEDGE_REVIEW_LAYOUT_SYSTEM,
  KNOWLEDGE_REVIEW_SKELETON_SYSTEM,
  reviewBlock,
} from "../ai/prompts.js";
import type { LlmProvider } from "../ai/provider.js";
import { pages, type Deps } from "./people-pass.js";

/**
 * What the organisation's review model (ADR 0482) does on the structure path: it may read the raw
 * text, being the organisation's own. It checks the skeleton for what still identifies a person,
 * writes the skeleton itself where the layout wasn't understood, and checks the description before
 * it is kept. Its own server, so no AI budget is counted.
 */

const Found = z.object({ found: z.array(z.string().max(200)).max(100) });
const Layout = z.object({ skeleton: z.string().max(12_000) });
const Check = z.object({ identifies: z.boolean(), reason: z.string().max(300) });

/** The skeleton without what the review model still finds of a person in it. */
export async function reviewSkeleton(review: LlmProvider, skeleton: string): Promise<string> {
  const r = await review.generateJson({
    feature: "knowledge_review_skeleton",
    system: KNOWLEDGE_REVIEW_SKELETON_SYSTEM,
    prompt: reviewBlock("skeleton", skeleton),
    sources: [],
    schema: Found,
  });
  let out = skeleton;
  for (const s of r.value.found.map((f) => f.trim()).filter((f) => f.length >= 2 && !/^\[[a-z]+\]$/.test(f)))
    out = out.split(s).join("[removed]");
  return out;
}

/** A skeleton the review model writes from the raw text, where the layout wasn't understood; null when it gives none. */
export async function layoutByReview(
  deps: Deps,
  review: LlmProvider,
  doc: { id: string; tenantId: string },
  maxChars: number,
): Promise<string | null> {
  let raw = "";
  for await (const page of pages(deps, doc)) {
    for (const c of page) raw += `${c.heading ? `## ${c.heading}\n` : ""}${c.text}\n\n`;
    if (raw.length >= maxChars) break;
  }
  const r = await review.generateJson({
    feature: "knowledge_review_layout",
    system: KNOWLEDGE_REVIEW_LAYOUT_SYSTEM,
    prompt: reviewBlock("document", raw.slice(0, maxChars)),
    sources: [],
    schema: Layout,
  });
  const skeleton = r.value.skeleton.trim();
  return skeleton.length >= 20 ? skeleton : null;
}

/** Whether the review model finds that a description names or lets one identify a person. */
export async function reviewIdentifies(review: LlmProvider, description: string): Promise<boolean> {
  const r = await review.generateJson({
    feature: "knowledge_review_check",
    system: KNOWLEDGE_REVIEW_CHECK_SYSTEM,
    prompt: reviewBlock("description", description),
    sources: [],
    schema: Check,
  });
  return r.value.identifies;
}
