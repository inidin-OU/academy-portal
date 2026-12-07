// The test impact map's baseline (ADR 0361): what every file runs just by starting and stopping the
// app. scripts/test-impact.mjs leaves these functions out of what a file "touches".
import { expect, it } from "vitest";
import { createTestApp } from "./helpers.js";

it("starts and stops the app", async () => {
  const ctx = await createTestApp();
  expect(ctx.app.server).toBeDefined();
  await ctx.close();
  // Counting calls slows the app's start down; a busy runner needs longer.
}, 60_000);
