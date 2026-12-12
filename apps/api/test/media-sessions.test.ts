import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseAudioView, CourseFile } from "@academy/contracts";
import {
  closeMediaSession,
  LMS_GUEST_MEDIA_ROUTES,
  MEDIA_COOKIE,
  MEDIA_COOKIE_PATHS,
  MEDIA_PASS_DOWNLOAD_SECONDS,
  openMediaSession,
  signMediaPass,
} from "../src/auth/media-session.js";
import type { Claims } from "../src/auth/plugin.js";
import { registeredRoutes } from "../src/http/route-inventory.js";
import { unzipStored } from "../src/interop/zip.js";
import { assetPrefix } from "../src/media/pipeline.js";
import { signMediaToken, type TokenPurpose } from "../src/media/tokens.js";
import { mayViewMedia } from "../src/media/viewer.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/**
 * Every kind of media session against every kind of media route (ADR 0337):
 * a session from a foreign LMS (cmi5 and LTI issue the same scope, `lms.course`) opens only what
 * belongs to the course it launched; learners and trainers what their organisation's
 * tokens open; the web app's native players get the media cookie on every path they load;
 * nobody without a session gets anything.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const get = (url: string, headers: Record<string, string> = {}) => ctx.app.inject({ method: "GET", url, headers });
const as = (token: string) => bearer(token);
const cookieGoesTo = (path: string) => MEDIA_COOKIE_PATHS.some((p) => path.startsWith(p));

/** The media cookie of this session, as a Cookie header (POST /v1/media-session, as the web app asks for it). */
async function mediaCookie(token: string): Promise<string> {
  const res = await ctx.app.inject({ method: "POST", url: "/v1/media-session", headers: bearer(token) });
  expect(res.statusCode, res.body).toBe(200);
  const set = [res.headers["set-cookie"] ?? []].flat();
  const value = new RegExp(`${MEDIA_COOKIE}=([^;]+)`).exec(set[0] ?? "")![1]!;
  return `${MEDIA_COOKIE}=${value}`;
}

async function published(owner: AuthResponse, title: string) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  expect(
    (await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) }))
      .statusCode,
  ).toBeLessThan(300);
  return { course: course as { id: string }, lo: lo as { id: string } };
}

