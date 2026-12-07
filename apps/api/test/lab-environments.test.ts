import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EnvSpec, type EnvironmentView } from "@academy/contracts";
import { resolveEnvironment } from "../src/labs/environments/resolve.js";
import {
  addEnvironmentVersion,
  createEnvironment,
  environmentView,
  rebuildEnvironment,
} from "../src/labs/environments/store.js";
import { HttpError } from "../src/errors.js";
import { bearer, createTestApp, type TestContext } from "./helpers.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { registerNode } from "../src/labs/nodes.js";
import { RemoteSandbox } from "../src/labs/remote-sandbox.js";
import type { Sandbox, SandboxResult } from "../src/labs/sandbox.js";

const spec = (input: Record<string, unknown>) => EnvSpec.parse({ preview: { kind: "none" }, ...input });
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof HttpError ? err.code : String(err);
  }
  return "accepted";
};

describe("resolving a lab environment", () => {
  it("makes the same image of the same choice, whatever order the blocks were picked in", () => {
    const a = resolveEnvironment(
      spec({ base: "php-8.4", blocks: ["composer", "mariadb"], preview: { kind: "web-http" } }),
    );
    const b = resolveEnvironment(
      spec({ base: "php-8.4", blocks: ["mariadb", "composer"], preview: { kind: "web-http" } }),
    );
    expect(a.hash).toBe(b.hash);
    expect(a.image).toMatch(/^academy-env\/[0-9a-f]{16}:latest$/);
    expect(a.dockerfile.split("\n")[0]).toBe("FROM academy-lab/php:latest");
    // PHP gets the driver for the database it was given.
    expect(a.dockerfile).toContain("docker-php-ext-install pdo_mysql");
    expect(
      (a.devcontainer.customizations as { academy: { services: { name: string }[]; preview: { port: number } } })
        .academy,
    ).toMatchObject({
      services: [{ name: "mariadb" }],
      preview: { kind: "web-http", port: 8080 },
    });
  });

  it("leaves out what a front-end course doesn't need", () => {
    const front = resolveEnvironment(spec({ base: "php-8.4", blocks: ["composer"], preview: { kind: "web-http" } }));
    expect(front.dockerfile).not.toMatch(/mariadb|postgres/);
    expect(front.hash).not.toBe(
      resolveEnvironment(spec({ base: "php-8.4", blocks: ["composer", "mariadb"], preview: { kind: "web-http" } }))
        .hash,
    );
    // Shared lines go in once: PHPUnit brings Composer, and Composer alone adds nothing more.
    const both = resolveEnvironment(spec({ base: "php-8.4", blocks: ["composer", "phpunit"] }));
    expect(both.dockerfile.match(/COPY --from=composer/g)).toHaveLength(1);
  });

  it("counts places by memory: a database server makes an M session take two", () => {
    expect(resolveEnvironment(spec({ base: "python-3.12", resources: "S" })).places).toBe(1);
    expect(resolveEnvironment(spec({ base: "python-3.12", resources: "L" })).places).toBe(2);
    expect(resolveEnvironment(spec({ base: "php-8.4", blocks: ["mariadb"], resources: "M" })).places).toBe(2);
  });

  it("refuses what can't work", () => {
    expect(refusal(() => resolveEnvironment(spec({ base: "cobol-85" })))).toBe("env_unknown_base");
    expect(refusal(() => resolveEnvironment(spec({ base: "python-3.12", blocks: ["xdebug"] })))).toBe("env_block_base");
    expect(refusal(() => resolveEnvironment(spec({ base: "php-8.4", blocks: ["nosql-thing"] })))).toBe(
      "env_unknown_block",
    );
    expect(refusal(() => resolveEnvironment(spec({ base: "php-8.4", blocks: ["git", "git"] })))).toBe(
      "env_block_twice",
    );
    expect(refusal(() => resolveEnvironment(spec({ base: "php-8.4", blocks: ["mariadb"], lifecycle: "batch" })))).toBe(
      "env_needs_session",
    );
    expect(
      refusal(() =>
        resolveEnvironment(spec({ base: "php-8.4", blocks: ["mariadb"], preview: { kind: "web-http", port: 3306 } })),
      ),
    ).toBe("env_port_twice");
  });
});

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
  // These choices' images wait to be built here: another file in this worker may have built or failed
  // them already (images belong to the choice's hash, ADR 0360).
  const hashes = [["composer"], ["intl"], ["composer", "mariadb"]].map(
    (blocks) => resolveEnvironment(spec({ base: "php-8.4", blocks, preview: { kind: "web-http" } })).hash,
  );
  await ctx.services.sql`
    update lab_environment_images set status = 'pending', node_id = null, lease_until = null, error = null, log = null, built_at = null
    where hash in ${ctx.services.sql(hashes)}
  `;
});
afterAll(() => ctx.close());

