import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LabProject } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";

/** Saved lab states are part of the person's data (ADR 0187; Art. 15, 20 GDPR). */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } });
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

describe("saved lab states", () => {
  it("are listed in the data export and downloadable by the project's owner only", async () => {
    const owner = await signup(ctx.app);
    const colleague = await addUser(ctx.app, owner, "trainer");
    const project: LabProject = (
      await call(owner, "POST", "/v1/lab-projects", { title: "With a database", language: "web" })
    ).json().project;
    const archive = Buffer.from("a tar archive of the session's services");
    const stateId = await ctx.services.labStates.saveMilestone(
      { id: project.id, tenantId: owner.user.tenantId },
      "First milestone",
      archive,
    );

    const exported = await call(owner, "GET", "/v1/me/export");
    expect(exported.statusCode).toBe(200);
    expect(exported.body).toContain(stateId);
    expect(exported.body).toContain("labProjectStates");

    const download = await call(owner, "GET", `/v1/lab-projects/${project.id}/states/${stateId}`);
    expect(download.statusCode).toBe(200);
    expect(download.headers["content-type"]).toBe("application/x-tar");
    expect(download.rawPayload.equals(archive)).toBe(true);
    expect((await call(colleague, "GET", `/v1/lab-projects/${project.id}/states/${stateId}`)).statusCode).toBe(404);
  });
});
