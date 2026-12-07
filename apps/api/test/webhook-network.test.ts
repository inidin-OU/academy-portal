import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ default: { request: mocks.request } }));
vi.mock("node:http", () => ({ default: { request: mocks.request } }));
import { isPrivateAddress } from "../src/integrations/http.js";
import { postWebhook, checkWebhookUrl } from "../src/webhooks/delivery.js";
import { loadConfig } from "../src/config.js";

afterEach(() => {
  vi.restoreAllMocks();
  mocks.lookup.mockReset();
  mocks.request.mockReset();
});
describe("webhook network isolation", () => {
  it("rejects mapped, expanded, transitional and link-local IPv6 destinations", async () => {
    const production = { ...loadConfig(), env: "production" as const };
    for (const ip of [
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "0:0:0:0:0:ffff:7f00:1",
      "::ffff:a00:1",
      "fe90::1",
      "0:0:0:0:0:0:0:1",
      "2002:7f00:1::",
      "2001:db8::1",
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
      await expect(checkWebhookUrl("https://[" + ip + "]/hook", production)).rejects.toMatchObject({
        code: "webhook_url_private",
      });
      expect(await postWebhook("https://[" + ip + "]/hook", "{}", {}, { allowPrivate: false })).toMatchObject({
        status: 0,
        error: "private address refused",
      });
    }
    expect(isPrivateAddress("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("checks DNS again at connection time and refuses mixed public/private answers", async () => {
    mocks.lookup.mockImplementation((_host: unknown, _opts: unknown, callback: Function) =>
      callback(null, [{ address: "8.8.8.8", family: 4 }]),
    );
    const production = { ...loadConfig(), env: "production" as const };
    await expect(checkWebhookUrl("https://receiver.example/hook", production)).resolves.toContain("receiver.example");
    mocks.lookup.mockImplementation((_host: unknown, _opts: unknown, callback: Function) =>
      callback(null, [
        { address: "8.8.8.8", family: 4 },
        { address: "::ffff:7f00:1", family: 6 },
      ]),
    );
    mocks.request.mockImplementation((url: URL, options: { lookup: Function }) => {
      const req = Object.assign(new EventEmitter(), {
        end() {
          options.lookup(url.hostname, { all: true }, (err: Error | null) => {
            if (err) req.emit("error", err);
          });
        },
      });
      return req;
    });
    expect(await postWebhook("https://receiver.example/hook", "{}", {}, { allowPrivate: false })).toEqual({
      status: 0,
      error: "private address refused",
    });
    expect(mocks.request.mock.calls[0]![1].agent).toBe(false);
  });
  it("uses an absolute deadline even while DNS or response traffic is active", async () => {
    const controller = new AbortController(),
      timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    mocks.request.mockImplementation((_url: URL, options: { signal: AbortSignal }) => {
      const req = Object.assign(new EventEmitter(), {
        end() {
          controller.abort();
        },
      });
      options.signal.addEventListener(
        "abort",
        () => req.emit("error", Object.assign(new Error("aborted"), { code: "ABORT_ERR" })),
        { once: true },
      );
      return req;
    });
    expect(await postWebhook("https://receiver.example/hook", "{}", {}, { allowPrivate: false })).toEqual({
      status: 0,
      error: "ABORT_ERR",
    });
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(mocks.request.mock.calls[0]![1].signal).toBe(controller.signal);
  });
});
