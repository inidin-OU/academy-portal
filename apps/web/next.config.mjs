/** @type {import('next').NextConfig} */
const nextConfig = {
  // @academy/contracts ships TypeScript source.
  transpilePackages: ["@academy/contracts", "@academy/connector-protocol"],
  reactStrictMode: true,
  // The dev server only serves its scripts to localhost unless told otherwise. To open `next dev`
  // from another machine (a server IP, a tunnel), list the hostnames: ALLOWED_DEV_ORIGINS=203.0.113.10
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  async rewrites() {
    return {
      // While a maintenance window locks the portal, proxy.ts marks the request and every page is the
      // maintenance page (ADR 0284). Here and not with NextResponse.rewrite: Next takes a rewrite from
      // the proxy for another origin whenever the page came in as https behind nginx and then fails
      // to fetch it from itself (a 500 instead of the page). This one stays inside the server.
      beforeFiles: [
        {
          source: "/:path((?!maintenance$|_next/).*)",
          has: [{ type: "header", key: "x-academy-maintenance", value: "locked" }],
          destination: "/maintenance",
        },
      ],
      // The video editor (Studio → Edit) is a separate app in public/editor (scripts/build-editor.mjs).
      afterFiles: [{ source: "/editor", destination: "/editor/index.html" }],
    };
  },
  // One redirects() only: a second key of the same name in this object silently replaces the first
  // (next-config.test.ts checks that every old route is still listed).
  async redirects() {
    return [
      // Presentations moved out of the Studio into a page of their own; material kits from Creative
      // Space to teaching (ADR 0191).
      { source: "/studio/presentations/:id", destination: "/presentations/:id", permanent: true },
      { source: "/creative/kits", destination: "/material-kits", permanent: true },
      // The routes have English names (ADR 0249). The German ones stay as permanent redirects: mails
      // already sent, Stripe and Termly settings and other sites link them, and the cancellation
      // button (§ 312k BGB) must keep working from every old link.
      { source: "/datenschutz", destination: "/privacy", permanent: true },
      { source: "/impressum", destination: "/imprint", permanent: true },
      { source: "/widerrufsbelehrung", destination: "/withdrawal", permanent: true },
      {
        source: "/kuendigen",
        has: [{ type: "query", key: "art", value: "widerruf" }],
        destination: "/cancel?type=withdrawal",
        permanent: true,
      },
      { source: "/kuendigen", destination: "/cancel", permanent: true },
    ];
  },
  async headers() {
    // It decodes and encodes video with threads (SharedArrayBuffer), which needs a cross-origin
    // isolated page; it talks to the API with CORS, which that allows.
    const isolated = [
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
    ];
    return [
      // The microphone (live rooms, captions, dictation) only for the portal's own pages, never for
      // frames of other origins: lab previews, SCORM and LTI content, embeds (ADR 0193).
      // Other sites learn at most our origin, never the page a person came from; content links send
      // nothing at all (no-referrer on each, ADR 0336).
      {
        source: "/:path*",
        headers: [
          { key: "Permissions-Policy", value: "microphone=(self)" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Global Privacy Control: the declaration that the site honours the signal, readable by any checker.
      {
        source: "/.well-known/gpc.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=86400" },
        ],
      },
      { source: "/editor", headers: isolated },
      { source: "/editor/:path*", headers: isolated },
    ];
  },
};

export default nextConfig;
