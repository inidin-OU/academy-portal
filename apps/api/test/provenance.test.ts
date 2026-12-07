import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { deflateSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { startSigner } from "../src/media/c2pa-signer.js";
import {
  C2PA_SPEC_VERSION,
  contentCredentialsError,
  contentCredentialsProduct,
  generatorName,
  inspectCredentials,
  markAiMedia,
  markAiStream,
  mediaType,
  resetContentCredentials,
  TRAINED_ALGORITHMIC_MEDIA,
  withXmp,
  xmpPacket,
} from "../src/media/provenance.js";
import {
  PROFILE_C2PA_CHAIN,
  PROFILE_C2PA_KEY,
  TEST_C2PA_CHAIN as CHAIN,
  TEST_C2PA_KEY as KEY,
  TEST_C2PA_SIGNER,
} from "./fixtures/c2pa-test-ca.js";

/**
 * Machine-readable marks on AI media (Art. 50 (2) AI Act, ADR 0290): the IPTC label in the XMP of
 * JPEG and PNG, and Content Credentials (C2PA) signed with the platform's certificate; a provider's
 * own Content Credentials are read and passed on unchanged (ADR 0295).
 */

/** A small PNG made here: 4×4 pixels, one colour. */
function png(): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(t));
    return Buffer.concat([l, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, ...Array(4).fill([30, 58, 138]).flat()])));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
/** A tenth of a second of silence as WAV. */
function wav(): Buffer {
  const pcm = Buffer.alloc(3200);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const jpeg = () => readFileSync(new URL("./fixtures/sample.jpg", import.meta.url));
const count = (data: Buffer | string, needle: string) =>
  (typeof data === "string" ? data : data.toString("latin1")).split(needle).length - 1;

const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };

