import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { AuthResponse, MascotResponse, OrganisationMascotView } from "@academy/contracts";
import { addUser, bearer, createTestApp, OPERATOR_PASSWORD, signup, type TestContext } from "./helpers.js";
import type { Mail, Mailer } from "../src/mail/mailer.js";
import { forgetMascot, mascotPersona, organisationMascot, setFile, stillFiles } from "../src/mascot/mascot.js";
import { deliverStatement, sweepNotices } from "../src/notices/notices.js";
import type { Claims } from "../src/auth/plugin.js";

// Every upload here re-encodes pictures with sharp: run this file alone on Windows, and give it time.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

/**
 * The platform blocks an organisation's own mascot and never removes or changes it (ADR 0375): a
 * blocked set shows the operator's figure, a blocked slot or speech loop is missing from the set
 * (neutral, never the operator's), blocked files are found for nobody of the organisation, the
 * organisation's administrators see the block, its statement of reasons reaches the global
 * administrators in their language, and a lift restores the view and is told. Blocks are written
 * here as the console writes them. Names are placeholders.
 */

let ctx: TestContext;
const sql = () => ctx.services.sql;
type Org = AuthResponse & { slug: string };

class KeepingMailer implements Mailer {
  readonly sent: Mail[] = [];
  fail = false;
  /** Refuses the mail with this number (1: the first one sent from now on), once. */
  failNth = 0;
  async send(mail: Mail) {
    if (this.fail) throw new Error("mail server refused");
    if (this.failNth && --this.failNth === 0) throw new Error("mail server refused this one");
    this.sent.push(mail);
  }
}

const picture = (width: number, height: number, salt = 0) =>
  sharp({ create: { width, height, channels: 4, background: { r: (salt * 37) % 256, g: 90, b: 200, alpha: 1 } } })
    .png()
    .toBuffer();
const el = (id: string, data: Buffer, unknown = false) => {
  const size = Buffer.alloc(8);
  if (unknown) size.fill(0xff, 1);
  else size.writeBigUInt64BE(BigInt(data.length));
  size[0] = 0x01;
  return Buffer.concat([Buffer.from(id, "hex"), size, data]);
};
const u16 = (v: number) => Buffer.from([v >> 8, v & 0xff]);
const webm = (w: number) =>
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
              el("86", Buffer.from("V_VP9")),
              el("e0", Buffer.concat([el("b0", u16(w)), el("ba", u16(w))])),
            ]),
          ),
        ),
        el("1f43b675", Buffer.alloc(16)),
      ]),
      true,
    ),
  ]);
const timing = {
  frames: [
    { duration_ms: 100, mouth_state: 1 },
    { duration_ms: 101, mouth_state: 2 },
  ],
};
const OPERATOR_WEBP = Buffer.from("524946461a000000574542505650384c0d0000002f00000010071011118888fe0700", "hex");

