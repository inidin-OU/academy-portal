"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { fragmentParams, sessionFromToken, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { API_URL } from "@/lib/api";
import type { AuthResponse } from "@academy/contracts";

/** Only same-origin app paths, never `//evil.example` or `/\evil.example` (a browser reads both as another host). */
export const safeNext = (next: string | null) =>
  next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/home";

export const CMI5_SESSION_KEY = "academy.cmi5Session";

/**
 * Landing page for a launch from an LMS: the API verified the launch and put a one-time ticket in
 * the URL fragment. Removes it from the address bar, redeems it once for the session,
 * signs in with that, then hands over to `onSession`.
 */
export function useLaunch(onSession: (session: AuthResponse, params: URLSearchParams) => void) {
  const { signIn } = useAuth();
  const { t } = useI18n();
  // Whether the launch was incomplete, translated when shown: the first effect can run before the
  // language's texts are loaded, and a stored text stayed English.
  const [incomplete, setIncomplete] = useState(false);
  useEffect(() => {
    const params = fragmentParams();
    const ticket = params.get("ticket") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      const session = ticket ? await redeemLaunch(ticket) : null;
      if (!session) {
        setIncomplete(true);
        return;
      }
      signIn(session);
      onSession(session, params);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per page load because the one-time ticket is consumed and removed from the address above; signIn and the callers' onSession only set state or navigate, so the first ones are as good as later ones.
  }, []);
  return incomplete ? t("launch.incomplete") : null;
}

export function LaunchShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg space-y-4 text-center">
        <AppName />
        <h1 className="text-lg font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function useRedirectAfterLaunch() {
  const router = useRouter();
  return (next: string | null) => router.replace(safeNext(next));
}

function AppName() {
  return <p className="text-2xl font-semibold tracking-tight text-brand-600">{useOperator().product}</p>;
}

/** A launch's one-time ticket redeemed for its session; null when it expired or was used. */
export async function redeemLaunch(ticket: string): Promise<AuthResponse | null> {
  const res = await fetch(`${API_URL}/v1/launch/redeem`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ticket }),
  }).catch(() => null);
  const token = res?.ok ? (((await res.json()) as { token?: string }).token ?? "") : "";
  return sessionFromToken(token);
}