describe("the IPTC label in the XMP", () => {
  it("goes into JPEG and PNG once, and the files stay what they were", () => {
    for (const [file, type] of [
      [jpeg(), "image/jpeg"],
      [png(), "image/png"],
    ] as const) {
      const once = withXmp(file, { generator: "FLUX.2 [pro]", kind: "cover" })!;
      expect(mediaType(once), type).toBe(type);
      expect(once.toString("utf8")).toContain(`Iptc4xmpExt:DigitalSourceType="${TRAINED_ALGORITHMIC_MEDIA}"`);
      expect(once.toString("utf8")).toContain("Academy (FLUX.2 [pro])");
      expect(once.toString("utf8")).toContain(">Course cover<");
      // Labelled again: still one XMP packet with one label, now the new one.
      const twice = withXmp(once, { generator: "OpenAI GPT Image", kind: "slide" })!;
      expect(count(twice, "W5M0MpCehiHzreSzNTczkc9d"), type).toBe(1);
      expect(count(twice, "DigitalSourceType="), type).toBe(1);
      expect(count(twice, "<rdf:Description"), type).toBe(1);
      expect(twice.toString("utf8")).toContain("Academy (OpenAI GPT Image)");
      expect(twice.toString("utf8")).not.toContain("FLUX");
      // The image data itself is untouched: the file grew by the packet only.
      expect(once.length - file.length).toBeLessThan(1200);
    }
    // A JPEG keeps its JFIF header first.
    const labelled = withXmp(jpeg(), { generator: "x", kind: "cover" })!;
    expect(labelled.subarray(0, 4)).toEqual(jpeg().subarray(0, 4));
  });

  it("names the operator's product as the tool, as a generator's name goes into a file (ADR 0500)", () => {
    try {
      contentCredentialsProduct("Test Academy");
      expect(withXmp(jpeg(), { generator: "FLUX.2 [pro]", kind: "cover" })!.toString("utf8")).toContain(
        'xmp:CreatorTool="Test Academy (FLUX.2 [pro])"',
      );
      expect(contentCredentialsProduct('Bad <b>"name"</b>')).toBe("Bad b name /b");
    } finally {
      contentCredentialsProduct(null);
    }
    expect(contentCredentialsProduct()).toBe("Academy");
  });

  it("keeps what a file's own XMP says and adds the label to it", () => {
    const theirs =
      `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
      `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"` +
      ` xmp:CreatorTool="Provider Studio 3" xmpRights:WebStatement="https://provider.example/licence" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture"/>` +
      `</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
    const merged = xmpPacket({ generator: "FLUX.2 [pro]", kind: "cover" }, theirs);
    // Theirs stays: the licence and the tool that made it.
    expect(merged).toContain('xmpRights:WebStatement="https://provider.example/licence"');
    expect(merged).toContain('xmp:CreatorTool="Provider Studio 3"');
    expect(merged).not.toContain("Academy (");
    // One digital source type: the AI's.
    expect(merged).not.toContain("digitalCapture");
    expect(count(merged, "DigitalSourceType=")).toBe(1);
    expect(merged).toContain(TRAINED_ALGORITHMIC_MEDIA);
    // Merged twice: still theirs and one label.
    const again = xmpPacket({ generator: "FLUX.2 [pro]", kind: "cover" }, merged);
    expect(count(again, "<rdf:Description")).toBe(2);
    expect(count(again, "DigitalSourceType=")).toBe(1);
  });

  it("takes only letters, digits and a few signs as a generator's name", () => {
    expect(generatorName('OpenAI gpt-4o-mini-tts (coral) <script>"&\u0000\n')).toBe(
      "OpenAI gpt-4o-mini-tts (coral) script",
    );
    expect(generatorName("Mistral AI voxtral/mini_v2: Zoë+1 #3")).toBe("Mistral AI voxtral/mini_v2: Zoë+1 #3");
    expect(generatorName("x".repeat(300))).toHaveLength(100);
  });

  it("with a signer that can't be reached: the label here, and nothing fails", async () => {
    const socket =
      process.platform === "win32"
        ? String.raw`\\.\pipe\academy-c2pa-missing-${process.pid}`
        : join(tmpdir(), `c2pa-missing-${process.pid}.sock`);
    const marked = await markAiMedia({ contentCredentials: { ...off, socket } }, png(), {
      generator: "FLUX.2 [pro]",
      kind: "cover",
    });
    expect(marked.marks).toEqual({ xmp: true, c2pa: false });
    expect(marked.credentials).toBe("none");
    expect(marked.data.toString("utf8")).toContain(TRAINED_ALGORITHMIC_MEDIA);
  });

  it("marks a provider's download on its way into the library", async () => {
    const out = await markAiStream(
      { contentCredentials: off },
      Readable.from([png().subarray(0, 20), png().subarray(20)]),
      { generator: "HeyGen", kind: "avatarVideo" },
    );
    const data = Buffer.concat(await out.toArray());
    expect(mediaType(data)).toBe("image/png");
    expect(data.toString("utf8")).toContain(TRAINED_ALGORITHMIC_MEDIA);
  });

  it("without a certificate: the label, no Content Credentials", async () => {
    resetContentCredentials();
    const marked = await markAiMedia({ contentCredentials: off }, png(), { generator: "FLUX.2 [pro]", kind: "cover" });
    expect(marked.marks).toEqual({ xmp: true, c2pa: false });
    expect(marked.credentials).toBe("none");
  });

  it("without the library, a file that may be signed is left alone and never called signed", async () => {
    const path = process.env.C2PA_LIBRARY_PATH;
    delete process.env.C2PA_LIBRARY_PATH;
    resetContentCredentials();
    try {
      const file = Buffer.concat([png(), Buffer.from("c2pa jumb")]);
      expect(await inspectCredentials({ contentCredentials: off }, file)).toBeNull();
      const marked = await markAiMedia({ contentCredentials: off }, file, {
        generator: "OpenAI GPT Image",
        kind: "slide",
      });
      expect(marked.data.equals(file)).toBe(true);
      expect(marked.marks).toEqual({ xmp: false, c2pa: false });
      expect(marked.credentials).toBe("unchecked");
    } finally {
      if (path) process.env.C2PA_LIBRARY_PATH = path;
      resetContentCredentials();
    }
  });

  it("signs nothing with a key file whose certificate is another key's, and says why", async () => {
    const path = process.env.C2PA_LIBRARY_PATH;
    // The check comes before the library is loaded: any path will do here.
    process.env.C2PA_LIBRARY_PATH = path ?? "/nonexistent/c2pa.node";
    const dir = mkdtempSync(join(tmpdir(), "c2pa-mismatch-"));
    writeFileSync(join(dir, "chain.pem"), CHAIN);
    writeFileSync(join(dir, "key.pem"), PROFILE_C2PA_KEY);
    resetContentCredentials();
    try {
      const marked = await markAiMedia(
        { contentCredentials: { ...off, cert: join(dir, "chain.pem"), key: join(dir, "key.pem") } },
        png(),
        { generator: "FLUX.2 [pro]", kind: "cover" },
      );
      expect(marked.marks.c2pa).toBe(false);
      expect(contentCredentialsError()).toMatch(/isn't for the key/);
    } finally {
      if (path) process.env.C2PA_LIBRARY_PATH = path;
      else delete process.env.C2PA_LIBRARY_PATH;
      resetContentCredentials();
    }
  });
});

// The checked native library (deploy/c2pa-binary.mjs); CI fetches it, elsewhere the test runs where it is.
const library = process.env.C2PA_LIBRARY_PATH;
/** Whether the native library loads here (not on AlmaLinux 9, whose C++ runtime is too old). */
const loads = (() => {
  try {
    if (!library || !existsSync(library)) return false;
    createRequire(import.meta.url)(library);
    return true;
  } catch {
    return false;
  }
})();
describe.skipIf(!loads)("Content Credentials (C2PA)", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2pa-"));
  writeFileSync(join(dir, "chain.pem"), CHAIN);
  writeFileSync(join(dir, "key.pem"), KEY);
  // The test CA alone, as a trust list that knows it: what a provider's CA is on the real one.
  writeFileSync(join(dir, "anchors.pem"), CHAIN.slice(CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)));
  const config = { contentCredentials: { ...off, cert: join(dir, "chain.pem"), key: join(dir, "key.pem") } };
  /** The same server with the test CA on its trust list. */
  const knowing = { contentCredentials: { ...config.contentCredentials, trustAnchors: join(dir, "anchors.pem") } };
  afterAll(() => resetContentCredentials());

  interface Action {
    action: string;
    digitalSourceType?: string;
    softwareAgent?: { name: string };
  }
  const read = async (data: Buffer, type: string) => {
    const { Reader } = await import("@contentauth/c2pa-node");
    const store = (await Reader.fromAsset({ buffer: data, mimeType: type }))!.json() as {
      active_manifest: string;
      validation_state: string;
      validation_status?: { code: string }[];
      manifests: Record<
        string,
        {
          title?: string;
          thumbnail?: unknown;
          claim_generator_info?: Record<string, string>[];
          ingredients?: unknown[];
          assertions?: {
            label: string;
            created?: boolean;
            data: { actions?: Action[]; allActionsIncluded?: boolean };
          }[];
        }
      >;
    };
    return { store, active: store.manifests[store.active_manifest]! };
  };
  /** A file as a provider signs it, with the test certificate: made by a trained model, or (`source`) by something else. */
  const fromProvider = async (source = TRAINED_ALGORITHMIC_MEDIA) => {
    const lib = await import("@contentauth/c2pa-node");
    const builder = lib.Builder.withJson({
      claim_generator_info: [{ name: "Provider Studio", version: "3" }],
      title: "picture",
      format: "image/png",
      assertions: [
        { label: "c2pa.actions.v2", data: { actions: [{ action: "c2pa.created", digitalSourceType: source }] } },
      ],
    } as never);
    const out: { buffer: Buffer | null } = { buffer: null };
    builder.sign(
      lib.LocalSigner.newSigner(Buffer.from(CHAIN), Buffer.from(KEY), "es256"),
      { buffer: png(), mimeType: "image/png" },
      out,
    );
    return out.buffer!;
  };

  it("signs pictures and sound as made by a trained model, with what the conformance programme asks for", async () => {
    resetContentCredentials();
    for (const [file, type] of [
      [jpeg(), "image/jpeg"],
      [png(), "image/png"],
      [wav(), "audio/wav"],
    ] as const) {
      const marked = await markAiMedia(config, file, { generator: 'FLUX.2 [pro] <b>"x"', kind: "cover" });
      expect(marked.credentials, type).toBe("ours");
      expect(marked.marks, type).toEqual({ xmp: type !== "audio/wav", c2pa: true });
      const { store, active } = await read(marked.data, type);
      expect(store.validation_state, type).toBe("Valid");
      // Only that the test CA is nobody's trust anchor.
      expect(
        (store.validation_status ?? []).map((s) => s.code),
        type,
      ).toEqual(["signingCredential.untrusted"]);
      // The specification's version and the running version of the generator.
      expect(active.claim_generator_info![0], type).toMatchObject({
        name: "Academy",
        specVersion: C2PA_SPEC_VERSION,
        version: expect.stringMatching(/^1\.0\.0\+([0-9a-f]{12}|dev)$/),
      });
      // The signer itself says what happened: a created assertion, not a gathered one.
      expect(active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.created, type).toBe(true);
      const actions = active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data;
      expect(actions.allActionsIncluded, type).toBe(true);
      expect(actions.actions, type).toHaveLength(1);
      expect(actions.actions![0], type).toMatchObject({
        action: "c2pa.created",
        digitalSourceType: TRAINED_ALGORITHMIC_MEDIA,
        softwareAgent: { name: "FLUX.2 [pro] b x" },
      });
      // A fixed title, no picture of the picture, nothing taken in.
      expect(active.title, type).toBe("Course cover");
      expect(active.thumbnail, type).toBeUndefined();
      expect(active.ingredients ?? [], type).toEqual([]);
      if (type !== "audio/wav") expect(marked.data.toString("utf8")).toContain(TRAINED_ALGORITHMIC_MEDIA);
    }
  });

  it("signs with, and trusts, a certificate as the C2PA certificate policy profiles it", async () => {
    // Claim signing with document signing: what a certificate from a CA on the trust list carries.
    resetContentCredentials();
    writeFileSync(join(dir, "profile-chain.pem"), PROFILE_C2PA_CHAIN);
    writeFileSync(join(dir, "profile-key.pem"), PROFILE_C2PA_KEY);
    writeFileSync(
      join(dir, "profile-anchors.pem"),
      PROFILE_C2PA_CHAIN.slice(PROFILE_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
    );
    const profiled = {
      contentCredentials: {
        ...off,
        cert: join(dir, "profile-chain.pem"),
        key: join(dir, "profile-key.pem"),
        trustAnchors: join(dir, "profile-anchors.pem"),
      },
    };
    const marked = await markAiMedia(profiled, png(), { generator: "FLUX.2 [pro]", kind: "cover" });
    expect(marked.credentials).toBe("ours");
    expect(await inspectCredentials(profiled, marked.data)).toMatchObject({ state: "trusted", ai: true });
    resetContentCredentials();
  });

  it("doesn't take the words c2pa and jumb in a file for Content Credentials", async () => {
    resetContentCredentials();
    const file = Buffer.concat([jpeg(), Buffer.from("c2pa jumb")]);
    expect(await inspectCredentials(config, file)).toEqual({ state: "none", ai: false, signer: null });
    const marked = await markAiMedia(config, file, { generator: "OpenAI GPT Image", kind: "slide" });
    expect(marked.credentials).toBe("ours");
    expect((await read(marked.data, "image/jpeg")).store.validation_state).toBe("Valid");
  });

  it("passes a provider's file on unchanged when its signer is on the trust list and it says AI", async () => {
    resetContentCredentials();
    const provider = await fromProvider();
    expect(await inspectCredentials(knowing, provider)).toEqual({
      state: "trusted",
      ai: true,
      signer: TEST_C2PA_SIGNER,
      timeStamped: false,
    });
    const marked = await markAiMedia(knowing, provider, { generator: "OpenAI GPT Image", kind: "slide" });
    expect(marked.data.equals(provider)).toBe(true);
    expect(marked.credentials).toBe("provider");
    expect(marked.marks).toEqual({ xmp: false, c2pa: true });
  });

  it("passes it on unchanged and says so when the signer isn't on the C2PA trust list", async () => {
    resetContentCredentials();
    const provider = await fromProvider();
    // The trust list that ships with the portal: it loads, and doesn't know the test CA.
    expect(await inspectCredentials(config, provider)).toMatchObject({ state: "unrecognised", ai: true });
    const marked = await markAiMedia(config, provider, { generator: "OpenAI GPT Image", kind: "slide" });
    expect(marked.data.equals(provider)).toBe(true);
    expect(marked.credentials).toBe("provider-unrecognised");
    expect(marked.marks).toEqual({ xmp: false, c2pa: false });
  });

  it("doesn't count trusted Content Credentials that don't say AI as the AI mark", async () => {
    resetContentCredentials();
    const provider = await fromProvider("http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture");
    expect(await inspectCredentials(knowing, provider)).toMatchObject({ state: "trusted", ai: false });
    const marked = await markAiMedia(knowing, provider, { generator: "HeyGen", kind: "avatarVideo" });
    expect(marked.data.equals(provider)).toBe(true);
    expect(marked.credentials).toBe("provider-unrecognised");
    expect(marked.marks.c2pa).toBe(false);
  });

  it("sees a file changed after it was signed", async () => {
    resetContentCredentials();
    const changed = Buffer.from(await fromProvider());
    changed[changed.indexOf("IDAT") + 6]! ^= 0xff;
    expect(await inspectCredentials(knowing, changed)).toMatchObject({ state: "invalid" });
    const marked = await markAiMedia(knowing, changed, { generator: "OpenAI GPT Image", kind: "slide" });
    expect(marked.data.equals(changed)).toBe(true);
    expect(marked.credentials).toBe("provider-invalid");
    expect(marked.marks).toEqual({ xmp: false, c2pa: false });
  });

  it("signs through the signer in its container, which alone holds the key and writes the manifest itself", async () => {
    resetContentCredentials();
    const socket =
      process.platform === "win32" ? String.raw`\\.\pipe\academy-c2pa-${process.pid}` : join(dir, "sign.sock");
    const server = await startSigner({ socket, config });
    try {
      // The API's side knows no certificate, only the socket.
      const marked = await markAiMedia({ contentCredentials: { ...off, socket } }, jpeg(), {
        generator: "OpenAI GPT Image",
        kind: "slide",
      });
      expect(marked.marks).toEqual({ xmp: true, c2pa: true });
      expect(marked.credentials).toBe("ours");
      const { store, active } = await read(marked.data, "image/jpeg");
      expect(store.validation_state).toBe("Valid");
      expect(active.title).toBe("Slide picture");
      // A title of the caller's own, or a kind the signer doesn't know, is refused: no free text gets signed.
      const ask = (media: object) =>
        new Promise<number>((resolve, reject) => {
          const req = request(
            {
              socketPath: socket,
              method: "POST",
              path: "/mark",
              headers: { "x-ai-media": Buffer.from(JSON.stringify(media)).toString("base64url") },
            },
            (res) => {
              res.resume();
              resolve(res.statusCode!);
            },
          );
          req.on("error", reject);
          req.end(png());
        });
      expect(await ask({ generator: "OpenAI GPT Image", title: "A prompt someone typed" })).toBe(400);
      expect(await ask({ generator: "OpenAI GPT Image", kind: "prompt" })).toBe(400);
      expect(await ask({ generator: "<>", kind: "slide" })).toBe(400);
      expect(await ask({ generator: "OpenAI GPT Image", kind: "slide" })).toBe(200);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
