/** Unknown feature names use the fake provider's grounded default, including names shared with Object. */
import { expect, it } from "vitest";
import { z } from "zod";
import { FakeProvider } from "../src/ai/fake.js";
import type { JsonRequest } from "../src/ai/provider.js";

it.each(["toString", "constructor", "__proto__"])("uses the default for undeclared feature %s", async (name) => {
  const request = {
    feature: name as JsonRequest<unknown>["feature"],
    system: "",
    prompt: "Course question",
    sources: [],
    schema: z.object({ answer: z.string(), grounded: z.boolean() }),
  };
  const result = await new FakeProvider().generateJson(request);
  expect(result.value).toEqual({ answer: expect.any(String), grounded: false });
});
