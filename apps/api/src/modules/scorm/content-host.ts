/**
 * The SCORM content host: package files, the launch page and the lab's web preview, served only when the request
 * came to the content host's own origin, never on the API's or the app's.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { mayViewMedia } from "../../media/viewer.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { verifyMediaToken } from "../../media/tokens.js";
import type { ObjectStore } from "../../storage/store.js";
import { launchPage } from "../../scorm/shim.js";

/** Where a package's files are kept in the object store. */
export const prefix = (tenantId: string, packageId: string) => `scorm/${tenantId}/${packageId}`;

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  vtt: "text/vtt; charset=utf-8",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  pdf: "application/pdf",
  swf: "application/octet-stream",
};

/** A unit's href as a URL relative to the launch page: each path part encoded, its query kept. */
const launchHref = (href: string) => {
  const [path, query] = [href.split("?")[0]!, href.includes("?") ? href.slice(href.indexOf("?") + 1) : ""];
  return (
    path
      .split("/")
      .map((p) => encodeURIComponent(decodeURIComponent(p)))
      .join("/") + (query ? `?${query}` : "")
  );
};

/**
 * The lab preview's page on the content host: says it is ready, then writes the document its parent
 * frame posts. `document.open` drops this listener with everything else, so each document gets a
 * fresh frame.
 */
export const LAB_PREVIEW_PAGE =
  '<!doctype html><meta charset="utf-8"><script>' +
  'addEventListener("message",function(e){var d=e.data;if(e.source!==parent||!d||d.academyLabDoc!==1||typeof d.html!=="string")return;document.open();document.write(d.html);document.close();});' +
  'parent.postMessage({academyLabReady:1},"*");' +
  "</script>";

/** What the content host's routes need of the SCORM routes' context. */
type ContentHostContext = {
  sql: Sql;
  store: ObjectStore;
  config: Config;
  content: URL | null;
  appOrigin: string;
  onContentHost: (req: FastifyRequest) => boolean;
};

/** The content host's routes: its health check, the lab preview page and the package files. */
export function registerContentHost(
  app: FastifyInstance,
  { sql, store, config, content, appOrigin, onContentHost }: ContentHostContext,
) {
  // ── The content host ────────────────────────────────────────────────────────
  // Package files and the launch page, only when the request came to the content host.
  const contentHeaders = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-site",
  };
  app.get("/scorm/healthz", async (req, reply) =>
    onContentHost(req) ? { ok: true } : reply.code(404).send({ error: "not_found", message: "not found" }),
  );

  // The lab's web preview (components/lab/web-preview.tsx): a learner's page and its scripts run
  // here, not in a srcdoc frame of the app, which would inherit the app's Content Security Policy.
  // The page is sandboxed to an origin of its own and holds nothing:
  // it writes the one document the frame's parent posts to it.
  app.get("/scorm/lab-preview", async (req, reply) => {
    if (!onContentHost(req)) return reply.code(404).send({ error: "not_found", message: "not found" });
    return reply
      .headers({
        ...contentHeaders,
        // Framed by the app and by organisations' portal domains; learners' pages load what they like.
        "content-security-policy": `sandbox allow-scripts allow-modals allow-forms; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors ${appOrigin} https:`,
      })
      .type("text/html; charset=utf-8")
      .send(LAB_PREVIEW_PAGE);
  });

  app.get("/scorm/:token/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    if (!onContentHost(req)) return reply.code(404).send({ error: "not_found", message: "not found" });
    const { token, "*": rawPath } = req.params as { token: string; "*": string };
    const claims = verifyMediaToken(config.keys.media, token, "scorm");
    if (!claims) return reply.code(403).send({ error: "forbidden", message: "invalid or expired link" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "scorm")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    const frame = { ...contentHeaders, "content-security-policy": `frame-ancestors ${appOrigin} ${content!.origin}` };
    if (rawPath === "__launch") {
      const sco = String((req.query as { sco?: string }).sco ?? "");
      const [pkg] = await withTenant(
        sql,
        { tenantId: claims.t },
        (tx) => tx<{ title: string; scos: { identifier: string; href: string }[] }[]>`
        select title, scos from scorm_packages where id = ${claims.a}
      `,
      );
      const unit = pkg?.scos.find((s) => s.identifier === sco) ?? pkg?.scos[0];
      if (!pkg || !unit) return reply.code(404).send({ error: "not_found", message: "not found" });
      return reply
        .headers({ ...frame, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
        .send(launchPage({ appOrigin, href: launchHref(unit.href), title: pkg.title }));
    }
    let path: string;
    try {
      path = decodeURIComponent(rawPath);
    } catch {
      return reply.code(400).send({ error: "validation_failed", message: "bad path" });
    }
    if (
      !path ||
      path.split("/").some((p) => p === ".." || p === "" || p === ".") ||
      path.includes("\\") ||
      path.includes("\0")
    ) {
      return reply.code(404).send({ error: "not_found", message: "not found" });
    }
    const stream = await store.get(`${prefix(claims.t, claims.a)}/${path}`);
    if (!stream) return reply.code(404).send({ error: "not_found", message: "not found" });
    const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    return reply
      .headers({
        ...frame,
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "cache-control": "private, max-age=3600",
      })
      .send(stream);
  });
}
