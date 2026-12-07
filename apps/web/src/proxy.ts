import { NextResponse, type NextRequest } from "next/server";
import { connectUrls } from "@/lib/connect-proxy";
import { contentSecurityPolicy, editorContentSecurityPolicy } from "@/lib/csp";
import { MAINTENANCE_HEADER, lockedNow } from "@/lib/maintenance-proxy";

/**
 * Shows the maintenance page while a maintenance window is locked (ADR 0284), and gives every page a
 * fresh script nonce and its Content Security Policy (lib/csp.ts). Next reads the nonce from the
 * policy on the request and puts it on its own scripts. ACADEMY_CSP=report-only sends
 * it as a report only (to find out what a change would block, or as a way back if it blocks too much).
 */
export async function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  // Connections only to our own servers (ADR 0334): the API names them for this host.
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwarded === "https" || forwarded === "http" ? `${forwarded}:` : request.nextUrl.protocol;
  const dev = process.env.NODE_ENV === "development";
  const header =
    process.env.ACADEMY_CSP === "report-only" ? "content-security-policy-report-only" : "content-security-policy";
  // The video editor (public/editor, its own page) and its workers: its own policy, everything from
  // our host (ADR 0334, LR5). Its files are static; no nonce and no maintenance page there.
  if (isEditorPath(request.nextUrl.pathname)) {
    const response = NextResponse.next();
    response.headers.set(header, editorContentSecurityPolicy(dev, await connectUrls(protocol, host)));
    return response;
  }
  const policy = contentSecurityPolicy(nonce, dev, await connectUrls(protocol, host));
  const headers = new Headers(request.headers);
  headers.set(header, policy);
  // While a maintenance window locks the portal, every page is the maintenance page (ADR 0284). In its
  // test phase the pages show again: the API lets only the window's test accounts in.
  // The page itself comes from the rewrite in next.config.mjs, which this header sets off: a
  // NextResponse.rewrite here would go out to the server's own address as https and fail behind
  // nginx. A visitor's own header of that name never gets through (on the files the proxy leaves out
  // it would only show that visitor the maintenance page).
  headers.delete(MAINTENANCE_HEADER);
  if (request.nextUrl.pathname !== "/maintenance" && (await lockedNow())) headers.set(MAINTENANCE_HEADER, "locked");
  const response = NextResponse.next({ request: { headers } });
  // Next copies a proxy's response headers onto the request as well and looks for the nonce in
  // `content-security-policy` first, so no other policy may come from here (the two directives that
  // always hold are a meta tag in app/layout.tsx).
  response.headers.set(header, policy);
  return response;
}

/** The video editor's page and files (its workers get the policy from their own response). */
export const isEditorPath = (path: string) => path === "/editor" || path.startsWith("/editor/");

export const config = {
  // Pages only: not Next's own files, assets in public/ (anything with a file extension), or the
  // report endpoint. The video editor separately: its page and every file of it (its workers).
  matcher: [
    "/editor",
    "/editor/:path*",
    {
      source: "/((?!_next/static|_next/image|csp-report|editor|help/|brand/|mediapipe/|mermaid/|.*\\.[a-zA-Z0-9]+$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
