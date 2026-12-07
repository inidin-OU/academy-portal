/** Material pictures and shop links: reading a page once, keeping its picture, and the picture routes. */
import { checkUpload, declaredAi } from "../../media/uploads.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { MATERIAL_PICTURE, MaterialLinkLookup, type MaterialLinkFound } from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import type { ProxyFallback } from "../../commons/fetch.js";
import { fetchPage, metaContent } from "../../community/previews.js";
import { fetchLinked } from "../../proxies/linked.js";
import { HttpError, parseBody } from "../../errors.js";
import { IMAGE_TYPES, imageTypeOf, readAll } from "../../storage/images.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";

/**
 * Pictures of materials (ADR 0199): uploaded, or copied from a shop's page, and kept by the platform
 * under `material-pictures/<owner>/<random>.<ext>` (owner: the organisation, or "platform" for the
 * standard list). Like course covers they are public and their addresses can't be guessed; a
 * learner's browser loads them from the platform, never from the shop. Files are never replaced,
 * so a kit version that names one keeps showing it.
 */
const MAX_BYTES = 5 * 1024 * 1024;

/** `ai`: made with AI; the name says so (`…/ai-…`), so every copy of it keeps the mark (ADR 0210). */
export async function storeMaterialPicture(
  store: ObjectStore,
  owner: string,
  bytes: Buffer,
  ai = false,
): Promise<string> {
  const kind = imageTypeOf(bytes);
  if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
  const picture = `${owner}/${ai ? "ai-" : ""}${randomBytes(12).toString("base64url")}.${kind.ext}`;
  await store.put(`material-pictures/${picture}`, bytes, { maxBytes: MAX_BYTES });
  return picture;
}

/** An uploaded picture: the raw body, at most 5 MB. */
export async function uploadedMaterialPicture(
  store: ObjectStore,
  owner: string,
  body: Readable,
  check?: { config: ContentCredentialsConfig; declaredAi: boolean },
): Promise<string> {
  let bytes: Buffer;
  try {
    bytes = await readAll(body, MAX_BYTES);
  } catch (err) {
    if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the image is larger than 5 MB");
    throw err;
  }
  // Made by a model? What the uploader says, and what the file itself carries (ADR 0317): the name keeps the answer.
  const checked = check ? await checkUpload(check.config, bytes, check.declaredAi) : { data: bytes, ai: false };
  return storeMaterialPicture(store, owner, checked.data, checked.ai);
}

/** A price as a page writes it ("12,99", "1.299,00", "12.99") in cents. */
export function priceCents(raw: string | null | undefined): number | null {
  if (!raw) return null;
  let s = raw.replace(/[^\d.,]/g, "");
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return s && Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) : null;
}

/** The first `"key": "value"` or `"key": 12.5` in a page's structured data (schema.org offers). */
const jsonLd = (html: string, key: string) =>
  new RegExp(`"${key}"\\s*:\\s*"?([^",}\\]]{1,40})`).exec(html)?.[1]?.trim() ?? null;

/**
 * Reads a shop's page once: its title, its picture (downloaded and kept here) and its price where
 * the page states one. When the site blocks the server's address, page and picture are read through
 * the platform's proxies if materials use them (ADR 0207). Pages that still refuse give what they give.
 */
export async function lookupMaterialLink(
  store: ObjectStore,
  owner: string,
  url: string,
  allowPrivate: boolean,
  proxy?: ProxyFallback,
): Promise<MaterialLinkFound> {
  const found: MaterialLinkFound = {
    url,
    site: new URL(url).hostname,
    title: null,
    picture: null,
    priceCents: null,
    currency: null,
  };
  const page = await fetchPage(url, allowPrivate, proxy);
  if (!page) return found;
  const html = page.html;
  const meta = (name: string) => metaContent(html, name);
  readPageDetails(found, html, page.url);
  const image = meta("og:image:secure_url") ?? meta("og:image") ?? meta("twitter:image") ?? meta("image");
  if (image) {
    try {
      // Named like the page's read: many picture hosts refuse a request that names no client.
      const read = await fetchLinked(
        new URL(image, page.url).toString(),
        { accept: "image/*", maxBytes: MAX_BYTES, timeoutMs: 10_000, allowPrivate },
        proxy,
      );
      if (read && imageTypeOf(read.page.body)) found.picture = await storeMaterialPicture(store, owner, read.page.body);
    } catch {
      // No picture then: the page's other details still help.
    }
  }
  return found;
}

/** Fills in the page's site name, title, price and currency from its meta tags or JSON-LD. */
function readPageDetails(found: MaterialLinkFound, html: string, pageUrl: string) {
  const meta = (name: string) => metaContent(html, name);
  found.site = (meta("og:site_name") ?? new URL(pageUrl).hostname).slice(0, 100);
  const title =
    meta("og:title") ?? /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
  found.title = title ? title.slice(0, 200) : null;
  found.priceCents = priceCents(
    meta("product:price:amount") ?? meta("og:price:amount") ?? meta("price") ?? jsonLd(html, "price"),
  );
  const currency =
    meta("product:price:currency") ??
    meta("og:price:currency") ??
    meta("pricecurrency") ??
    jsonLd(html, "priceCurrency");
  found.currency = currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toLowerCase() : null;
}

/** Image bodies arrive as streams; a context that has the parsers already keeps them. */
export function acceptPictures(app: FastifyInstance) {
  for (const type of IMAGE_TYPES.map((t) => t.type)) {
    if (!app.hasContentTypeParser(type))
      app.addContentTypeParser(
        type,
        (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
      );
  }
}

/** The organisation's side: trainers and administrators add pictures for kits and the catalog. */
export async function materialPictureRoutes(
  app: FastifyInstance,
  {
    store,
    allowPrivate,
    proxy,
    config,
  }: { store: ObjectStore; allowPrivate: boolean; proxy?: ProxyFallback; config: ContentCredentialsConfig },
) {
  const writers = { preHandler: [app.authenticate, requirePermission("teach", "manageOrg")] };
  acceptPictures(app);

  app.post("/v1/material-pictures", { ...writers, bodyLimit: MAX_BYTES + 1024 }, async (req, reply) =>
    reply.status(201).send({
      picture: await uploadedMaterialPicture(store, req.user.tid, req.body as Readable, {
        config,
        declaredAi: declaredAi(req.headers),
      }),
    }),
  );

  app.post("/v1/material-pictures/from-link", writers, async (req) => {
    const { url } = parseBody(MaterialLinkLookup, req.body);
    return { found: await lookupMaterialLink(store, req.user.tid, url, allowPrivate, proxy) };
  });

  /** Signed in only (ADR 0337), kept by the browser: a picture's address never changes what it shows. */
  app.get("/v1/material-pictures/*", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const m = MATERIAL_PICTURE.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`material-pictures/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", IMAGE_TYPES.find((t) => t.ext === m[2])!.type)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(stream);
  });
}
