import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSource, READ_SOURCES_TIMEOUT_MS, readSourceFiles } from "@/test/source-files";
import { forgetSignedInMedia, isAiMadeMedia, isOwnMedia, isProxiedMedia, signedInMediaBlob } from "./signed-in-media";

/** Providers' previews for signed-in people only (ADR 0336, LR4b). */

const api = "https://api.academy.example.com";
const key = "A".repeat(43);
const address = `${api}/v1/media-proxy/${key}`;
const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const anna = jwt({ sub: "anna", tid: "org-1" });
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

afterEach(() => forgetSignedInMedia());

describe("which addresses get the token", () => {
  it("only our own media proxy addresses with a well-formed key", () => {
    expect(isProxiedMedia(address, api)).toBe(true);
    for (const other of [
      `https://evil.example/v1/media-proxy/${key}`,
      `${api}/v1/media/${key}`,
      `${api}/v1/media-proxy/short`,
      `${api}/v1/media-proxy/${key}/../../v1/me`,
      `${api}.evil.example/v1/media-proxy/${key}`,
      "https://files2.heygen.ai/a.png",
      "",
      null,
      undefined,
    ])
      expect(isProxiedMedia(other, api), String(other)).toBe(false);
  });
});

describe("lesson pictures (ADR 0409, 0562)", () => {
  const picture = (name: string) =>
    `${api}/v1/lesson-pictures/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/${name}`;
  it("are ours as PNG or JPEG with a well-formed name, nothing else", () => {
    expect(isOwnMedia(picture("AAAAAAAAAAAAAAAA.png"), api)).toBe(true);
    expect(isOwnMedia(picture("AAAAAAAAAAAAAAAA.jpg"), api)).toBe(true);
    for (const name of ["AAAAAAAAAAAAAAAA.svg", "AAAAAAAAAAAAAAAA.webp", "short.png", "../AAAAAAAAAAAAAAAA.png"])
      expect(isOwnMedia(picture(name), api), name).toBe(false);
  });
  it("remember when their file says a model made them", async () => {
    const made = picture("BBBBBBBBBBBBBBBB.jpg");
    const plain = picture("CCCCCCCCCCCCCCCC.jpg");
    const fetchImpl = vi.fn(
      async (u: string) => new Response(png, { status: 200, headers: u === made ? { "x-ai-generated": "1" } : {} }),
    );
    await signedInMediaBlob(made, anna, fetchImpl, api);
    await signedInMediaBlob(plain, anna, fetchImpl, api);
    expect([isAiMadeMedia(made), isAiMadeMedia(plain)]).toEqual([true, false]);
    forgetSignedInMedia();
    expect(isAiMadeMedia(made)).toBe(false);
  });
});

describe("loading a preview", () => {
  it("fetches with the bearer token, without cookies or referrer, and makes a blob: address", async () => {
    const fetchImpl = vi.fn(async () => new Response(png, { status: 200, headers: { "content-type": "image/png" } }));
    const blob = await signedInMediaBlob(address, anna, fetchImpl, api);
    expect(fetchImpl).toHaveBeenCalledWith(address, {
      headers: { authorization: `Bearer ${anna}` },
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    expect(blob.type).toBe("image/png");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(png);
    const url = URL.createObjectURL(blob);
    expect(url).toMatch(/^blob:/);
    URL.revokeObjectURL(url);
  });

  it("asks once per session, again for another sign-in, and never for another address", async () => {
    const fetchImpl = vi.fn(async () => new Response(png, { status: 200 }));
    await signedInMediaBlob(address, anna, fetchImpl, api);
    // A refreshed token of the same person and organisation: from the cache.
    await signedInMediaBlob(address, jwt({ sub: "anna", tid: "org-1", iat: 2 }), fetchImpl, api);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // Someone else signed in on this device: asked again, with their token.
    const ben = jwt({ sub: "ben", tid: "org-2" });
    await signedInMediaBlob(address, ben, fetchImpl, api);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenLastCalledWith(
      address,
      expect.objectContaining({ headers: { authorization: `Bearer ${ben}` } }),
    );
    await expect(signedInMediaBlob("https://files2.heygen.ai/a.png", anna, fetchImpl, api)).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("fails on a refusal, and asks again next time", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 404 }));
    await expect(signedInMediaBlob(address, anna, fetchImpl, api)).rejects.toThrow(/404/);
    await expect(signedInMediaBlob(address, anna, fetchImpl, api)).rejects.toThrow(/404/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("no preview address on an element directly", () => {
  const src = fileURLToPath(new URL("..", import.meta.url));
  // The fields that carry our media proxy addresses (AiAvatar, AiVoice, AiTemplate, AgentStyle, stock photos, the presenter).
  const FIELDS = /\b(imageUrl|thumbUrl|previewUrl|preview)\b|media-proxy/;

  it(
    "pictures, sounds, posters and backgrounds take them only through ProxiedImage / ProxiedAudio",
    async () => {
      const found: string[] = [];
      for (const { name, text } of await readSourceFiles(src, isSource)) {
        // Every <img>, <audio>, <video> and <source> element with its attributes.
        for (const m of text.matchAll(/<(img|audio|video|source)\b([^>]*)>/g)) {
          for (const attr of m[2]!.matchAll(/\b(src|poster|srcSet)=\{([^}]*)\}/g)) {
            if (FIELDS.test(attr[2]!)) found.push(`${name}: <${m[1]} ${attr[1]}={${attr[2]}}>`);
          }
        }
        // CSS backgrounds.
        for (const m of text.matchAll(/url\(\$\{([^}]*)\}\)/g))
          if (FIELDS.test(m[1]!)) found.push(`${name}: url(\${${m[1]}})`);
        // The proxy's path named anywhere but the loader.
        if (name !== "lib/signed-in-media.ts" && /\/v1\/media-proxy\//.test(text))
          found.push(`${name}: names /v1/media-proxy/`);
      }
      expect(found).toEqual([]);
    },
    READ_SOURCES_TIMEOUT_MS,
  );
});
