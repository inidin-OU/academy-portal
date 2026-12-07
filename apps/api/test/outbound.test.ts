import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { isPrivateAddress, outboundFetch } from "../src/integrations/http.js";
import { guardedArgs, INPUT_FORMATS } from "../src/media/ffmpeg.js";
import { failureCode } from "./helpers.js";

// Outbound requests and the media tool on uploads: what they may reach.

let server: Server;
let base = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/hop") return res.writeHead(302, { location: "/ok" }).end();
    if (req.url === "/inward") return res.writeHead(302, { location: "http://127.0.0.1:1/secret" }).end();
    if (req.url === "/echo") {
      let body = "";
      req.on("data", (c) => (body += c));
      return req.on("end", () =>
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ method: req.method, auth: req.headers.authorization ?? null, body })),
      );
    }
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe("outbound requests to addresses an organisation chose", () => {
  it("never reach a private address in production, written as an address or as a name", async () => {
    await expect(outboundFetch(`${base}/ok`, { allowPrivate: false })).rejects.toThrow(/private address/);
    await expect(outboundFetch(`http://localhost:${new URL(base).port}/ok`, { allowPrivate: false })).rejects.toThrow(
      /private address/,
    );
    await expect(outboundFetch("http://[::ffff:7f00:1]/ok", { allowPrivate: false })).rejects.toThrow(
      /private address/,
    );
    await expect(outboundFetch("file:///etc/passwd", { allowPrivate: true })).rejects.toThrow();
  });

  it("follow redirects only to addresses that pass the same check", async () => {
    expect(await (await outboundFetch(`${base}/hop`, { allowPrivate: true })).text()).toBe("ok");
    await expect(outboundFetch(`${base}/hop`, { allowPrivate: true, redirect: "error" })).rejects.toThrow(/redirected/);
    expect((await outboundFetch(`${base}/hop`, { allowPrivate: true, redirect: "manual" })).status).toBe(302);
    // A redirect leads on to the same check: an unreachable port here, a private address in production.
    expect(await failureCode(outboundFetch(`${base}/inward`, { allowPrivate: true }))).toBe("ECONNREFUSED");
  });

  it("answer like fetch, bodies and headers included", async () => {
    const res = await outboundFetch(`${base}/echo`, {
      method: "POST",
      headers: { authorization: "Bearer k", "content-type": "application/json" },
      body: JSON.stringify({ a: 1 }),
      allowPrivate: true,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ method: "POST", auth: "Bearer k", body: '{"a":1}' });
    const form = new FormData();
    form.set("file", new Blob(["hello"]), "a.txt");
    const multipart = (await (
      await outboundFetch(`${base}/echo`, { method: "POST", body: form, allowPrivate: true })
    ).json()) as { body: string };
    expect(multipart.body).toContain("hello");
  });

  it("classify every spelling of an address", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "::ffff:7f00:1",
      "::ffff:127.0.0.1",
      "fd00::1",
      "fe80::1",
      "0:0:0:0:0:ffff:a01:203",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("ffmpeg on uploads", () => {
  it("opens every input with local files only and media containers only", () => {
    const args = guardedArgs("ffmpeg", ["-y", "-i", "a.mp4", "-i", "b.webm", "out.mp4"]);
    expect(args.filter((a) => a === "-protocol_whitelist")).toHaveLength(2);
    expect(args.slice(1, 6)).toEqual([
      "-protocol_whitelist",
      "file,pipe",
      "-format_whitelist",
      INPUT_FORMATS.join(","),
      "-i",
    ]);
    expect(guardedArgs("ffprobe", ["a.mp4"]).slice(0, 2)).toEqual(["-protocol_whitelist", "file,pipe"]);
    for (const playlist of ["hls", "concat", "dash", "image2", "lavfi"]) expect(INPUT_FORMATS).not.toContain(playlist);
  });
});
