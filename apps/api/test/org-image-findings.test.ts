import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findingsByImage, orgImageFindingsJob } from "../src/modules/labs/org-image-findings.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Security findings of an organisation's own lab images (ADR 0528): the console's job replaces what is kept, the
 * administrators find a notification once per image with a new high or critical finding, and the view groups them.
 */

let ctx: TestContext;
let tenantId = "";
let adminId = "";

beforeAll(async () => {
  ctx = await createTestApp();
  const auth = await signup(ctx.app);
  tenantId = auth.user.tenantId;
  adminId = auth.user.id;
});
afterAll(async () => {
  await ctx.close();
});

const finding = (over: Record<string, unknown> = {}) => ({
  image: "cobol-lab",
  version: 2,
  advisory: "DSA-0001-1",
  package: "openssl",
  installed: "3.5.1-1",
  severity: "high",
  summary: "a flaw",
  fixed: ["3.5.1-2"],
  firstSeenAt: "2026-12-01T08:00:00Z",
  ...over,
});
const notes = () =>
  ctx.services.sql<{ kind: string; data: { title: string; path: string } }[]>`
    select kind, data from notifications where user_id = ${adminId} and kind = 'lab_image_security'`;

describe("findings of an organisation's own lab images", () => {
  it("keeps them, tells the administrators once per image with a new high or critical one, and replaces them", async () => {
    const sql = ctx.services.sql;
    const low = finding({ advisory: "DSA-0002-1", package: "zlib", severity: "low" });
    expect(await orgImageFindingsJob(sql, { tenantId, findings: [finding(), low] })).toEqual({ kept: 2, notified: 1 });
    expect((await notes()).map((n) => n.data)).toEqual([
      expect.objectContaining({ title: "cobol-lab", path: "/admin/lab-images" }),
    ]);
    // The same again: no new notification.
    expect(await orgImageFindingsJob(sql, { tenantId, findings: [finding(), low] })).toEqual({ kept: 2, notified: 0 });
    expect(await notes()).toHaveLength(1);
    const view = await findingsByImage(sql, tenantId);
    expect(view.get("cobol-lab")?.map((f) => f.severity)).toEqual(["high", "low"]);
    // Fixed: an empty list clears them.
    expect(await orgImageFindingsJob(sql, { tenantId, findings: [] })).toEqual({ kept: 0, notified: 0 });
    expect((await findingsByImage(sql, tenantId)).size).toBe(0);
  });

  it("refuses a payload out of shape, and says when the organisation is gone", async () => {
    const sql = ctx.services.sql;
    await expect(orgImageFindingsJob(sql, { tenantId, findings: [finding({ severity: "dire" })] })).rejects.toThrow();
    expect(await orgImageFindingsJob(sql, { tenantId: "00000000-0000-4000-8000-000000000000", findings: [] })).toEqual({
      kept: 0,
      notified: 0,
      gone: true,
    });
  });
});
