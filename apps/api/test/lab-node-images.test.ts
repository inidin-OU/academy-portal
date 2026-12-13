import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { hashNodeToken } from "../src/labs/dispatch-ticket.js";
import { joinNode } from "../src/labs/joins.js";
import {
  claimBuild,
  finishBuild,
  forgetMissingBuilds,
  registerNode,
  setNodeStatus,
  type LabNodeRow,
} from "../src/labs/nodes.js";
import { shellText } from "./shell-text.js";

/**
 * Lab images per node, and where a node keeps them (ADR 0487, ADR 0493): a node builds the
 * environment images on the bases it runs for itself, a join hands on the console's choice of
 * images, and its agent reports where docker keeps the images and how much room is left there.
 * install.sh suggests the data disk when /data isn't a mount of its own.
 */

describe("images per node", () => {
  let ctx: TestContext;
  const tunnel = {
    endpoint: "203.0.113.5:51820",
    hubKey: randomBytes(32).toString("base64"),
    network: "10.78.0.0/24",
    apiPort: 4080,
  };
  const names: string[] = [];
  const unique = (p: string) => {
    const name = `${p}-${Math.random().toString(36).slice(2, 8)}`;
    names.push(name);
    return name;
  };
  const envs: string[] = [];
  /** An environment image on a base, as ADR 0183's resolver writes its Dockerfile. */
  async function envImage(base: string, status: "ready" | "pending"): Promise<string> {
    const hash = randomBytes(8).toString("hex");
    const image = `academy-env/${hash}:latest`;
    envs.push(hash);
    await ctx.services.sql`
      insert into lab_environment_images (hash, image, dockerfile, status, built_at, created_at)
      values (${hash}, ${image}, ${`FROM academy-lab/${base}:latest\nRUN true`}, ${status}, ${status === "ready" ? new Date() : null}, now() - interval '10 years')`;
    return image;
  }
  beforeAll(async () => {
    ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
    // What the admin console makes (its db.ts platformColumns): the portal never makes it.
    await ctx.services.sql.unsafe(`
      alter table lab_nodes add column if not exists assigned text[];
      alter table lab_node_joins add column if not exists assigned text[];`);
  }, 120_000);
  afterAll(async () => {
    for (const name of names) await setNodeStatus(ctx.services.sql, name, "removed");
    await ctx.services.sql`delete from lab_environment_images where hash = any(${envs}::text[])`;
    await ctx.close();
  });

  it("builds environment images on each node itself, on the bases it runs (ADR 0493)", async () => {
    const sql = ctx.services.sql;
    await sql`delete from lab_node_environment_images`;
    await sql`update lab_environment_images set status = 'ready' where status in ('pending', 'building')`;
    const one = (await registerNode(sql, { name: unique("own-a"), address: "https://10.10.30.7:7071" })).node;
    const two = (await registerNode(sql, { name: unique("own-b"), address: "https://10.10.30.8:7071" })).node;
    const onGo = await envImage("go", "pending");
    // The images earlier tests made count as built on both nodes: only this one is to be built.
    await sql`
      insert into lab_node_environment_images (node_id, hash, status)
      select n.id, e.hash, 'ready' from lab_environment_images e, (values (${one.id}::uuid), (${two.id}::uuid)) as n (id)
      where e.image <> ${onGo}`;
    // A node running no language builds nothing; one running go builds go's image, once.
    expect(await claimBuild(sql, { ...one, languages: [] })).toBeUndefined();
    const goOnly = { ...one, languages: ["go"] as LabNodeRow["languages"] };
    const first = await claimBuild(sql, goOnly);
    expect(first?.dockerfile.split("\n")[0]).toBe("FROM academy-lab/go:latest");
    expect(await claimBuild(sql, goOnly)).toBeUndefined();
    // A failed build leaves the image failed while no node has it, and isn't tried again by that node.
    expect(await finishBuild(sql, one, first!.hash, { ok: false, log: "step 3\nno space left" })).toBe(true);
    const status = async () =>
      (
        await sql<{ status: string; error: string | null }[]>`
        select status, error from lab_environment_images where hash = ${first!.hash}`
      )[0];
    expect(await status()).toEqual({ status: "failed", error: "no space left" });
    expect(await claimBuild(sql, goOnly)).toBeUndefined();
    // The second node builds the go images for itself; one good build makes the image ready.
    const goTwo = { ...two, languages: ["go"] as LabNodeRow["languages"] };
    let built = false;
    for (let b = await claimBuild(sql, goTwo); b; b = await claimBuild(sql, goTwo)) {
      expect(await finishBuild(sql, two, b.hash, { ok: true, log: "ok" })).toBe(true);
      if (b.image === onGo) built = true;
    }
    expect(built).toBe(true);
    expect(await status()).toEqual({ status: "ready", error: null });
    expect(await finishBuild(sql, one, first!.hash, { ok: true, log: "again" })).toBe(false);
    for (const n of [one, two]) await setNodeStatus(sql, n.name, "removed");
  });

  it("builds a ready image again once its node no longer has it", async () => {
    const sql = ctx.services.sql;
    const node = (await registerNode(sql, { name: unique("heal"), address: "https://10.10.30.9:7071" })).node;
    const goNode = { ...node, languages: ["go"] as LabNodeRow["languages"] };
    const image = await envImage("go", "ready");
    const hash = image.slice("academy-env/".length, -":latest".length);
    // Every other image counts as built here (no finish time); this one was built ten minutes ago.
    await sql`
      insert into lab_node_environment_images (node_id, hash, status, finished_at)
      select ${node.id}, e.hash, 'ready', case when e.hash = ${hash} then now() - interval '10 minutes' end
      from lab_environment_images e`;
    expect(await claimBuild(sql, goNode)).toBeUndefined();
    // Still listed: kept. Missing: forgotten, and handed out to the node again.
    expect(await forgetMissingBuilds(sql, node, [image])).toBe(0);
    expect(await forgetMissingBuilds(sql, node, [])).toBe(1);
    expect((await claimBuild(sql, goNode))?.image).toBe(image);
    // A build that just finished waits out a beat sent before it was done.
    expect(await finishBuild(sql, node, hash, { ok: true, log: "ok" })).toBe(true);
    expect(await forgetMissingBuilds(sql, node, [])).toBe(0);
    await setNodeStatus(sql, node.name, "removed");
  });

  it("hands a join's choice on to the node, and keeps it when it joins again without one", async () => {
    const sql = ctx.services.sql;
    const name = unique("chosen");
    const join = async (assigned: string[] | null) => {
      const token = `lj_${randomBytes(32).toString("base64url")}`;
      await sql`insert into lab_node_joins (name, class, token_hash, expires_at, assigned)
        values (${name}, 'standard', ${hashNodeToken(token)}, now() + interval '1 day', ${assigned}::text[])`;
      return (await joinNode(sql, tunnel, token, randomBytes(32).toString("base64"), randomBytes(32))).node;
    };
    expect((await join(["php", "go"])).assigned).toEqual(["php", "go"]);
    await setNodeStatus(sql, name, "removed");
    // A repair's join made without a choice: what the node had stays.
    expect((await join(null)).assigned).toEqual(["php", "go"]);
    await setNodeStatus(sql, name, "removed");
    expect((await join([])).assigned).toEqual([]);
  });
});

