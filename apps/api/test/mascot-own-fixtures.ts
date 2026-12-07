// The own-mascot tests' fixtures (ADR 0370): pictures, an SVG, a pixel bomb, WebM speech loops and their timing,
// the operator's set, requests and an organisation's plan and own set. Its own module to keep mascot-own.test.ts
// small; mascotFixtures() gives the test file its helpers on its app.
import { expect } from "vitest";
import sharp from "sharp";
import { type AuthResponse, type MascotResponse, type OrganisationMascotView } from "@academy/contracts";
import { bearer, type TestContext } from "./helpers.js";
import { forgetMascot } from "../src/mascot/mascot.js";
import type { Claims } from "../src/auth/plugin.js";

/** An organisation's owner session with its slug. */
export type Org = AuthResponse & { slug: string };

/** A picture of this format and size, made with sharp; `salt` makes it differ. */
export const picture = (format: "webp" | "png" | "jpeg", width: number, height: number, salt = 0) => {
  const p = sharp({
    create: {
      width,
      height,
      channels: format === "jpeg" ? 3 : 4,
      background: { r: (salt * 37) % 256, g: 90, b: 200, alpha: 1 },
    },
  });
  return (format === "webp" ? p.webp() : format === "png" ? p.png() : p.jpeg()).toBuffer();
};
/** An SVG with a script: refused. */
export const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
/** A PNG header that claims 30,000 × 30,000 pixels. */
export const bombPng = (() => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30000, 0);
  ihdr.writeUInt32BE(30000, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const chunk = Buffer.concat([Buffer.from([0, 0, 0, 13]), Buffer.from("IHDR"), ihdr, Buffer.alloc(4)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk,
    Buffer.from([0, 0, 0, 0]),
    Buffer.from("IEND"),
    Buffer.alloc(4),
  ]);
})();
/** A WebM element: its id, size and data. */
export const el = (id: string, data: Buffer, unknown = false) => {
  const size = Buffer.alloc(8);
  if (unknown) size.fill(0xff, 1);
  else size.writeBigUInt64BE(BigInt(data.length));
  size[0] = 0x01;
  return Buffer.concat([Buffer.from(id, "hex"), size, data]);
};
/** A 16-bit big-endian number. */
export const u16 = (v: number) => Buffer.from([v >> 8, v & 0xff]);
/** A WebM file with one video track of this codec and size. */
export const webmFile = (codec: string, width: number, height: number) =>
  Buffer.concat([
    el("1a45dfa3", el("4282", Buffer.from("webm"))),
    el(
      "18538067",
      Buffer.concat([
        el("1549a966", Buffer.alloc(4)),
        el(
          "1654ae6b",
          el(
            "ae",
            Buffer.concat([
              el("86", Buffer.from(codec)),
              el("e0", Buffer.concat([el("b0", u16(width)), el("ba", u16(height))])),
            ]),
          ),
        ),
        el("1f43b675", Buffer.alloc(16)),
      ]),
      true,
    ),
  ]);
/** A speech loop's timing with this many frames. */
export const timing = (count: number) => ({
  frames: Array.from({ length: count }, (_, i) => ({ duration_ms: 100 + i, mouth_state: (i % 3) + 1 })),
});

/** The operator's still, a tiny WebP. */
export const OPERATOR_WEBP = Buffer.from("524946461a000000574542505650384c0d0000002f00000010071011118888fe0700", "hex");
/** The organisation of a session. */
export const tenantOf = (o: AuthResponse) => o.user.tenantId!;
/** The claims of a session, as the API's auth plugin reads them. */
export const claimsOf = (a: AuthResponse): Claims => ({
  sub: a.user.id,
  tid: a.user.tenantId!,
  roles: [],
  name: "",
  email: "",
});

/** The test file's mascot helpers on its app: `ctx` gives the app once the file's beforeAll made it. */
export function mascotFixtures(ctx: () => TestContext) {
  const sql = () => ctx().services.sql;

  /** The operator's set: two stills, so a test can see they never mix with an organisation's. */
  async function operatorSet() {
    await sql()`delete from platform_mascot_files`;
    await sql()`delete from platform_mascot`;
    const manifest = {
      stillScale: 0.9,
      stills: {
        "emoji.smile": { alt: { en: "Opy smiles." }, files: { "256": "emoji.smile.256.webp" } },
        "pose.hello": { alt: { en: "Opy waves." }, files: { "256": "pose.hello.256.webp" } },
      },
      speech: [],
      persona: { about: { en: "The operator's placeholder figure." } },
    };
    await sql()`insert into platform_mascot (name, spoken_name, manifest, version) values ('Opy', 'Opee', ${sql().json(manifest)}, 'op1')`;
    for (const name of ["emoji.smile.256.webp", "pose.hello.256.webp"]) {
      await sql()`insert into platform_mascot_files (version, name, content_type, bytes, sha256, byte_size) values ('op1', ${name}, 'image/webp', ${OPERATOR_WEBP}, ${"0".repeat(64)}, ${OPERATOR_WEBP.length})`;
    }
    forgetMascot(sql());
  }

  const call = (
    who: { token: string },
    method: "GET" | "PUT" | "POST" | "DELETE" | "PATCH",
    url: string,
    payload?: object,
  ) => ctx().app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
  const raw = (who: { token: string }, url: string, bytes: Buffer) =>
    ctx().app.inject({
      method: "PUT",
      url,
      payload: bytes,
      headers: { ...bearer(who.token), "content-type": "application/octet-stream" },
    });
  const mascotOf = async (who: { token: string }) => {
    const res = await call(who, "GET", "/v1/mascot");
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as MascotResponse).mascot;
  };
  const orgView = async (who: { token: string }) => {
    const res = await call(who, "GET", "/v1/admin/organisation/mascot");
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as OrganisationMascotView;
  };

  /** The organisation's plan, published or not. */
  async function plan(org: AuthResponse, key: "free" | "pro" | "business" | "enterprise", published = true) {
    await sql()`insert into organisation_plans (tenant_id, plan) values (${tenantOf(org)}, ${key}) on conflict (tenant_id) do update set plan = excluded.plan`;
    await sql()`update pricing_plans set published = ${published} where key = ${key}`;
  }

  /** An organisation with its own set live: names and one picture, uploaded as its global administrator. */
  async function withOwnSet(org: Org, name = "Owny") {
    expect(
      (await call(org, "PUT", "/v1/admin/organisation/mascot", { name, spokenName: `${name}ee` })).statusCode,
    ).toBe(200);
    const up = await raw(
      org,
      "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed",
      await picture("png", 300, 200, 3),
    );
    expect(up.statusCode, up.body).toBe(200);
    return up.json() as OrganisationMascotView;
  }
  return { sql, operatorSet, call, raw, mascotOf, orgView, plan, withOwnSet };
}
