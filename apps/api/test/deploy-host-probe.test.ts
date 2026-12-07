import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * The host probe's side here (ADR 0446): the portal's update sets nothing up. The probe's installer and the
 * firewall's rule for its port (academy-network) are the admin console's (its deploy/host-probe/install.sh and
 * deploy/academy-network, ADR 0449 and its ADR 0007), which reads the probes and writes its list of servers
 * itself (its ADR 0001). The portal keeps byte-for-byte copies for the servers that have only its checkout:
 * lab nodes, media and TURN servers, whose installer runs the probe's (ADR 0484).
 */

const root = resolve(import.meta.dirname, "../../..");
const update = shellText(root, "deploy/update.sh");

describe("the portal's update", () => {
  it("is no longer set up by the portal's update: the console reads the probes (its ADR 0001)", () => {
    expect(update).not.toMatch(/host_probe|HOST_PROBE/);
    expect(update).toMatch(/relay_node "\$dir"\n {2}network_tool "\$dir"\n/);
    // Only the node roles of install.sh run the copy (ADR 0484).
    const install = shellText(root, "install.sh");
    expect(install).toContain(
      'bash "$here/deploy/host-probe/install.sh" --client-cert "$HOST_PROBE_CLIENT_CERT" --listen "$THIS_ADDR"',
    );
    // Lab nodes run their own repository's copy (ADR 0497).
    expect(install).toMatch(/! has_role rtc && ! has_role turn \|\| host_probe_node/);
    expect(readFileSync(join(root, "deploy/host-probe/install.sh"), "utf8")).toContain(
      "This file exists in both repositories, byte for byte",
    );
    // Nor the fleet agent: monitoring goes through the console.
    expect(update).not.toMatch(/fleet_agent|install-fleet-agent/);
  });

  it("installs no firewall tool in the deploy: the console's is the source, the deploy only checks its version", () => {
    expect(existsSync(join(root, "deploy/release/academy-network"))).toBe(false);
    expect(update).toContain("ACADEMY_NETWORK_MIN=");
    expect(update).not.toContain('install -m 0755 "$dir/deploy/release/academy-network"');
    expect(update).not.toMatch(/install -m 0755 .*academy-network/);
  });

  it("keeps a copy of the console's firewall tool for lab nodes, which have no console (the console's ADR 0007)", () => {
    const own = readFileSync(join(root, "deploy/academy-network"), "utf8");
    expect(own).toContain("This file exists in both repositories, byte for byte");
    const version = (text: string, key: string) => Number(new RegExp(`^${key}=([0-9]+)$`, "m").exec(text)?.[1]);
    // The deploy's minimum is met by the copy: a lab node never warns that its own tool is too old.
    expect(version(own, "ACADEMY_NETWORK_VERSION")).toBeGreaterThanOrEqual(version(update, "ACADEMY_NETWORK_MIN"));
    expect(version(update, "ACADEMY_NETWORK_MIN")).toBeGreaterThan(0);
  });
});
