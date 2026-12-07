import { describe, expect, it } from "vitest";
import { ConnectorManifest, ContentEnvelope, checkSettings, localText, type SettingField } from "./index";

const manifest = {
  id: "academy.fileshare",
  name: { en: "File server", de: "File-Server" },
  version: "1.0.0",
  protocol: 1,
  publisher: "academy",
  contentTypes: ["document"],
  capabilities: { sync: true, browse: true, fetch: true },
  settings: [{ key: "root", type: "path", label: { en: "Root" }, required: true, scope: "local" }],
  sourceSettings: [
    { key: "path", type: "path", label: { en: "Folder" }, required: true, browse: true },
    { key: "include", type: "list", label: { en: "Include" }, default: ["**/*.pdf"] },
    { key: "mode", type: "select", label: { en: "Mode" }, options: [{ value: "full", label: { en: "Full" } }] },
  ],
};

describe("manifest", () => {
  it("accepts a valid manifest and fills defaults", () => {
    const m = ConnectorManifest.parse(manifest);
    expect(m.capabilities.delta).toBe(false);
    expect(m.sourceSettings[0]!.scope).toBe("portal");
    expect(localText(m.name, "de")).toBe("File-Server");
    expect(localText(m.name, "fr")).toBe("File server");
  });

  it("rejects duplicate keys, a select without options and a browsable non-path field", () => {
    expect(
      ConnectorManifest.safeParse({ ...manifest, settings: [...manifest.settings, ...manifest.settings] }).success,
    ).toBe(false);
    expect(
      ConnectorManifest.safeParse({ ...manifest, sourceSettings: [{ key: "m", type: "select", label: { en: "M" } }] })
        .success,
    ).toBe(false);
    expect(
      ConnectorManifest.safeParse({
        ...manifest,
        sourceSettings: [{ key: "m", type: "string", label: { en: "M" }, browse: true }],
      }).success,
    ).toBe(false);
    expect(ConnectorManifest.safeParse({ ...manifest, id: "Has Spaces" }).success).toBe(false);
  });
});

describe("checkSettings", () => {
  const fields = ConnectorManifest.parse(manifest).sourceSettings as SettingField[];

  it("coerces, fills defaults and reports problems", () => {
    const { values, problems } = checkSettings(fields, { path: " /share/docs ", mode: "full" }, "portal");
    expect(values).toEqual({ path: "/share/docs", include: ["**/*.pdf"], mode: "full" });
    expect(problems).toEqual([]);
    expect(checkSettings(fields, { include: "a, b\nc" }, "portal").values.include).toEqual(["a", "b", "c"]);
    expect(checkSettings(fields, { mode: "other", extra: 1 }, "portal").problems).toEqual([
      { key: "extra", problem: "unknown" },
      { key: "path", problem: "missing" },
      { key: "mode", problem: "option" },
    ]);
  });

  it("normalizes HTTP settings and reports malformed or unsupported addresses as field errors", () => {
    const urls = ConnectorManifest.parse({
      ...manifest,
      sourceSettings: [{ key: "endpoint", type: "url", label: { en: "Endpoint" } }],
    }).sourceSettings;
    for (const [input, expected] of [
      ["  https://portal.example.test/  ", "https://portal.example.test"],
      ["http://portal.example.test/catalog/", "http://portal.example.test/catalog"],
    ]) {
      expect(checkSettings(urls, { endpoint: input }, "portal")).toEqual({
        values: { endpoint: expected },
        problems: [],
      });
    }
    for (const input of ["a local label", "ftp://files.example.test", 17]) {
      expect(checkSettings(urls, { endpoint: input }, "portal")).toEqual({
        values: {},
        problems: [{ key: "endpoint", problem: "type" }],
      });
    }
  });

  it("only takes the fields of its scope", () => {
    const connector = ConnectorManifest.parse(manifest).settings as SettingField[];
    expect(checkSettings(connector, { root: "/x" }, "portal").problems).toEqual([{ key: "root", problem: "unknown" }]);
    expect(checkSettings(connector, { root: "/x" }, "local").values).toEqual({ root: "/x" });
  });
});

describe("content", () => {
  it("tells content types apart", () => {
    expect(ContentEnvelope.parse({ type: "document", version: 1, markdown: "# A" }).type).toBe("document");
    expect(ContentEnvelope.safeParse({ type: "music", version: 1 }).success).toBe(false);
  });
});