async function handout(owner: AuthResponse, courseId: string, body: string): Promise<string> {
  const res = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${courseId}/files`,
    headers: {
      ...bearer(owner.token),
      "content-type": "application/octet-stream",
      "x-file-name": encodeURIComponent(`${body}.txt`),
    },
    payload: body,
  });
  expect(res.statusCode, res.body).toBe(201);
  return (res.json().file as CourseFile).url;
}

/** A ready film of this lesson (or of none), with its playlist in the store. */
async function film(tenantId: string, learningObjectId: string | null): Promise<{ id: string; url: string }> {
  const id = randomUUID();
  const [by] = await sql()<
    { id: string }[]
  >`select id from users where tenant_id = ${tenantId} order by created_at limit 1`;
  await sql()`
    insert into video_assets (id, tenant_id, learning_object_id, status, original_filename, content_type, size_bytes, hls_key, created_by)
    values (${id}, ${tenantId}, ${learningObjectId}, 'ready', 'take.mp4', 'video/mp4', 10, ${`${assetPrefix(tenantId, id)}/hls/master.m3u8`}, ${by!.id})`;
  await ctx.services.store.put(`${assetPrefix(tenantId, id)}/hls/master.m3u8`, Buffer.from("#EXTM3U\n"));
  return { id, url: `/v1/media/${signMediaToken(ctx.config.keys.media, id, tenantId)}/hls/master.m3u8` };
}

/** A presentation's PDF in the store (its row isn't needed to serve it). */
async function deck(tenantId: string): Promise<{ id: string; url: string }> {
  const id = randomUUID();
  await ctx.services.store.put(`presentations/${tenantId}/${id}/deck.pdf`, Buffer.from("%PDF-1.4 deck"));
  return {
    id,
    url: `/v1/presentation-files/${signMediaToken(ctx.config.keys.media, id, tenantId, 4 * 3600, "presentation")}/deck.pdf`,
  };
}

/** Two published courses A and B of one organisation, each with a handout, a film and a deck its lesson shows. */
async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId!;
  const a = await published(owner, "Course A");
  const b = await published(owner, "Course B");
  const learner = await addUser(ctx.app, owner, "student");
  const trainer = await addUser(ctx.app, owner, "trainer");
  const files = { a: await handout(owner, a.course.id, "file-a"), b: await handout(owner, b.course.id, "file-b") };
  const films = {
    a: await film(tenantId, a.lo.id),
    b: await film(tenantId, b.lo.id),
    loose: await film(tenantId, null),
  };
  const decks = { a: await deck(tenantId), b: await deck(tenantId) };
  // Each course's lesson shows its deck (a presentation lesson names it in its content).
  for (const [lo, d] of [
    [a.lo.id, decks.a.id],
    [b.lo.id, decks.b.id],
  ] as const) {
    await sql()`update learning_objects set content = content || ${sql().json({ presentationId: d })} where id = ${lo}`;
  }
  /** A session as a cmi5 or LTI launch issues it (modules/cmi5/routes.ts, modules/lti/launch.ts). */
  const lmsClaims = (lms: Claims["lms"]): Claims =>
    ({
      sub: learner.user.id,
      tid: tenantId,
      roles: ["student"],
      name: "LMS learner",
      email: learner.user.email,
      lms,
    }) as Claims;
  const guest = ctx.app.jwt.sign(lmsClaims({ course: b.course.id }));
  const picker = ctx.app.jwt.sign(lmsClaims({ picker: true }));
  return { owner, tenantId, a, b, learner, trainer, files, films, decks, guest, picker, lmsClaims };
}

describe("media sessions of every kind (ADR 0337)", () => {
  it("sends the media cookie to every media route of the API host, or the route takes a token", async () => {
    // Loaded by a player or picture that sends no token? Then its path must be a cookie path.
    const withToken = new Map([
      // The learning app with its token; the web app plays the same file from /v1/course-audio/.
      ["/v1/me/courses/:id/audio/:style/:position", "learning app"],
      ["/v1/companion/models/:id/files/:name", "learning app"],
      // Fetched with the session's handle and shown from a blob: (lib/signed-in-media.ts in the web app).
      ["/v1/admin/organisation/mascot/blocked-files/:version/:name", "web app, with the handle"],
      ["/v1/lesson-pictures/*", "web app, with the handle"],
    ]);
    const media = registeredRoutes.filter((r) => r.media && !r.url.startsWith("/scorm/"));
    expect(media.length).toBeGreaterThan(10);
    expect(media.filter((r) => !cookieGoesTo(r.url) && !withToken.has(r.url)).map((r) => r.url)).toEqual([]);
    expect([...withToken.keys()].filter((u) => !media.some((r) => r.url === u))).toEqual([]);
    expect(cookieGoesTo(`/v1/course-audio/${randomUUID()}/read/1`)).toBe(true);
    expect(cookieGoesTo(`/v1/me/courses/${randomUUID()}/audio/read/1`)).toBe(false);
    // The routes a guest from an LMS may reach exist.
    const known = new Set(registeredRoutes.map((r) => r.url));
    expect([...LMS_GUEST_MEDIA_ROUTES].filter((u) => !known.has(u))).toEqual([]);
  });

  it("opens to a guest from an LMS only what its launched course holds, with the token or the cookie", async () => {
    const o = await organisation();
    const cookie = await mediaCookie(o.guest);
    for (const headers of [as(o.guest), { cookie }] as Record<string, string>[]) {
      const how = headers.cookie ? "cookie" : "bearer";
      // The launched course's handout, film and deck.
      const own = await get(o.files.b, headers);
      expect(own.statusCode, `${how}: ${own.body}`).toBe(200);
      expect(own.body).toBe("file-b");
      expect((await get(o.films.b.url, headers)).statusCode, how).toBe(200);
      expect((await get(o.decks.b.url, headers)).statusCode, how).toBe(200);
      // The other course's, with valid links: no.
      for (const url of [o.files.a, o.films.a.url, o.films.loose.url, o.decks.a.url]) {
        const res = await get(url, headers);
        expect(res.statusCode, `${how}: ${url}`).toBe(403);
        expect(res.body).not.toContain("file-a");
      }
    }
    // An LMS instructor choosing a course has none: nothing opens.
    expect((await get(o.files.b, as(o.picker))).statusCode).toBe(403);
    // Without any session: 401.
    for (const url of [o.files.a, o.files.b, o.films.b.url, o.decks.b.url])
      expect((await get(url)).statusCode, url).toBe(401);
  });

  it("refuses a guest from an LMS every media route its course doesn't need", async () => {
    const o = await organisation();
    const cookie = await mediaCookie(o.guest);
    const live = `/v1/live-files/${signMediaToken(ctx.config.keys.media, randomUUID(), o.tenantId, 3600, "live_file")}`;
    const submission = `/v1/submission-files/${signMediaToken(ctx.config.keys.media, `x|a.pdf|1|`, o.tenantId, 3600, "submission_file")}`;
    for (const url of [
      live,
      submission,
      `/v1/course-audio/${o.b.course.id}/read/1`,
      `/v1/me/courses/${o.b.course.id}/audio/read/1`,
      `/v1/companion/models/${randomUUID()}/files/model.bin`,
    ]) {
      for (const headers of [as(o.guest), { cookie }]) {
        const res = await get(url, headers);
        expect(res.statusCode, url).toBe(403);
        expect(res.json().error, url).toBe("lms_guest");
      }
    }
  });

  it("traces packages and films on a lesson's deck to the launched course", async () => {
    const o = await organisation();
    const claims = o.lmsClaims({ course: o.b.course.id });
    const token = (a: string) => ({ a, t: o.tenantId, e: Math.floor(Date.now() / 1000) + 600 });
    const may = (a: string, purpose: TokenPurpose, who: Claims = claims) => mayViewMedia(sql(), who, token(a), purpose);
    // SCORM and cmi5/xAPI/H5P packages of each course's lesson.
    const scorm = { a: randomUUID(), b: randomUUID() };
    const pkg = { a: randomUUID(), b: randomUUID() };
    for (const k of ["a", "b"] as const) {
      const lo = o[k].lo.id;
      await sql()`insert into scorm_packages (id, tenant_id, learning_object_id, title, scos, file_count, bytes) values (${scorm[k]}, ${o.tenantId}, ${lo}, 'Package', '[]', 1, 1)`;
      await sql()`insert into learning_packages (id, tenant_id, learning_object_id, manifest, file_count, bytes) values (${pkg[k]}, ${o.tenantId}, ${lo}, ${sql().json({ kind: "cmi5" })}, 1, 1)`;
    }
    expect(await may(scorm.b, "scorm")).toBe(true);
    expect(await may(scorm.a, "scorm")).toBe(false);
    expect(await may(pkg.b, "learning_package")).toBe(true);
    expect(await may(pkg.a, "learning_package")).toBe(false);
    // A token's purpose decides where its asset is looked for: a package id is no handout.
    expect(await may(pkg.b, "course_file")).toBe(false);
    // The course's preview film, and a film on the deck its lesson shows.
    const preview = await film(o.tenantId, null);
    const onDeck = await film(o.tenantId, null);
    expect(await may(preview.id, "media")).toBe(false);
    await sql()`update courses set preview_video_id = ${preview.id} where id = ${o.b.course.id}`;
    expect(await may(preview.id, "media")).toBe(true);
    const presentation = randomUUID();
    await sql()`
      insert into presentations (id, tenant_id, kind, title, deck, created_by)
      values (${presentation}, ${o.tenantId}, 'canvas', 'Deck', ${sql().json({ items: [{ type: "media", asset: onDeck.id }] })}, ${o.owner.user.id})`;
    expect(await may(onDeck.id, "media")).toBe(false);
    const [module] = await sql()<
      { id: string }[]
    >`select module_id as id from learning_objects where id = ${o.b.lo.id}`;
    await sql()`
      insert into learning_objects (tenant_id, module_id, type, title, position, content)
      values (${o.tenantId}, ${module!.id}, 'presentation', 'Slides', 99, ${sql().json({ presentationId: presentation })})`;
    expect(await may(onDeck.id, "media")).toBe(true);
    // Another organisation's asset, live and submission files, and an instructor's picker: never.
    expect(await mayViewMedia(sql(), claims, { ...token(o.films.b.id), t: randomUUID() }, "media")).toBe(false);
    expect(await may(o.films.b.id, "live_file")).toBe(false);
    expect(await may(o.films.b.id, "media", o.lmsClaims({ picker: true }))).toBe(false);
  });

  it("opens an organisation's media to its learners and trainers, with the token or the cookie, and to nobody else", async () => {
    const o = await organisation();
    const stranger = await signup(ctx.app);
    for (const who of [o.learner, o.trainer, o.owner]) {
      const cookie = await mediaCookie(who.token);
      for (const headers of [as(who.token), { cookie }]) {
        for (const url of [o.files.a, o.files.b, o.films.a.url, o.films.loose.url, o.decks.a.url])
          expect((await get(url, headers)).statusCode, url).toBe(200);
      }
    }
    for (const url of [o.files.a, o.films.a.url, o.decks.a.url]) {
      expect((await get(url, as(stranger.token))).statusCode, url).toBe(403);
      expect((await get(url, { cookie: await mediaCookie(stranger.token) })).statusCode, url).toBe(403);
    }
    // A link of one kind opens nothing of another.
    expect((await get(o.files.a.replace("/v1/course-files/", "/v1/live-files/"), as(o.learner.token))).statusCode).toBe(
      403,
    );
  });

  it("plays a person's audio version in the browser from the cookie path, titled in the course's language", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const accountId = (
      await sql()<{ accountId: string }[]>`select account_id from users where id = ${learner.user.id}`
    )[0]!.accountId;
    const [c] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id, instruction_language)
      values (${owner.user.tenantId}, ${`audio-${randomUUID().slice(0, 8)}`}, 'Hören', '', ${learner.user.id}, ${accountId}, 'de') returning id`;
    const [m] = await sql()<
      { id: string }[]
    >`insert into course_modules (tenant_id, course_id, title, position) values (${owner.user.tenantId}, ${c!.id}, 'Eins', 1) returning id`;
    const [lesson] = await sql()<{ id: string }[]>`
      insert into learning_objects (tenant_id, module_id, type, title, position, content) values (${owner.user.tenantId}, ${m!.id}, 'reading', 'Lektion 1', 1, ${sql().json({ body: "Pods." })}) returning id`;
    const order = randomUUID();
    await sql()`insert into course_feature_orders (id, account_id, course_id, pay, points, status, paid_at) values (${order}, ${accountId}, ${c!.id}, 'points', 0, 'paid', now())`;
    await sql()`insert into course_feature_grants (account_id, course_id, feature_order_id, feature, size, points, status) values (${accountId}, ${c!.id}, ${order}, 'read_aloud', 'medium', 0, 'ready')`;
    const episode = async (style: string, text: string) => {
      const key = `course-audio/test/${randomUUID()}.mp3`;
      const bytes = Buffer.from(`ID3 ${text}`.padEnd(2000, "."));
      await ctx.services.store.put(key, bytes);
      const [e] = await sql()<{ id: string }[]>`
        insert into audio_episodes (key, style, language, script, store_key, bytes, characters)
        values (${randomBytes(16).toString("hex")}, ${style}, 'de', ${sql().json({ text })}, ${key}, ${bytes.length}, ${text.length}) returning id`;
      return e!.id;
    };
    // Kept before the fix with the English title: shown in the course's language all the same.
    await sql()`insert into course_audio_items (course_id, style, position, learning_object_id, episode_id, title) values
      (${c!.id}, 'read', 0, null, ${await episode("notice", "Diese Hörfassung sprechen KI-Stimmen.")}, 'AI voices'),
      (${c!.id}, 'read', 1, ${lesson!.id}, ${await episode("read", "Pods.")}, 'Lektion 1')`;

    const view = (await get(`/v1/me/courses/${c!.id}/audio`, as(learner.token))).json() as CourseAudioView;
    expect(view.versions[0]!.episodes.map((e) => e.title)).toEqual(["KI-Stimmen", "Lektion 1"]);
    const files = unzipStored((await get(`/v1/me/courses/${c!.id}/audio/read/download`, as(learner.token))).rawPayload);
    expect([...files.keys()][0]).toBe("000 KI-Stimmen.mp3");
    expect(files.get("transcript.txt")!.toString("utf8")).toMatch(/^KI-Stimmen\. =+/);

    // The native player: no token, only the cookie the browser sends to /v1/course-audio/.
    const cookie = await mediaCookie(learner.token);
    const path = `/v1/course-audio/${c!.id}/read/1`;
    expect(cookieGoesTo(path)).toBe(true);
    const part = await get(path, { cookie, range: "bytes=0-9" });
    expect(part.statusCode, part.body).toBe(206);
    expect(part.rawPayload.toString()).toBe("ID3 Pods..");
    expect((await get(path, { cookie })).statusCode).toBe(200);
    // Heard to its end, the lesson is done.
    const heard = await ctx.app.inject({
      method: "PUT",
      url: `/v1/me/courses/${c!.id}/audio/progress`,
      headers: as(learner.token),
      payload: { lessonId: lesson!.id, positionMs: 1_000, heard: true },
    });
    expect(heard.statusCode, heard.body).toBe(200);
    // Nobody else, and nobody without a session.
    expect((await get(path)).statusCode).toBe(401);
    const other = await addUser(ctx.app, owner, "student");
    expect((await get(path, { cookie: await mediaCookie(other.token) })).statusCode).toBe(404);
    expect(
      (await get(`/v1/course-audio/${c!.id}/read/1`, { cookie: `${MEDIA_COOKIE}=${"a".repeat(43)}` })).statusCode,
    ).toBe(401);
    // On an organisation's own domain the cookie doesn't go: the player plays through a pass.
    const [audioPass] = await passes(learner.token, [path]);
    const viaPass = await get(`${audioPass}${path}`, { range: "bytes=0-9" });
    expect(viaPass.statusCode, viaPass.body).toBe(206);
    expect(viaPass.rawPayload.toString()).toBe("ID3 Pods..");
    expect((await get(`${(await passes(other.token, [path]))[0]}${path}`)).statusCode).toBe(404);
  });
});

