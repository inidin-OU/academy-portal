import { describe, expect, it } from "vitest";
import { connectSources, contentSecurityPolicy, editorContentSecurityPolicy } from "./csp";

describe("content security policy", () => {
  it("lets scripts run only from the app or with the nonce, never inline or evaluated in production", () => {
    const policy = contentSecurityPolicy("abc123", false);
    const script = policy.split("; ").find((d) => d.startsWith("script-src "))!;
    expect(script).toContain("'nonce-abc123'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    // No scheme-wide sources for scripts: http: or https: would let any host's script in.
    expect(script).not.toMatch(/ (https?|data):( |$)/);
    // Nor any other host: no Termly script (its texts are stored, ADR 0314).
    expect(script).not.toContain("://");
    expect(policy).toContain("object-src 'none'");
    // Teams and LMS pages frame the app.
    expect(policy).not.toContain("frame-ancestors");
  });

  it("allows eval for Next's dev server only", () => {
    expect(contentSecurityPolicy("n", true)).toContain("'unsafe-eval'");
  });
});

describe("connections only to our own servers (ADR 0334)", () => {
  const ours = [
    "https://api.academy.example.com",
    "wss://rtc.academy.example.com",
    "wss://relay.academy.example.com",
    "wss://relay-2.academy.example.com",
  ];
  const connect = (policy: string) =>
    policy
      .split("; ")
      .find((d) => d.startsWith("connect-src "))!
      .split(" ")
      .slice(1);

  it("lists the API, the media server and the relay nodes, each for HTTP and WebSockets, and nothing else", () => {
    const sources = connect(contentSecurityPolicy("n", false, ours));
    expect(sources).toEqual([
      "'self'",
      "https://api.academy.example.com",
      "wss://api.academy.example.com",
      "https://rtc.academy.example.com",
      "wss://rtc.academy.example.com",
      "https://relay.academy.example.com",
      "wss://relay.academy.example.com",
      "https://relay-2.academy.example.com",
      "wss://relay-2.academy.example.com",
    ]);
    // No scheme-wide source any more: the browser can't reach a provider (OpenAI, Mistral, LiveAvatar) or any other host.
    for (const wide of ["https:", "http:", "wss:", "ws:", "*"]) expect(sources).not.toContain(wide);
    const policy = contentSecurityPolicy("n", false, ours);
    for (const provider of ["openai.com", "mistral.ai", "liveavatar.com", "heygen.com", "livekit.cloud"])
      expect(connect(policy).join(" ")).not.toContain(provider);
  });

  it("takes only scheme, host and port of an address, and leaves out anything else", () => {
    expect(
      connectSources([
        "https://api.example.com/v1/x?y",
        "http://10.0.0.5:4000",
        "ftp://files.example.com",
        "not a url",
        "https://*.example.com",
        "javascript:alert(1)",
      ]),
    ).toEqual(["https://api.example.com", "wss://api.example.com", "http://10.0.0.5:4000", "ws://10.0.0.5:4000"]);
    // Development: any port on this machine (Next's dev server, the API on 4000).
    expect(connectSources([], true)).toContain("ws://localhost:*");
    expect(connectSources([], false)).toEqual([]);
  });
});

describe("pictures, sounds and program files only from our own servers (ADR 0334, LR4, LR5)", () => {
  const ours = ["https://api.academy.example.com", "wss://relay.academy.example.com"];
  const directive = (policy: string, name: string) =>
    policy
      .split("; ")
      .find((d) => d.startsWith(`${name} `))!
      .split(" ")
      .slice(1);
  const providers = [
    "heygen",
    "synthesia",
    "liveavatar",
    "pexels",
    "pixabay",
    "jsdelivr",
    "unpkg",
    "googleapis",
    "gstatic",
    "esm.sh",
    "openreel",
    "huggingface",
  ];

  for (const [page, policy] of [
    ["portal pages", contentSecurityPolicy("n", false, ours)],
    ["the video editor", editorContentSecurityPolicy(false, ours)],
  ] as const) {
    it(`lists no provider and no wide source for pictures, sounds, scripts, styles and fonts on ${page}`, () => {
      for (const name of ["img-src", "media-src", "script-src", "style-src", "font-src"]) {
        const sources = directive(policy, name);
        for (const wide of ["https:", "http:", "*"]) expect(sources, name).not.toContain(wide);
        for (const p of providers) expect(sources.join(" "), name).not.toContain(p);
      }
      expect(directive(policy, "img-src")).toEqual([
        "'self'",
        "data:",
        "blob:",
        "https://api.academy.example.com",
        "https://relay.academy.example.com",
      ]);
      expect(directive(policy, "media-src")).toEqual([
        "'self'",
        "data:",
        "blob:",
        "https://api.academy.example.com",
        "https://relay.academy.example.com",
      ]);
      expect(directive(policy, "font-src")).toEqual(["'self'", "data:"]);
    });
  }

  it("lets the editor talk to the API only, with no eval, no frames and no forms", () => {
    const policy = editorContentSecurityPolicy(false, ours);
    expect(directive(policy, "connect-src")).toEqual([
      "'self'",
      "blob:",
      "data:",
      "https://api.academy.example.com",
      "wss://api.academy.example.com",
      "https://relay.academy.example.com",
      "wss://relay.academy.example.com",
    ]);
    expect(directive(policy, "script-src")).toEqual(["'self'", "blob:", "'wasm-unsafe-eval'"]);
    expect(policy).toContain("frame-src 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("object-src 'none'");
  });
});
