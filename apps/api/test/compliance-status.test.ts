import { describe, expect, it } from "vitest";
import { complianceStatus } from "../src/ops/compliance-status.js";

describe("safe deployment readback", () => {
  it("reports the deployed contract versions, complete live card and real default", () => {
    expect(complianceStatus("NODE_ENV=production\0JWT_SECRET=must-not-be-printed\0")).toMatchObject({
      dpaVersion: "2026-12-1",
      termsVersion: "2026-11-5",
      orgDeleteAfterExportDays: 30,
      erasureSettingSource: "application_default",
      liveTutor: { serves: "by_account", purposes: ["voice.agent", "chat.assist"], services: ["liveavatar"] },
    });
  });
  it.each([7, 21, 30])("reads only the permitted active value %s", (days) => {
    const result = complianceStatus(`DATABASE_URL=secret\0ORG_DELETE_AFTER_EXPORT_DAYS=${days}\0TOKEN=secret\0`);
    expect(result.orgDeleteAfterExportDays).toBe(days);
    expect(result.erasureSettingSource).toBe("api_process_environment");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
  it.each(["6", "31", "365", "secret-invalid-value", ""])("fails closed without echoing an invalid value", (value) => {
    expect(() => complianceStatus(`ORG_DELETE_AFTER_EXPORT_DAYS=${value}\0`)).toThrow("invalid erasure setting");
  });
  it("refuses ambiguous duplicate settings", () => {
    expect(() => complianceStatus("ORG_DELETE_AFTER_EXPORT_DAYS=7\0ORG_DELETE_AFTER_EXPORT_DAYS=30\0")).toThrow(
      "ambiguous erasure setting",
    );
  });
});
