import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import {
  isRecording,
  scanPackage,
  scanStoredUpload,
  scanUpload,
  scanUploadsWith,
  scannerState,
} from "../src/security/upload-scan.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { EICAR, fakeClamd, wav } from "./file-fixtures.js";

/** Every upload scanned for malware (ADR 0407): refused when infected or without a verdict, deleted from the store. */

let ctx: TestContext;
const clamd = fakeClamd();
let socket = "";

beforeAll(async () => {
  const base = loadConfig();
  ctx = await createTestApp({ knowledge: { ...base.knowledge, clamdSocket: (socket = await clamd.start()) } });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  clamd.stop();
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const avatar = (token: string, body: Buffer) =>
  ctx.app.inject({
    method: "PUT",
    url: "/v1/me/avatar",
    headers: { ...bearer(token), "content-type": "image/png" },
    payload: body,
  });

describe("uploads and the malware scanner", () => {
  it("refuses every upload in production without a scanner, and says so", async () => {
    const { store } = ctx.services;
    try {
      scanUploadsWith(null, undefined, { required: true });
      expect(await scannerState()).toBe("off");
      await expect(scanUpload(PNG, "test")).rejects.toMatchObject({ statusCode: 503, code: "scanner_missing" });
      await expect(scanPackage(PNG, [], "test")).rejects.toMatchObject({ code: "scanner_missing" });
      const key = `scan-test/missing-${Date.now()}`;
      await store.put(key, PNG);
      await expect(scanStoredUpload(store, key, PNG.length, "test")).rejects.toMatchObject({ code: "scanner_missing" });
      expect(await store.get(key)).toBeNull();
      // Development and tests: no scanner, nothing needed.
      scanUploadsWith(null, undefined, { required: false });
      expect(await scannerState()).toBe("not_needed");
      await expect(scanUpload(PNG, "test")).resolves.toBeUndefined();
    } finally {
      const { ClamdScanner } = await import("../src/security/clamav.js");
      scanUploadsWith(new ClamdScanner({ address: socket }));
    }
  }, 120_000);

  it("takes a clean file, refuses an infected one, and refuses while the scanner doesn't answer", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const before = clamd.state.scanned;
    expect((await avatar(learner.token, PNG)).statusCode).toBe(200);
    expect(clamd.state.scanned).toBe(before + 1);
    const infected = await avatar(learner.token, Buffer.concat([PNG, Buffer.from(EICAR)]));
    expect(infected.statusCode).toBe(422);
    expect(infected.json().error).toBe("malware_found");
    clamd.state.down = true;
    try {
      const waiting = await avatar(learner.token, PNG);
      expect(waiting.statusCode).toBe(503);
      expect(waiting.json().error).toBe("scan_unavailable");
    } finally {
      clamd.state.down = false;
    }
  });

  it("deletes a stored upload it refuses, and keeps a clean one", async () => {
    const { store } = ctx.services;
    await store.put("scan-test/clean.txt", Buffer.from("just notes"));
    await scanStoredUpload(store, "scan-test/clean.txt", 10, "test");
    expect(await store.size("scan-test/clean.txt")).toBe(10);
    await store.put("scan-test/bad.txt", Buffer.from(EICAR));
    await expect(scanStoredUpload(store, "scan-test/bad.txt", EICAR.length, "test")).rejects.toMatchObject({
      code: "malware_found",
    });
    expect(await store.size("scan-test/bad.txt")).toBeNull();
  });

  // The scanner reads 1 MiB here instead of clamd's 100 MB: the same rules, without 100 MB through the fake clamd.
  const LIMIT = 1024 * 1024;
  const limited = async (required: boolean) => {
    const { ClamdScanner } = await import("../src/security/clamav.js");
    scanUploadsWith(new ClamdScanner({ address: socket }), undefined, { required, maxBytes: LIMIT });
  };
  const unlimited = async () => {
    const { ClamdScanner } = await import("../src/security/clamav.js");
    scanUploadsWith(new ClamdScanner({ address: socket }));
  };

  it("takes only recordings past what the scanner reads, and scans a package's files", async () => {
    await limited(false);
    try {
      const big = Buffer.alloc(LIMIT + 1024);
      await expect(scanUpload(big, "test")).rejects.toMatchObject({ code: "too_large_to_scan" });
      const film = Buffer.concat([wav(1).subarray(0, 64), big]);
      await expect(scanUpload(film, "test")).resolves.toBeUndefined();
    } finally {
      await unlimited();
    }
    expect(isRecording(wav(1))).toBe(true);
    expect(isRecording(PNG)).toBe(false);
    await expect(
      scanPackage(Buffer.from("zip"), [{ name: "index.html", data: Buffer.from("<p>hi</p>") }], "test"),
    ).resolves.toBeUndefined();
    await expect(scanPackage(Buffer.from(EICAR), [], "test")).rejects.toMatchObject({ code: "malware_found" });
  });

  it("scans the first part of a large file, and takes it as a film only when it is one", async () => {
    const mp4Head = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom"), Buffer.alloc(20)]);
    const filler = Buffer.alloc(LIMIT + 1024);
    await limited(false);
    try {
      // Malware behind a film's first bytes is found in the part the scanner reads.
      await expect(scanUpload(Buffer.concat([mp4Head, Buffer.from(EICAR), filler]), "test")).rejects.toMatchObject({
        code: "malware_found",
      });
      // Where the scanner is required (production), the file must hold a sound or picture stream: a header alone is not a film.
      await limited(true);
      await expect(scanUpload(Buffer.concat([mp4Head, filler]), "test")).rejects.toMatchObject({
        code: "too_large_to_scan",
      });
    } finally {
      await unlimited();
    }
  });
});
