"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { rolesOf, type AuthResponse } from "@academy/contracts";
import { API_URL } from "./api-base";
import { SESSION_ENDED } from "./api";
import { followMediaSession } from "./media-session";
import { isSessionHandle, sessionHeaders, setUsedSlots, slotOfHandle } from "./session-slot";

type Session = AuthResponse;

interface AuthState {
  session: Session | null;
  /** False until the stored session has been read on the client. */
  ready: boolean;
  /** Signs in; a different account than the current one keeps the current one signed in beside it. */
  signIn(session: Session): void;
  /** Signs the current account out; another account signed in on this device takes its place. */
  signOut(): void;
  /**
   * Other accounts signed in on this device (ADR 0023: an email can have an account per
   * organisation and one on the platform, each signed in on its own; the server doesn't link them).
   */
  others: Session[];
  /** Makes another signed-in account the current one. */
  switchTo(session: Session): void;
  /** Forgets another account whose session ended. */
  forget(session: Session): void;
}

const STORAGE_KEY = "academy.session";
const OTHERS_KEY = "academy.sessions";
/** Accounts kept signed in side by side on one device. */
const MAX_OTHERS = 5;
const AuthContext = createContext<AuthState | null>(null);

function claims(token: string): { exp?: number; acc?: string; sub?: string; lms?: { course?: string; picker?: true } } {
  try {
    return JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
      exp?: number;
      acc?: string;
      sub?: string;
    };
  } catch {
    return {};
  }
}

/** Whether a session is over: a cookie's handle by the end the API named, a token by its own. */
function expired(s: Session): boolean {
  if (isSessionHandle(s.token)) return !s.sessionExpiresAt || Date.parse(s.sessionExpiresAt) < Date.now();
  const c = claims(s.token);
  return !c.sub || (c.exp !== undefined && c.exp * 1000 < Date.now());
}

/** The accounts behind the handles of this device's sessions (a handle says nothing itself). */
const handleAccounts = new Map<string, string | null>();

/** The account a session belongs to (LMS launches have none: their membership stands in). */
const accountOf = (s: Session) => (isSessionHandle(s.token) ? s.sessionAccount : claims(s.token).acc) ?? s.user.id;

/** The person's account behind a session's token or handle; none for people an LMS created. */
export const tokenAccount = (token: string): string | null =>
  isSessionHandle(token) ? (handleAccounts.get(token) ?? null) : (claims(token).acc ?? null);

/**
 * Puts a token the web app holds into a cookie (ADR 0371): a session kept from before, or one an
 * LMS launch handed over in the address. The answer is the session with a handle in its place.
 */