describe("install.sh suggests the data disk", () => {
  const script = shellText(new URL("../../../", import.meta.url), "install.sh");
  const fn = (name: string) => {
    const at = script.indexOf(`${name}() {`);
    const oneLine = script.indexOf("\n", at);
    return script.slice(at, script.slice(at, oneLine).includes("; }") ? oneLine : script.indexOf("\n}\n", at) + 3);
  };
  const header = "Filesystem 1048576-blocks Used Available Capacity Mounted on";
  function guess(mounts: string[]): string {
    const fake = `
df() {
  case "$*" in
    "-P /"|"-P /data") echo "${header}"; echo "/dev/sda1 40 1 39 3% /" ;;
    "-Pm /") echo "${header}"; echo "/dev/sda1 40960 1024 39936 3% /" ;;
    "-Pm -x tmpfs -x devtmpfs -x overlay -x squashfs") echo "${header}"; printf '%s\\n' ${mounts.map((m) => `"${m}"`).join(" ")} ;;
    *) echo "${header}"; printf '%s\\n' ${mounts.map((m) => `"${m}"`).join(" ")} | awk -v m="\${*: -1}" '$6 == m' ;;
  esac
}
${fn("free_gb")}
${fn("data_disk_guess")}
data_disk_guess
`;
    return execFileSync("bash", ["-c", fake], { encoding: "utf8" }).trim();
  }

  it("names the bigger disk when /data isn't a mount of its own", () => {
    const system = "/dev/sda1 40960 1024 39936 3% /";
    expect(guess([system, "/dev/sdb1 1000000 1000 972800 1% /d", "/dev/sda15 100 10 90 10% /boot/efi"])).toBe("/d");
    // Nothing bigger than the system disk, or under 50 GB: no suggestion.
    expect(guess([system, "/dev/sdc1 30720 10 30710 1% /srv"])).toBe("");
    expect(guess([system])).toBe("");
  });
});
