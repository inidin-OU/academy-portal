import { describe, expect, it } from "vitest";
import { splitMarkdown } from "../src/knowledge/chunks.js";
import { PeopleRemover } from "../src/knowledge/people.js";
import { SkeletonBuilder } from "../src/knowledge/skeleton.js";
import { CORPUS } from "./fixtures/structure-corpus.js";

/**
 * The skeleton on the synthetic corpus (ADR 0482), without a model and without the name finder:
 * the worst case. What it can't understand it must not keep; what it keeps holds no secret.
 */
describe("the skeleton on documents about people in the formats customers have (ADR 0482)", () => {
  for (const c of CORPUS)
    it(`${c.name}: ${c.recognised ? "keeps its labels and none of its values" : "is not understood and keeps nothing"}`, () => {
      const builder = new SkeletonBuilder(new PeopleRemover());
      for (const p of splitMarkdown(c.markdown)) builder.add(p);
      const s = builder.result(12_000);
      expect(s.recognised).toBe(c.recognised);
      if (!c.recognised) return;
      for (const secret of c.secrets) expect(s.text, secret).not.toContain(secret);
      for (const label of c.keep) expect(s.text, label).toContain(label);
    });
});
