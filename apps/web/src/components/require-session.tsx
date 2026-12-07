"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Every page of the portal needs a session (ADR 0282): without one it sends to the sign-in and
 * comes back here afterwards. Shows nothing until the session is known.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready && !session)
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [ready, session, router]);
  return ready && session ? <>{children}</> : null;
}

/** A page that only sends on: to the website's address for it (legal texts live there, ADR 0282). */
export function ToSite({ path }: { path: string }) {
  useEffect(() => {
    void import("@/lib/site-url").then(({ siteUrl }) => window.location.replace(siteUrl(path)));
  }, [path]);
  return null;
}
