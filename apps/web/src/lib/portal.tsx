"use client";
import { createContext, useContext, useEffect, useState, useRef, type ReactNode, type CSSProperties } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { brandPalette, type OperatorView, type PortalBrand, type PortalContext } from "@academy/contracts";
import { useAuth } from "./auth";
import { api } from "./api";
/** Who runs this Academy before the API has said (ADR 0269): neutral, nothing set. */
export const NO_OPERATOR: OperatorView = {
  configured: false,
  mode: "saas",
  product: "Academy",
  description: null,
  company: null,
  address: [],
  registrationNumber: null,
  vatNumber: null,
  email: null,
  phone: null,
  websiteUrl: null,
  websiteLabel: null,
  logo: null,
};
const Portal = createContext<{ context: PortalContext; brand: PortalBrand | null }>({
  context: { custom: false, branding: null, apiUrl: "", webUrl: "", contentUrl: null, operator: NO_OPERATOR },
  brand: null,
});
export const usePortal = () => useContext(Portal);
/** Who runs this Academy (ADR 0269): its name, company, contact and logo, from the API. */
export const useOperator = () => useContext(Portal).context.operator ?? NO_OPERATOR;
/** The organisation's look as CSS variables on the portal's wrapper (ADR 0403); nothing while it is off. */
export const brandStyle = (b: PortalBrand | null): CSSProperties => brandPalette(b) as CSSProperties;
const key = "academy.portal.return";
const verifierKey = "academy.portal.verifier";
function b64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
export async function beginPortalLogin(context: PortalContext, next = "/home") {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(verifierKey, verifier);
  const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const url = new URL("/login", context.webUrl);
  url.searchParams.set("portal", location.hostname);
  url.searchParams.set("challenge", challenge);
  url.searchParams.set("org", context.branding!.slug);
  url.searchParams.set("add", "1");
  // Returning to a path is local to the requesting browser, never supplied to the redirect API.
  sessionStorage.setItem(
    "academy.portal.next",
    next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/home",
  );
  location.assign(url.href);
}
export function PortalProvider({ context, children }: { context: PortalContext; children: ReactNode }) {
  const { session, ready } = useAuth();
  const path = usePathname();
  const search = useSearchParams();
  const handoffStarted = useRef<string | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; brand: PortalBrand | null } | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((r) => r + 1);
    window.addEventListener("academy-branding", refresh);
    return () => window.removeEventListener("academy-branding", refresh);
  }, []);
  const publicSlug = path.match(/^\/o\/([^/]+)/)?.[1] ?? (path === "/login" ? search.get("org") : null);
  const lookup = context.custom ? context.branding!.tenantId : (publicSlug ?? session?.user.tenantId ?? "");
  const active = loaded?.key === lookup ? loaded.brand : context.custom ? context.branding : null;
  const customSlug = context.custom ? context.branding!.slug : null;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const slug = customSlug ?? publicSlug;
    const query = slug
      ? api.portal.publicBrand(slug)
      : session?.user.tenantId
        ? api.portal.mine(session.token)
        : Promise.resolve({ branding: null });
    query.then(
      (r) => {
        if (live) setLoaded({ key: lookup, brand: r.branding });
      },
      () => {
        if (live) setLoaded({ key: lookup, brand: null });
      },
    );
    return () => {
      live = false;
    };
  }, [customSlug, ready, session, publicSlug, lookup, path, revision]);
  useEffect(() => {
    document.title = active?.enabled ? active.title : context.operator.product;
  }, [active, context.operator.product]);
  useEffect(() => {
    if (context.custom) return;
    const params = new URLSearchParams(location.search);
    const hostname = params.get("portal"),
      challenge = params.get("challenge");
    if (path === "/login" && hostname && challenge) {
      sessionStorage.setItem(key, JSON.stringify({ hostname, challenge, at: Date.now() }));
      // Remove the handoff target from the URL after remembering it on this origin.
      params.delete("portal");
      params.delete("challenge");
      history.replaceState(null, "", location.pathname + "?" + params.toString());
    }
    if (!ready || !session?.user.tenantId) return;
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const attempt = raw + session.token;
    if (handoffStarted.current === attempt) return;
    handoffStarted.current = attempt;
    let target: { hostname: string; challenge: string; at: number };
    try {
      target = JSON.parse(raw);
    } catch {
      return;
    }
    if (Date.now() - target.at > 10 * 60_000) {
      sessionStorage.removeItem(key);
      return;
    }
    void api.portal.handoff(session.token, { hostname: target.hostname, challenge: target.challenge }).then(
      (r) => {
        sessionStorage.removeItem(key);
        location.assign(r.url);
      },
      () => {},
    );
  }, [context.custom, path, ready, session]);
  // Scope the complete portal, including menus and dialogs rendered inside it.
  return (
    <Portal.Provider value={{ context, brand: active }}>
      <div style={brandStyle(active)} className="portal-look min-h-screen">
        {children}
      </div>
    </Portal.Provider>
  );
}
export { verifierKey };