/** A platform environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: {
  key: string;
  title: string;
  template?: boolean;
  spec: Record<string, unknown>;
}): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    {
      tenantId: null,
      description: "",
      template: input.template ?? false,
      key: input.key,
      title: input.title,
      spec: spec(input.spec),
    },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

describe("lab environments in versions", () => {
  it("take a new version only for a changed choice, and refuse a key twice", async () => {
    const key = `php-web-${randomBytes(3).toString("hex")}`;
    const env = await platformEnvironment({
      key,
      title: "PHP 8.4 Web",
      template: true,
      spec: { base: "php-8.4", blocks: ["composer"], preview: { kind: "web-http" } },
    });
    expect(env).toMatchObject({
      key,
      tenantId: null,
      template: true,
      versions: 1,
      latest: { version: 1, imageStatus: "pending" },
    });
    await expect(platformEnvironment({ key, title: "Again", spec: { base: "php-8.4" } })).rejects.toMatchObject({
      code: "env_key_taken",
    });

    // The same choice again is no new version; another one is.
    expect(
      await addEnvironmentVersion(
        ctx.services.sql,
        env.id,
        spec({ base: "php-8.4", blocks: ["composer"], preview: { kind: "web-http" } }),
      ),
    ).toEqual({ version: 1, created: false });
    expect(
      await addEnvironmentVersion(
        ctx.services.sql,
        env.id,
        spec({ base: "php-8.4", blocks: ["composer", "mariadb"], preview: { kind: "web-http" } }),
      ),
    ).toEqual({ version: 2, created: true });
    const latest = await environmentView(ctx.services.sql, env.id);
    expect(latest).toMatchObject({ versions: 2, latest: { version: 2 } });
    expect(latest.latest.resolution.hash).not.toBe(env.latest.resolution.hash);
  });
});

describe("environment images on lab nodes", () => {
  /** The node's calls, through the app. */
  const transport =
    (token: string): Transport =>
    async (method, path, body) => {
      const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
  const quiet = { info: () => {}, error: () => {} };

  /** Stands in for docker: "builds" by remembering the image, and fails what it is told to. */
  function builder(fail: (dockerfile: string) => string | null) {
    const have: string[] = [];
    const sandbox: Sandbox = {
      languages: async () => ["php"],
      images: async () => [...have],
      build: async (req) => {
        const why = fail(req.dockerfile);
        if (why) return { ok: false, log: `Step 2/3\n${why}` };
        have.push(req.image);
        return { ok: true, log: `built ${req.image}\n$ ${req.smoke.join("\n$ ")}` };
      },
      execute: async (req): Promise<SandboxResult> => ({
        stdout: `ran in ${req.image ?? "the language's image"}\n`,
        stderr: "",
        exitCode: 0,
        timedOut: false,
        durationMs: 1,
        tests: [],
      }),
    };
    return { sandbox, have };
  }

  async function nodeWith(sandbox: Sandbox) {
    const { token } = await registerNode(ctx.services.sql, { name: `build-${randomBytes(3).toString("hex")}` });
    const agent = new LabAgent({
      client: new NodeClient(transport(token)),
      sandbox,
      slots: 1,
      version: "test",
      log: quiet,
      claimWaitMs: 0,
    });
    await agent.heartbeat();
    return agent;
  }

  /** Lets the node build until this environment's image is no longer waiting. */
  async function buildUntilDone(agent: LabAgent, id: string): Promise<EnvironmentView> {
    for (let i = 0; i < 20; i++) {
      await agent.buildNext();
      const env = await environmentView(ctx.services.sql, id);
      if (env.latest.imageStatus !== "pending" && env.latest.imageStatus !== "building") return env;
    }
    throw new Error("the image was never built");
  }

  it("are built by a node, smoke-tested, and run only where they are", async () => {
    const good = await platformEnvironment({
      key: `ok-${randomBytes(3).toString("hex")}`,
      title: "Works",
      spec: { base: "php-8.4", blocks: ["composer"], preview: { kind: "web-http" } },
    });
    const broken = await platformEnvironment({
      key: `bad-${randomBytes(3).toString("hex")}`,
      title: "Breaks",
      spec: { base: "php-8.4", blocks: ["intl"], preview: { kind: "web-http" } },
    });
    expect(good.latest.imageStatus).toBe("pending");
    expect(good.latest.resolution.smoke).toEqual(["php -v", "composer --version"]);

    const { sandbox, have } = builder((dockerfile) =>
      dockerfile.includes("intl") ? "E: Unable to locate package libicu-dev" : null,
    );
    const node = await nodeWith(sandbox);
    expect((await buildUntilDone(node, good.id)).latest).toMatchObject({ imageStatus: "ready", imageError: null });
    const failed = await buildUntilDone(node, broken.id);
    expect(failed.latest).toMatchObject({
      imageStatus: "failed",
      imageError: "E: Unable to locate package libicu-dev",
    });
    expect(have).toContain(good.latest.resolution.image);

    // The node reports the new image, so runs in it go there and nowhere else.
    const [row] = await ctx.services.sql<
      { images: string[] }[]
    >`select images from lab_nodes where name = ${node.nodeName}`;
    expect(row!.images).toContain(good.latest.resolution.image);
    const without = await nodeWith(builder(() => null).sandbox);
    const remote = new RemoteSandbox({ sql: ctx.services.sql });
    const running = remote.execute({
      language: "php",
      code: "<?php echo 1;",
      timeoutMs: 5000,
      image: good.latest.resolution.image,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await without.runNext()).toBe(false);
    for (let i = 0; i < 50 && !(await node.runNext()); i++) await new Promise((resolve) => setTimeout(resolve, 25));
    expect((await running).stdout).toBe(`ran in ${good.latest.resolution.image}\n`);

    // A failed image is built again on request; a built one only on purpose.
    await rebuildEnvironment(ctx.services.sql, broken.id, false);
    expect((await environmentView(ctx.services.sql, broken.id)).latest.imageStatus).toBe("pending");
    await expect(rebuildEnvironment(ctx.services.sql, good.id, false)).rejects.toMatchObject({
      code: "env_image_ready",
    });
    await rebuildEnvironment(ctx.services.sql, good.id, true);
    expect((await environmentView(ctx.services.sql, good.id)).latest.imageStatus).toBe("pending");
  });
});