/** Passes for these media paths, as the web app asks for them on an organisation's own domain. */
async function passes(token: string, paths: string[]): Promise<string[]> {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/media-passes",
    headers: bearer(token),
    payload: { paths },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().prefixes as string[];
}

describe("media passes on an organisation's own portal domain (the media cookie doesn't go there)", () => {
  it("open the one file or film they name for their sign-in, and nothing else", async () => {
    const o = await organisation();
    // A handout and a film's folder (its playlists and segments, which a native player loads relative to them).
    const folder = /^(\/v1\/media\/[^/]+\/)/.exec(o.films.a.url)![1]!;
    const [filePass, filmPass] = await passes(o.learner.token, [o.files.a, folder]);
    const file = await get(`${filePass}${o.files.a}`);
    expect(file.statusCode, file.body).toBe(200);
    expect(file.body).toBe("file-a");
    expect(file.headers["referrer-policy"]).toBe("no-referrer");
    // A download's pass lasts minutes; a film's (it plays a while) to the media session's end.
    const endOf = (prefix: string) =>
      JSON.parse(Buffer.from(prefix.slice("/v1/pass/".length).split(".")[0]!, "base64url").toString()).e as number;
    const now = Math.floor(Date.now() / 1000);
    expect(endOf(filePass!) - now).toBeLessThanOrEqual(MEDIA_PASS_DOWNLOAD_SECONDS);
    expect(endOf(filmPass!) - now).toBeGreaterThan(MEDIA_PASS_DOWNLOAD_SECONDS);
    expect((await get(`${filmPass}${o.films.a.url}`)).statusCode).toBe(200);
    // Another path with the same pass: no; the route's own token still decides as well.
    for (const url of [
      `${filePass}${o.files.b}`,
      `${filmPass}${o.films.b.url}`,
      `${filePass}/v1/course-files/../course-files/x`,
    ]) {
      expect((await get(url)).statusCode, url).toBeGreaterThanOrEqual(400);
    }
    expect((await get(`${filePass}${o.files.b}`)).statusCode).toBe(401);
    // Manipulated: another path in its payload, or its signature changed.
    const [payload, sig] = filePass!.slice("/v1/pass/".length).split(".");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
    const forged = `/v1/pass/${Buffer.from(JSON.stringify({ ...claims, p: o.files.b })).toString("base64url")}.${sig}`;
    expect((await get(`${forged}${o.files.b}`)).statusCode).toBe(401);
    const flipped = `/v1/pass/${payload}.${sig!.slice(0, -2)}${sig!.endsWith("AA") ? "BB" : "AA"}`;
    expect((await get(`${flipped}${o.files.a}`)).statusCode).toBe(401);
    // Expired, and ended with its media session (signing out).
    const learnerClaims = ctx.app.jwt.decode(o.learner.token) as Claims & { exp: number };
    const session = await openMediaSession(ctx.services.redis, learnerClaims);
    const expired = `/v1/pass/${signMediaPass(ctx.config.keys.mediaPass, session.id, o.files.a, Math.floor(Date.now() / 1000) - 5)}`;
    expect((await get(`${expired}${o.files.a}`)).statusCode).toBe(401);
    const live = `/v1/pass/${signMediaPass(ctx.config.keys.mediaPass, session.id, o.files.a, Math.floor(Date.now() / 1000) + 600)}`;
    expect((await get(`${live}${o.files.a}`)).statusCode).toBe(200);
    await closeMediaSession(ctx.services.redis, session.id);
    expect((await get(`${live}${o.files.a}`)).statusCode).toBe(401);
    // Someone of another organisation with a pass of their own: the file's token says no.
    expect((await get(`${(await passes((await signup(ctx.app)).token, [o.files.a]))[0]}${o.files.a}`)).statusCode).toBe(
      403,
    );
    // Only media paths of this API, only for a session (not an access token's).
    for (const paths of [["/v1/me"], ["https://elsewhere.test/v1/media/x/"], ["/v1/media/../me"], []]) {
      expect(
        (
          await ctx.app.inject({
            method: "POST",
            url: "/v1/media-passes",
            headers: bearer(o.learner.token),
            payload: { paths },
          })
        ).statusCode,
        JSON.stringify(paths),
      ).toBe(400);
    }
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/media-passes", payload: { paths: [o.files.a] } })).statusCode,
    ).toBe(401);
  });

  it("keep a guest from an LMS to its launched course", async () => {
    const o = await organisation();
    const [own, foreign] = await passes(o.guest, [o.files.b, o.files.a]);
    expect((await get(`${own}${o.files.b}`)).statusCode).toBe(200);
    const theirs = await get(`${foreign}${o.files.a}`);
    expect(theirs.statusCode).toBe(403);
    expect(theirs.body).not.toContain("file-a");
    // Media routes its course doesn't need stay shut through a pass as well.
    const audio = `/v1/course-audio/${o.b.course.id}/read/1`;
    expect((await get(`${(await passes(o.guest, [audio]))[0]}${audio}`)).json().error).toBe("lms_guest");
  });
});
