import { Readable } from "node:stream";
import { AwsClient } from "aws4fetch";
import { ConnectorError, type BrowseResult, type SettingValues } from "@academy/connector-protocol";
import {
  defineConnector,
  extensionOf,
  pathFilter,
  reachFetch,
  type Change,
  type Connector,
  type Reach,
} from "@academy/connector-sdk";
import manifest from "../manifest.json" with { type: "json" };

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  md: "text/markdown",
  txt: "text/plain",
  html: "text/html",
  htm: "text/html",
};

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decode(m[1]!) : null;
};
const blocks = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[1]!);

/** "a/b" → "a/b/", "" → "" */
const asPrefix = (p: unknown) => {
  const s = String(p ?? "").replace(/^\/+/, "");
  return s && !s.endsWith("/") ? `${s}/` : s;
};

/**
 * Amazon S3 and compatible stores (ADR 0016). Lists a bucket below a prefix (all of it each run;
 * the SDK finds what is gone), reads objects. Signs requests with SigV4 (aws4fetch).
 */
export function createS3(opts: { reach?: Reach } = {}): Connector {
  const reach: Reach = opts.reach ?? { publicOnly: false };

  function client(settings: SettingValues) {
    return new AwsClient({
      accessKeyId: String(settings.accessKeyId ?? ""),
      secretAccessKey: String(settings.secretAccessKey ?? ""),
      region: String(settings.region ?? "eu-central-1"),
      service: "s3",
    });
  }

  function objectUrl(settings: SettingValues, bucket: string, key = "", query = ""): string {
    const region = String(settings.region ?? "eu-central-1");
    const endpoint = String(settings.endpoint ?? "").replace(/\/$/, "");
    const path = key.split("/").map(encodeURIComponent).join("/");
    const q = query ? `?${query}` : "";
    if (!endpoint) {
      return settings.pathStyle || !bucket
        ? `https://s3.${region}.amazonaws.com/${bucket}${bucket ? "/" : ""}${path}${q}`
        : `https://${bucket}.s3.${region}.amazonaws.com/${path}${q}`;
    }
    if (settings.pathStyle || !bucket) return `${endpoint}/${bucket}${bucket ? "/" : ""}${path}${q}`;
    const u = new URL(endpoint);
    return `${u.protocol}//${bucket ? `${bucket}.` : ""}${u.host}/${path}${q}`;
  }

  async function call(settings: SettingValues, url: string): Promise<Response> {
    const signed = await client(settings).sign(url, { method: "GET" });
    const res = await reachFetch(
      signed.url,
      { method: "GET", headers: Object.fromEntries(signed.headers), signal: AbortSignal.timeout(120_000) },
      reach,
    );
    if (res.status === 403 || res.status === 401) {
      const code = tag(await res.text(), "Code") ?? String(res.status);
      throw new ConnectorError("source_denied", `the store refused access (${code})`);
    }
    if (res.status === 404) throw new ConnectorError("source_unreachable", "bucket or object not found");
    if (!res.ok) throw new ConnectorError("source_unreachable", `the store answered ${res.status}`);
    return res;
  }

  async function list(
    settings: SettingValues,
    bucket: string,
    prefix: string,
    delimiter: string | null,
    token: string | null,
  ) {
    const params = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000" });
    if (delimiter) params.set("delimiter", delimiter);
    if (token) params.set("continuation-token", token);
    const xml = await (await call(settings, objectUrl(settings, bucket, "", params.toString()))).text();
    return {
      objects: blocks(xml, "Contents").map((c) => ({
        key: tag(c, "Key")!,
        size: Number(tag(c, "Size") ?? 0),
        modified: tag(c, "LastModified"),
        etag: (tag(c, "ETag") ?? "").replace(/"/g, ""),
      })),
      folders: blocks(xml, "CommonPrefixes").map((c) => tag(c, "Prefix")!),
      next: tag(xml, "IsTruncated") === "true" ? tag(xml, "NextContinuationToken") : null,
    };
  }

  return defineConnector({
    manifest,

    async test(settings) {
      try {
        await call(settings, objectUrl(settings, "", ""));
      } catch (err) {
        // Listing buckets needs a right the key may lack on purpose: only a refused key fails the test.
        if (
          !(err instanceof ConnectorError) ||
          err.code !== "source_denied" ||
          /InvalidAccessKeyId|SignatureDoesNotMatch|InvalidToken|40[13]\)/.test(err.message)
        )
          throw err;
      }
      return { account: `${String(settings.endpoint || "Amazon S3")} · ${String(settings.accessKeyId)}` };
    },

    async browse(settings, sourceSettings, _field, path): Promise<BrowseResult> {
      const bucket = String(sourceSettings.bucket ?? "");
      if (!bucket) throw new ConnectorError("settings_invalid", "give the bucket first");
      const { folders } = await list(settings, bucket, asPrefix(path), "/", null);
      return {
        path,
        entries: folders.map((f) => ({
          name: f.slice(asPrefix(path).length).replace(/\/$/, ""),
          path: f.replace(/\/$/, ""),
          kind: "folder" as const,
          hasChildren: true,
        })),
      };
    },

    async *changes(ctx): AsyncGenerator<Change, string | null, void> {
      const bucket = String(ctx.sourceSettings.bucket);
      const prefix = asPrefix(ctx.sourceSettings.prefix);
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      let token: string | null = null;
      do {
        const page = await list(ctx.settings, bucket, prefix, null, token);
        for (const o of page.objects) {
          if (o.key.endsWith("/") || !keep(o.key.slice(prefix.length))) continue;
          const name = o.key.split("/").pop()!;
          yield {
            type: "upsert",
            item: {
              externalId: o.key,
              path: `/${o.key}`,
              title: name,
              link: `s3://${bucket}/${o.key}`,
              mime: MIME[extensionOf(name)] ?? null,
              size: o.size,
              modifiedAt: o.modified,
              etag: o.etag || `${o.size}-${o.modified}`,
            },
          };
        }
        token = page.next;
      } while (token);
      return null;
    },

    async read(ctx, externalId) {
      const bucket = String(ctx.sourceSettings.bucket);
      if (!externalId.startsWith(asPrefix(ctx.sourceSettings.prefix)))
        throw new ConnectorError("path_outside_root", "that object isn't in this source");
      const res = await call(ctx.settings, objectUrl(ctx.settings, bucket, externalId));
      const name = externalId.split("/").pop()!;
      return {
        stream: Readable.fromWeb(res.body as never),
        name,
        mime: res.headers.get("content-type") ?? MIME[extensionOf(name)] ?? null,
        size: Number(res.headers.get("content-length")) || null,
      };
    },
  });
}

export const s3 = createS3();
