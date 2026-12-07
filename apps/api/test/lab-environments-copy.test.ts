import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EnvSpec } from "@academy/contracts";
// The imports are what differ between the portal's and the console's copy of this file (the console's:
// `import { catalogView, EnvSpec, resolveEnvironment } from "../src/lab-catalog.js";`).
import { catalogView, resolveEnvironment } from "../src/labs/environments/resolve.js";

/**
 * The catalogue of lab environments and how a choice resolves into an image (ADR 0183) exist twice:
 * in the portal (apps/api/src/labs/environments/) and in the admin console (apps/api/src/lab-catalog.ts), because the
 * console shows the catalogue and resolves a choice, and the portal's nodes build the image by its
 * hash. A choice must resolve to the same image in both. This test is the same file in both
 * repositories (but for its imports), with the same fixture (lab-environments-copy.json): each runs its
 * own copy against it, so a change of one that the other doesn't follow fails there.
 *
 * Changed on purpose? Change both copies, then run this test with LAB_ENV_COPY_UPDATE=1 in one
 * repository, and copy the fixture it writes into the other (the two files must be byte-equal).
 */

const FIXTURE = fileURLToPath(new URL("./lab-environments-copy.json", import.meta.url));
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

type Outcome = { image: string; sha: string } | { error: string; message: string };

/**
 * Fixed base versions as a node runs them (the portal's ADR 0517): every language's image and the relay by a
 * versioned tag. The language keys are those of the catalogue's `FROM academy-lab/<key>:latest`.
 */
const PINNED: ReadonlyMap<string, string> = new Map(
  ["python", "javascript", "go", "java", "powershell", "php", "cobol", "relay", "workplace"].map((key, i) => [
    key,
    `academy-img/platform/${key}:v${i + 2}-0123456789abcdef`,
  ]),
);

function outcome(spec: unknown, bases?: ReadonlyMap<string, string>): Outcome {
  try {
    const r = resolveEnvironment(EnvSpec.parse(spec), undefined, bases);
    return { image: r.image, sha: sha(r) };
  } catch (err) {
    const e = err as { code?: string; message: string };
    if (!e.code) throw err;
    return { error: e.code, message: e.message };
  }
}

/** Choices derived from the catalogue itself, so a base or block that only one copy has shows as a case only it has. */
function cases(): Record<string, Outcome> {
  const view = catalogView();
  const spec = (base: string, blocks: string[], more: object = {}) => ({
    base,
    blocks,
    resources: "M",
    lifecycle: "session",
    preview: { kind: "none" },
    tests: [],
    ...more,
  });
  const out: Record<string, Outcome> = {};
  for (const base of view.bases) {
    const fits = view.blocks.filter((b) => b.bases.includes(base.key));
    out[`${base.key}`] = outcome(spec(base.key, []));
    out[`${base.key} on fixed bases`] = outcome(spec(base.key, []), PINNED);
    out[`${base.key} L batch`] = outcome(spec(base.key, [], { resources: "L", lifecycle: "batch" }));
    out[`${base.key} web-http`] = outcome(spec(base.key, [], { preview: { kind: "web-http", port: 8081 } }));
    for (const block of fits) out[`${base.key} + ${block.key}`] = outcome(spec(base.key, [block.key]));
    // Every block that fits and doesn't clash with one taken before, in the catalogue's order, and again reversed.
    const taken: typeof fits = [];
    for (const block of fits)
      if (!taken.some((t) => t.conflicts.includes(block.key) || block.conflicts.includes(t.key))) taken.push(block);
    out[`${base.key} + all`] = outcome(
      spec(
        base.key,
        taken.map((b) => b.key),
      ),
    );
    out[`${base.key} + all reversed`] = outcome(spec(base.key, taken.map((b) => b.key).reverse()));
    // What doesn't fit: a block of another base, a block twice, two that clash, a database in a single run.
    const other = view.blocks.find((b) => !b.bases.includes(base.key));
    if (other) out[`${base.key} + ${other.key} (other base)`] = outcome(spec(base.key, [other.key]));
    if (fits[0]) out[`${base.key} + ${fits[0].key} twice`] = outcome(spec(base.key, [fits[0].key, fits[0].key]));
    const clash = fits.find((b) => b.conflicts.some((c) => fits.some((f) => f.key === c)));
    if (clash) out[`${base.key} + ${clash.key} clash`] = outcome(spec(base.key, [clash.key, clash.conflicts[0]!]));
    const service = fits.find((b) => b.kind === "service");
    if (service)
      out[`${base.key} + ${service.key} batch`] = outcome(spec(base.key, [service.key], { lifecycle: "batch" }));
  }
  out["unknown base"] = outcome(spec("cobol-85", []));
  out["unknown block"] = outcome(spec(view.bases[0]!.key, ["no-such-block"]));
  out["renamed base node-22"] = outcome(spec("node-22", []));
  return out;
}

describe("the catalogue of lab environments, as the portal and the console each keep it", () => {
  const actual = { catalog: sha(catalogView()), cases: cases() };

  it("is the same as in the other repository (the same fixture in both)", () => {
    if (process.env.LAB_ENV_COPY_UPDATE) writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 2)}\n`);
    const expected = JSON.parse(readFileSync(FIXTURE, "utf8")) as typeof actual;
    // The catalogue first: its hash says whether a base, a block or a setting differs at all.
    expect(actual.catalog, "the catalogue differs from the fixture: change both repositories' copies together").toBe(
      expected.catalog,
    );
    // Then each choice: the same image (its hash), or the same refusal with the same words.
    expect(actual.cases).toEqual(expected.cases);
  });

  it("resolves the cases it makes (none is left out for want of a code)", () => {
    const made = Object.entries(actual.cases);
    expect(made.length).toBeGreaterThan(20);
    expect(made.filter(([, o]) => "image" in o).length).toBeGreaterThan(10);
    expect(
      made
        .filter(([, o]) => "error" in o)
        .map(([, o]) => ("error" in o ? o.error : ""))
        .sort(),
    ).toEqual(expect.arrayContaining(["env_unknown_base", "env_unknown_block"]));
  });

  it("names no :latest base once a node runs a version of each (the portal's ADR 0517)", () => {
    for (const base of catalogView().bases) {
      const choice = { base: base.key, blocks: [], resources: "M", lifecycle: "session", preview: { kind: "none" } };
      const { dockerfile } = resolveEnvironment(EnvSpec.parse(choice), undefined, PINNED);
      expect(dockerfile, base.key).not.toMatch(/:latest\b/);
      expect(dockerfile, base.key).toMatch(/^FROM academy-img\/platform\/[a-z0-9-]+:v\d+-[0-9a-f]{16}$/m);
      expect(dockerfile, base.key).toContain("COPY --from=academy-img/platform/relay:v");
    }
  });
});
