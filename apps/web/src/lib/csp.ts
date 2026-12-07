/**
 * The web app's Content Security Policy. Scripts run only from the app
 * itself or with this response's nonce, so markup that slips into a page (a `javascript:` link, an
 * injected `<script>`) doesn't run. Enforced unless ACADEMY_CSP=report-only (src/proxy.ts); what it
 * blocks is reported to /csp-report. The lab's web preview runs on the content host for this.
 *
 * The browser talks only to our own servers (ADR 0334): the page itself, the API cells, the media
 * server and the relay nodes, as the API names them (`connectUrls` of the portal context). No
 * provider: live conversations and real-time recognition go through the relay, providers' preview
 * pictures and sounds through the API's media proxy (LR4). Frames stay open: LTI tools, external
 * learning packages and the two-click video players are services an organisation chose.
 */
export function contentSecurityPolicy(nonce: string, dev: boolean, connect: readonly string[] = []): string {
  const anyHost = "https: http:";
  const own = ownSources(connect, dev);
  return [
    "default-src 'self'",
    // blob: for the live captions' audio worklet; wasm for the camera backgrounds. No other host
    // (no Termly either: its texts are stored and shown on the website, organisations' open at Termly
    // in a new tab, ADR 0314). Next's dev server evaluates its modules, so dev also allows eval.
    `script-src 'self' 'nonce-${nonce}' blob: 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Pictures and sounds from our servers only (the API serves files, covers, logos and the media
    // proxy); data: and blob: for what the page makes itself.
    ["img-src 'self' data: blob:", ...own].join(" "),
    ["media-src 'self' data: blob:", ...own].join(" "),
    "font-src 'self' data:",
    ["connect-src 'self'", ...connectSources(connect, dev)].join(" "),
    `frame-src 'self' ${anyHost}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https: http:",
    "report-uri /csp-report",
    // No frame-ancestors: the app runs framed in Teams and in LMS pages.
  ].join("; ");
}

/**
 * The video editor's policy (/editor, its own page; ADR 0334, LR5). Everything it loads, its program
 * files, codecs, models and fonts, comes from our host (scripts/build-editor.mjs); it talks to the API
 * only. Workers and codecs run from blob: addresses and WebAssembly; no eval, so OpenReel's keyframe
 * expressions stay off. No frames, no forms.
 */
export function editorContentSecurityPolicy(dev: boolean, connect: readonly string[] = []): string {
  const own = ownSources(connect, dev);
  return [
    "default-src 'self'",
    `script-src 'self' blob: 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob:", ...own].join(" "),
    ["media-src 'self' data: blob:", ...own].join(" "),
    "font-src 'self' data:",
    // blob: and data: for the codecs it fetches from object addresses it made itself.
    ["connect-src 'self' blob: data:", ...connectSources(connect, dev)].join(" "),
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "report-uri /csp-report",
  ].join("; ");
}

/** The http(s) sources of our servers (pictures and sounds), as connectSources reads them. */
function ownSources(urls: readonly string[], dev: boolean): string[] {
  return connectSources(urls, dev).filter((s) => s.startsWith("http"));
}

/**
 * Each of our servers as a source, for both its HTTP and its WebSocket scheme (the API answers
 * requests and carries the realtime gateway; LiveKit and the relay take WebSockets). Anything that
 * isn't an http(s) or ws(s) address is left out. In development also any port on this machine.
 */
export function connectSources(urls: readonly string[], dev = false): string[] {
  const out = new Set<string>();
  for (const raw of urls) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    const secure = url.protocol === "https:" || url.protocol === "wss:";
    if (!secure && url.protocol !== "http:" && url.protocol !== "ws:") continue;
    // Only scheme, host and port: no path, no wildcard, nothing a source list would read otherwise.
    if (!/^[a-z0-9.-]+$|^\[[0-9a-f:.]+\]$/i.test(url.hostname)) continue;
    const host = url.host.toLowerCase();
    out.add(`${secure ? "https" : "http"}://${host}`);
    out.add(`${secure ? "wss" : "ws"}://${host}`);
  }
  if (dev)
    for (const s of ["http://localhost:*", "ws://localhost:*", "http://127.0.0.1:*", "ws://127.0.0.1:*"]) out.add(s);
  return [...out];
}