async function intoCookie(s: Session): Promise<Session | null> {
  try {
    const res = await fetch(`${API_URL}/v1/auth/cookie-session`, {
      method: "POST",
      credentials: "include",
      headers: sessionHeaders(s.token),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Pick<Session, "token" | "sessionAccount" | "sessionExpiresAt" | "sessionLms">;
    return isSessionHandle(body.token) ? { ...s, ...body } : null;
  } catch {
    return null;
  }
}

/** Signing out of one account on this device: the API clears its cookie. */
function clearCookie(s: Session): void {
  const slot = slotOfHandle(s.token);
  if (slot === null) return;
  void fetch(`${API_URL}/v1/auth/cookie-session/${slot}`, {
    method: "DELETE",
    credentials: "include",
    headers: sessionHeaders(s.token),
  }).catch(() => {});
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null || (Array.isArray(value) && value.length === 0)) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

/**
 * The signed-in accounts of this device. The session tokens are httpOnly cookies on the API host
 * (ADR 0371); what is kept here, also in localStorage, is only their handles with the person's name
 * and roles. A token that still turns up (kept from before, handed over by an LMS) is put into a
 * cookie at once and never written down.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ current: Session | null; others: Session[] }>({ current: null, others: [] });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = read<Session>(STORAGE_KEY);
    const others = (read<Session[]>(OTHERS_KEY) ?? []).filter((s) => !expired(s));
    setState({ current: stored && !expired(stored) ? stored : null, others });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const all = [state.current, ...state.others].filter((s): s is Session => !!s);
    setUsedSlots(all.map((s) => slotOfHandle(s.token)).filter((n): n is number => n !== null));
    for (const s of all) if (isSessionHandle(s.token)) handleAccounts.set(s.token, s.sessionAccount ?? null);
    // Only handles are written down; a token is on its way into a cookie (below).
    const kept = (s: Session | null) => (s && isSessionHandle(s.token) ? s : null);
    write(STORAGE_KEY, kept(state.current));
    write(
      OTHERS_KEY,
      state.others.filter((s) => isSessionHandle(s.token)),
    );
  }, [ready, state]);

  // A token the app still holds goes into a cookie; the handle takes its place.
  useEffect(() => {
    if (!ready) return;
    for (const s of [state.current, ...state.others]) {
      if (!s || isSessionHandle(s.token)) continue;
      const token = s.token;
      void intoCookie(s).then((moved) =>
        setState(({ current, others }) => {
          const swap = (x: Session) => (x.token === token ? moved : x);
          const now = current ? swap(current) : null;
          const rest = others.map(swap).filter((x): x is Session => !!x);
          // Not moved (the token was no longer valid): the session is over.
          return now || !current || current.token !== token
            ? { current: now ?? current, others: rest }
            : { current: rest[0] ?? null, others: rest.slice(1) };
        }),
      );
    }
  }, [ready, state]);

  // The media cookie follows the current session (ADR 0337): opened at sign-in, renewed, closed at sign-out.
  const currentToken = state.current?.token ?? null;
  useEffect(() => (ready ? followMediaSession(currentToken) : undefined), [ready, currentToken]);

  const signIn = useCallback((s: Session) => {
    setState(({ current, others }) => {
      const rest = others.filter((x) => accountOf(x) !== accountOf(s));
      // Another account: the current one stays signed in beside it.
      if (current && accountOf(current) !== accountOf(s))
        return {
          current: s,
          others: [current, ...rest.filter((x) => accountOf(x) !== accountOf(current))].slice(0, MAX_OTHERS),
        };
      // The same account anew (another organisation, fresh roles): the old session's cookie goes.
      if (current && current.token !== s.token) clearCookie(current);
      return { current: s, others: rest };
    });
  }, []);

  const signOut = useCallback(
    () =>
      setState(({ current, others }) => {
        if (current) clearCookie(current);
        return { current: others[0] ?? null, others: others.slice(1) };
      }),
    [],
  );

  // A session the API turned away is over: the next sign-in brings the person's current roles.
  useEffect(() => {
    const ended = (e: Event) => {
      const token = (e as CustomEvent<string>).detail;
      setState(({ current, others }) =>
        current?.token === token
          ? { current: others[0] ?? null, others: others.slice(1) }
          : { current, others: others.filter((x) => x.token !== token) },
      );
    };
    window.addEventListener(SESSION_ENDED, ended);
    return () => window.removeEventListener(SESSION_ENDED, ended);
  }, []);

  const forget = useCallback(
    (s: Session) =>
      setState(({ current, others }) => {
        clearCookie(s);
        return { current, others: others.filter((x) => accountOf(x) !== accountOf(s)) };
      }),
    [],
  );

  const value = useMemo(
    () => ({ session: state.current, others: state.others, ready, signIn, signOut, switchTo: signIn, forget }),
    [state, ready, signIn, signOut, forget],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** What the signed-in person may do: `can(session?.user, "teach")` (see packages/contracts/src/permissions.ts). */
export { can, isStaff, seesCompliance } from "@academy/contracts";

/** Builds a session from a bare token handed over by an LMS launch (LTI, cmi5). */
export function sessionFromToken(token: string): Session | null {
  try {
    const bytes = Uint8Array.from(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    );
    const p = JSON.parse(new TextDecoder().decode(bytes)) as {
      sub: string;
      tid: string;
      roles?: Session["user"]["roles"];
      name: string;
      email: string;
    };
    return { token, user: { id: p.sub, tenantId: p.tid, roles: [...rolesOf(p)], name: p.name, email: p.email } };
  } catch {
    return null;
  }
}

/** Reads `#a=1&b=2` fragment parameters (tokens travel in the fragment so they never reach server logs). */
export function fragmentParams(): URLSearchParams {
  return new URLSearchParams(typeof window === "undefined" ? "" : window.location.hash.slice(1));
}

/**
 * The scope of a session from a foreign LMS: the course it opens, or only the
 * course picker; null for every other session. A cookie session says it in `sessionLms`.
 */
export function lmsOf(s: Session): { course?: string; picker?: true } | null {
  if (isSessionHandle(s.token)) return s.sessionLms ?? null;
  try {
    return claims(s.token).lms ?? null;
  } catch {
    return null;
  }
}
