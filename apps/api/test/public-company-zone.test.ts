import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/** Load the real module in a fresh process, apart from the calendar suites' configured operator. */
function configuredZone(value?: string) {
  const env = { ...process.env };
  if (value === undefined) delete env.COMPANY_TIME_ZONE;
  else env.COMPANY_TIME_ZONE = value;
  const moduleUrl = new URL("../src/time/zones.ts", import.meta.url).href;
  return spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "--eval",
      `import { zoneOf } from ${JSON.stringify(moduleUrl)}; console.log(zoneOf("company"));`,
    ],
    { env, encoding: "utf8" },
  );
}

describe("the Public operator's company zone", () => {
  it("uses UTC when the installer has not supplied an operator zone", () => {
    const result = configuredZone();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe("UTC");
  });

  it("uses the installation's explicit operator zone", () => {
    const result = configuredZone("Europe/Helsinki");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe("Europe/Helsinki");
  });

  it("rejects an invalid operator zone", () => {
    const result = configuredZone("Example/Nowhere");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("COMPANY_TIME_ZONE must be an IANA time zone");
  });
});
