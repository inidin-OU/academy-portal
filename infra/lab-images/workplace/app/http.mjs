/*
 * A small router for the workplace's two servers (ADR 0549): JSON in and out, a body limit, errors as
 * { error } with the status the code chose.
 */

const MAX_BODY = 8 * 1024 * 1024;

export function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("the request is too large"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export async function readJson(req) {
  if (req.method === "GET" || req.method === "DELETE") return {};
  // JSON only: a plain form from another page can't send it, so no other site acts in the workplace.
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json"))
    throw Object.assign(new Error("send JSON"), { status: 415 });
  const raw = await readBody(req);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw Object.assign(new Error("the body isn't JSON"), { status: 400 });
  }
}

export function send(res, status, body, headers = {}) {
  if (Buffer.isBuffer(body) || typeof body === "string") {
    res.writeHead(status, { "cache-control": "no-store", ...headers });
    res.end(body);
    return;
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/** Routes as [method, pattern with :params, handler(ctx)]; a handler returns the JSON or sends itself. */
export function router(routes) {
  const compiled = routes.map(([method, pattern, handler]) => {
    const names = [];
    const re = new RegExp(
      `^${pattern.replace(/:(\w+)/g, (_, n) => {
        names.push(n);
        return "([^/]+)";
      })}$`,
    );
    return { method, re, names, handler };
  });
  return async (req, res) => {
    const url = new URL(req.url ?? "/", "http://workplace");
    try {
      for (const r of compiled) {
        const m = r.re.exec(url.pathname);
        if (!m || r.method !== req.method) continue;
        const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        const body = r.method === "GET" ? {} : await readJson(req);
        const out = await r.handler({ req, res, params, query: url.searchParams, body });
        if (!res.headersSent) send(res, 200, out ?? { ok: true });
        return;
      }
      send(res, 404, { error: "not found" });
    } catch (err) {
      const status = Number(err?.status) || 500;
      if (!res.headersSent) send(res, status, { error: err instanceof Error ? err.message : String(err) });
    }
  };
}