const call = (who: { token: string }, method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const raw = (who: { token: string }, url: string, bytes: Buffer) =>
  ctx.app.inject({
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
const tenantOf = (o: AuthResponse) => o.user.tenantId!;
const claimsOf = (a: AuthResponse): Claims => ({
  sub: a.user.id,
  tid: a.user.tenantId!,
  roles: [],
  name: "",
  email: "",
});
const fileStatus = async (who: { token: string }, url: string) =>
  (await ctx.app.inject({ method: "GET", url, headers: bearer(who.token) })).statusCode;

/** An organisation on a plan with the feature, showing its own set: two pictures and a speech loop. */
async function ownSet(): Promise<{ org: Org; member: AuthResponse; view: OrganisationMascotView }> {
  const org = await signup(ctx.app);
  await sql()`insert into organisation_plans (tenant_id, plan) values (${tenantOf(org)}, 'business') on conflict (tenant_id) do update set plan = excluded.plan`;
  expect(
    (await call(org, "PUT", "/v1/admin/organisation/mascot", { name: "Blocky", spokenName: "Blockee" })).statusCode,
  ).toBe(200);
  for (const [slot, salt] of [
    ["emoji.smile", 1],
    ["pose.hello", 2],
  ] as const) {
    const up = await raw(
      org,
      `/v1/admin/organisation/mascot/slots/${slot}?rights=confirmed`,
      await picture(300, 300, salt),
    );
    expect(up.statusCode, up.body).toBe(200);
  }
  const sprite = (await picture(128, 64)).toString("base64");
  const speech = await call(org, "PUT", "/v1/admin/organisation/mascot/speech/nod", {
    timing,
    webm: webm(64).toString("base64"),
    sprite,
    rights: true,
  });
  expect(speech.statusCode, speech.body).toBe(200);
  expect((await call(org, "PUT", "/v1/admin/organisation/mascot/choice", { mascot: "own" })).statusCode).toBe(200);
  const member = await addUser(ctx.app, org, "student");
  return { org, member, view: await orgView(org) };
}

/** A block as the console writes it: the row, its statement of reasons (item kind organisation_mascot), the link between them. */
async function block(
  org: AuthResponse,
  part: "set" | "slot" | "speech",
  key = "",
  facts = "The pictures show a protected logo of someone else.",
) {
  const tenantId = tenantOf(org);
  const [m] = await sql()<
    { name: string; version: string | null }[]
  >`select name, version from tenant_mascot where tenant_id = ${tenantId}`;
  const [b] = await sql()<{ id: string }[]>`
    insert into tenant_mascot_blocks (tenant_id, part, key, facts, ground, rule, name, version, blocked_by)
    values (${tenantId}, ${part}, ${key}, ${facts}, 'law', 'Trademarks Act § 14', ${m!.name}, ${m!.version}, 'moderator@platform.test') returning id`;
  const label =
    part === "set"
      ? `Mascot “${m!.name}”`
      : part === "slot"
        ? `Mascot “${m!.name}”, picture “${key}”`
        : `Mascot “${m!.name}”, speech loop “${key}”`;
  const [s] = await sql()<{ id: string }[]>`
    insert into statements_of_reasons (tenant_id, decided_by, operator, action, item_kind, item_id, item_label, facts, ground, rule)
    values (${tenantId}, 'platform', 'moderator@platform.test', 'visibility_restricted', 'organisation_mascot', ${b!.id}, ${label}, ${facts}, 'law', 'Trademarks Act § 14')
    returning id`;
  await sql()`update tenant_mascot_blocks set statement_id = ${s!.id} where id = ${b!.id}`;
  forgetMascot(sql());
  return { blockId: b!.id, statementId: s!.id };
}
async function lift(blockId: string, note = "The organisation showed it holds the rights.") {
  await sql()`update tenant_mascot_blocks set lifted_at = now(), lifted_by = 'moderator@platform.test', lift_note = ${note} where id = ${blockId}`;
  forgetMascot(sql());
}

beforeAll(async () => {
  ctx = await createTestApp();
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  const manifest = {
    stillScale: 0.9,
    stills: { "emoji.smile": { alt: { en: "Opy smiles." }, files: { "256": "emoji.smile.256.webp" } } },
    speech: [],
    persona: { about: { en: "The operator's placeholder figure." } },
  };
  await sql()`insert into platform_mascot (name, spoken_name, manifest, version) values ('Opy', 'Opee', ${sql().json(manifest)}, 'op1')`;
  await sql()`insert into platform_mascot_files (version, name, content_type, bytes, sha256, byte_size) values ('op1', 'emoji.smile.256.webp', 'image/webp', ${OPERATOR_WEBP}, ${"0".repeat(64)}, ${OPERATOR_WEBP.length})`;
  forgetMascot(sql());
}, 120_000);
afterAll(async () => {
  await sql()`delete from platform_mascot_files`;
  await sql()`delete from platform_mascot`;
  forgetMascot(sql());
  await ctx.close();
});

describe("a blocked set (ADR 0375)", () => {
  it("shows its people the operator's figure, keeps the set and the choice, serves none of its files, and comes back when lifted", async () => {
    const { org, member, view } = await ownSet();
    const url = view.live!.preview.stills["emoji.smile"]!.url;
    expect((await mascotOf(member))?.name).toBe("Blocky");
    expect(await fileStatus(member, url)).toBe(200);
    const files = await sql()`select name from tenant_mascot_files where tenant_id = ${tenantOf(org)}`;

    const { blockId } = await block(org, "set");
    expect((await mascotOf(member))?.name).toBe("Opy");
    expect((await mascotOf(org))?.owner).toBe("operator");
    expect((await mascotPersona(sql(), claimsOf(member), "en"))?.name).toBe("Opy");
    expect((await organisationMascot(sql(), tenantOf(org)))?.owner).toBe("operator");
    expect(await fileStatus(member, url)).toBe(404);
    expect(await fileStatus(org, url)).toBe(404);
    // Nothing of the organisation's is changed.
    const [t] = await sql()<{ mascot: string }[]>`select mascot from tenants where id = ${tenantOf(org)}`;
    expect(t!.mascot).toBe("own");
    expect(await sql()`select name from tenant_mascot_files where tenant_id = ${tenantOf(org)}`).toEqual(files);

    const blocked = await orgView(org);
    expect(blocked.shown).toBe("operator");
    expect(blocked.fallback).toBe("blocked");
    expect(blocked.choice).toBe("own");
    expect(blocked.live!.slots).toEqual(["emoji.smile", "pose.hello"]);
    expect(blocked.live!.preview.stills).toEqual({});
    expect(blocked.blocks).toEqual([
      expect.objectContaining({
        part: "set",
        key: null,
        ground: "law",
        rule: "Trademarks Act § 14",
        facts: expect.stringContaining("protected logo"),
        statement: expect.any(Number),
      }),
    ]);

    await lift(blockId);
    expect((await mascotOf(member))?.name).toBe("Blocky");
    expect(await fileStatus(member, url)).toBe(200);
    const back = await orgView(org);
    expect([back.shown, back.fallback, back.blocks]).toEqual(["own", null, []]);
  });

  it("is read by the organisation and changed by nobody of it", async () => {
    const { org } = await ownSet();
    const { blockId } = await block(org, "set");
    const other = await signup(ctx.app);
    // Row-level security: the organisation's own transaction sees its block, another one's doesn't, and none can lift it.
    await expect(
      sql().begin(async (tx) => {
        await tx`set local role academy_app`;
        await tx`select set_config('app.tenant_id', ${tenantOf(org)}, true)`;
        await tx`update tenant_mascot_blocks set lifted_at = now(), lifted_by = 'someone@x.test' where id = ${blockId}`;
      }),
    ).rejects.toMatchObject({ code: "42501" });
    const seen = (tenantId: string) =>
      sql().begin(async (tx) => {
        await tx`set local role academy_app`;
        await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
        return (await tx`select id from tenant_mascot_blocks where id = ${blockId}`).length;
      });
    expect(await seen(tenantOf(org))).toBe(1);
    expect(await seen(tenantOf(other))).toBe(0);
    // Its global administrator still changes the set: a new set under the block stays hidden.
    const up = await raw(
      org,
      "/v1/admin/organisation/mascot/slots/pose.hello?rights=confirmed",
      await picture(200, 200, 7),
    );
    expect(up.statusCode, up.body).toBe(200);
    expect((up.json() as OrganisationMascotView).fallback).toBe("blocked");
  });
});

describe("the global administrators' preview of what is blocked (ADR 0375)", () => {
  it("serves blocked files to the organisation's global administrators only, never by token; the normal route stays 404", async () => {
    const { org, member, view } = await ownSet();
    const smile = view.live!.preview.stills["emoji.smile"]!.url;
    const hello = view.live!.preview.stills["pose.hello"]!.url;
    const loop = view.live!.preview.speech[0]!;
    const admin = await addUser(ctx.app, org, "org_admin");
    const other = await signup(ctx.app);
    const preview = (name: string) => `/v1/admin/organisation/mascot/blocked-files/${view.live!.version}/${name}`;
    const smileName = smile.split("/").pop()!;
    expect((await orgView(org)).blockedPreview).toBeNull();

    await block(org, "slot", "emoji.smile");
    await block(org, "speech", "nod");
    const v = await orgView(org);
    expect(v.blockedPreview).toEqual({
      stills: { "emoji.smile": preview(smileName) },
      speech: { nod: preview(loop.webm.split("/").pop()!) },
    });
    expect((await orgView(admin)).blockedPreview).toBeNull();

    const got = await ctx.app.inject({ method: "GET", url: preview(smileName), headers: bearer(org.token) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.headers["content-type"]).toBe("image/webp");
    expect(got.headers["cache-control"]).toBe("no-store");
    expect(got.headers["x-content-type-options"]).toBe("nosniff");
    expect(got.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    expect((await sharp(got.rawPayload).metadata()).format).toBe("webp");
    const webm = await ctx.app.inject({
      method: "GET",
      url: v.blockedPreview!.speech.nod!,
      headers: bearer(org.token),
    });
    expect([webm.statusCode, webm.headers["content-type"]]).toEqual([200, "video/webm"]);
    // What isn't blocked comes by the normal route only; a name a set can't have is not found.
    expect(
      (await ctx.app.inject({ method: "GET", url: preview(hello.split("/").pop()!), headers: bearer(org.token) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await ctx.app.inject({ method: "GET", url: preview("x.svg"), headers: bearer(org.token) })).statusCode,
    ).toBe(404);

    // Nobody else: an administrator who isn't global, a member, another organisation, an access token, no session.
    expect(
      (await ctx.app.inject({ method: "GET", url: preview(smileName), headers: bearer(admin.token) })).statusCode,
    ).toBe(403);
    expect(
      (await ctx.app.inject({ method: "GET", url: preview(smileName), headers: bearer(member.token) })).statusCode,
    ).toBe(403);
    expect(
      (await ctx.app.inject({ method: "GET", url: preview(smileName), headers: bearer(other.token) })).statusCode,
    ).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: preview(smileName) })).statusCode).toBe(401);
    const make = (more: object) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/me/tokens",
        headers: bearer(org.token),
        payload: { name: "Assistant", ...more },
      });
    let made = await make({});
    if (made.json().error === "wrong_password") made = await make({ password: OPERATOR_PASSWORD });
    expect(made.statusCode, made.body).toBe(201);
    const secret = (made.json() as { secret: string }).secret;
    expect(
      (await ctx.app.inject({ method: "GET", url: preview(smileName), headers: { authorization: `Bearer ${secret}` } }))
        .statusCode,
    ).toBe(403);
    // The normal route still refuses the blocked file, the global administrator included.
    for (const who of [org, admin, member]) expect(await fileStatus(who, smile)).toBe(404);
  });
});

describe("a blocked picture or speech loop (ADR 0375)", () => {
  it("is missing from the set its people see, its files are not found, a replacement stays blocked, and a lift restores it", async () => {
    const { org, member, view } = await ownSet();
    const smile = view.live!.preview.stills["emoji.smile"]!.url;
    const hello = view.live!.preview.stills["pose.hello"]!.url;
    const loop = view.live!.preview.speech[0]!;

    const slot = await block(org, "slot", "emoji.smile");
    const speech = await block(org, "speech", "nod");
    const seen = (await mascotOf(member))!;
    expect(seen.owner).toBe("organisation");
    // Missing in the own set: the client falls back within it, then on the neutral figure; never the operator's.
    expect(Object.keys(seen.stills)).toEqual(["pose.hello"]);
    expect(seen.speech).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain("op1");
    expect(await fileStatus(member, smile)).toBe(404);
    expect(await fileStatus(member, loop.webm)).toBe(404);
    expect(await fileStatus(member, loop.sprite)).toBe(404);
    expect(await fileStatus(member, hello)).toBe(200);
    // Not in a mail or the Teams app either.
    const set = (await organisationMascot(sql(), tenantOf(org)))!;
    expect(Object.keys(stillFiles(set.row, "emoji.smile", "webp"))).toEqual([]);
    expect(await setFile(sql(), set, smile.split("/").pop())).toBeNull();
    expect(await setFile(sql(), set, hello.split("/").pop())).not.toBeNull();

    const v = await orgView(org);
    expect(v.shown).toBe("own");
    expect(v.live!.slots).toEqual(["emoji.smile", "pose.hello"]);
    expect(Object.keys(v.live!.preview.stills)).toEqual(["pose.hello"]);
    expect(v.live!.preview.speech).toEqual([]);
    expect(v.blocks.map((b) => [b.part, b.key])).toEqual([
      ["slot", "emoji.smile"],
      ["speech", "nod"],
    ]);

    // A picture the organisation puts into the blocked slot stays blocked.
    const replaced = await raw(
      org,
      "/v1/admin/organisation/mascot/slots/emoji.smile?rights=confirmed",
      await picture(256, 256, 9),
    );
    expect(replaced.statusCode, replaced.body).toBe(200);
    forgetMascot(sql());
    const after = (await mascotOf(member))!;
    expect(Object.keys(after.stills)).toEqual(["pose.hello"]);
    const newSmile = `/v1/mascot/files/${after.version}/emoji.smile.256.webp`;
    expect(await fileStatus(member, newSmile)).toBe(404);

    await lift(slot.blockId);
    await lift(speech.blockId);
    const restored = (await mascotOf(member))!;
    expect(Object.keys(restored.stills).sort()).toEqual(["emoji.smile", "pose.hello"]);
    expect(restored.speech.map((s) => s.variant)).toEqual(["nod"]);
    expect(await fileStatus(member, newSmile)).toBe(200);
    expect((await orgView(org)).blocks).toEqual([]);
  });

  it("allows only one block in force per part, and keeps the history", async () => {
    const { org } = await ownSet();
    const first = await block(org, "slot", "pose.hello");
    await expect(block(org, "slot", "pose.hello")).rejects.toMatchObject({ code: "23505" });
    await lift(first.blockId);
    await block(org, "slot", "pose.hello");
    const rows = await sql()<
      { liftedAt: Date | null }[]
    >`select lifted_at from tenant_mascot_blocks where tenant_id = ${tenantOf(org)} order by blocked_at`;
    expect(rows.map((r) => r.liftedAt === null)).toEqual([false, true]);
  });
});

describe("the statement of reasons and the lift's notice (ADR 0375)", () => {
  it("mails the block's statement to the global administrators in their language, and its lift once", async () => {
    const { org } = await ownSet();
    const second = await addUser(ctx.app, org, "global_admin");
    await sql()`update users set locale = 'de' where id = ${second.user.id}`;
    const mailer = new KeepingMailer();
    const deps = { sql: sql(), redis: ctx.services.redis, mailer, config: ctx.config };

    const { blockId, statementId } = await block(org, "slot", "emoji.smile");
    expect(await deliverStatement(deps, statementId)).toBe(true);
    const en = mailer.sent.find((m) => m.to === org.user.email.toLowerCase())!;
    const de = mailer.sent.find((m) => m.to === second.user.email.toLowerCase())!;
    expect(en.subject).toContain("Mascot “Blocky”, picture “emoji.smile”");
    expect(en.text).toContain("restricted who can see your content");
    expect(en.text).toContain("protected logo");
    expect(en.text).toContain("Only we lift the block.");
    expect(en.text).toContain("/help/tickets/new?category=complaint");
    expect(de.subject).toContain("Maskottchen „Blocky“, Bild „emoji.smile“");
    expect(de.subject).not.toContain("Mascot “");
    expect(de.text).toContain("Nur wir heben die Sperre auf.");
    // Nobody else of the organisation gets it.
    expect(mailer.sent).toHaveLength(2);

    // The lift: mailed once by the sweep, in each language, and in the organisation's audit log.
    mailer.sent.length = 0;
    await lift(blockId, "Rights shown in the ticket.");
    mailer.fail = true;
    await sweepNotices(deps, 7);
    expect(mailer.sent).toHaveLength(0);
    // Not yet told: the next sweep tries again.
    mailer.fail = false;
    await sweepNotices(deps, 7);
    // Blocks lifted in the other tests are told to their organisations in the same sweep.
    const ours = [org.user.email.toLowerCase(), second.user.email.toLowerCase()];
    const liftMails = () =>
      mailer.sent.filter((m) => ours.includes(m.to) && m.text.includes("/admin/organisation#mascot"));
    const lifted = liftMails();
    expect(lifted).toHaveLength(2);
    expect(lifted.find((m) => m.to === org.user.email.toLowerCase())!.subject).toBe(
      "Block lifted: Mascot “Blocky”, picture “emoji.smile”",
    );
    expect(lifted.find((m) => m.to === second.user.email.toLowerCase())!.subject).toBe(
      "Sperre aufgehoben: Maskottchen „Blocky“, Bild „emoji.smile“",
    );
    expect(lifted[0]!.text).toContain("Rights shown in the ticket.");
    await sweepNotices(deps, 7);
    expect(liftMails()).toHaveLength(2);
    const [entry] = await sql()<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${tenantOf(org)} and action = 'organisation.mascot_block_lift_notified'`;
    expect(entry!.details).toMatchObject({ part: "slot", key: "emoji.smile", told: 2 });
    const [b] = await sql()<
      { liftMailAttempts: number }[]
    >`select lift_mail_attempts from tenant_mascot_blocks where id = ${blockId}`;
    expect(b!.liftMailAttempts).toBe(1);
  });

  it("tells each global administrator of a lift once, also when a mail to another one was refused", async () => {
    const { org } = await ownSet();
    const second = await addUser(ctx.app, org, "global_admin");
    const mailer = new KeepingMailer();
    const deps = { sql: sql(), redis: ctx.services.redis, mailer, config: ctx.config };
    const { blockId } = await block(org, "slot", "emoji.smile");
    await sweepNotices(deps, 7);
    await lift(blockId);
    mailer.sent.length = 0;
    // The first lift mail of the sweep goes out, the second is refused: one of the two is told.
    mailer.failNth = 2;
    await sweepNotices(deps, 7);
    await sweepNotices(deps, 7);
    const ours = [org.user.email.toLowerCase(), second.user.email.toLowerCase()];
    const lifted = mailer.sent.filter((m) => ours.includes(m.to) && m.text.includes("/admin/organisation#mascot"));
    expect(lifted.map((m) => m.to).sort()).toEqual([...ours].sort());
  });
});
