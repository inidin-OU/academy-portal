"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";

/**
 * Who reads the management handbook (ADR 0274): whoever has a management screen of their own, so
 * administrators, HR and accounting, and team leads for "My team" (else HR,
 * accounting and team leads are sent to pages the help doesn't load and land on "Help for learners").
 */
export const hasManagementDuty = (user: Parameters<typeof can>[0]) =>
  can(user, "manageOrg") || can(user, "manageHr") || can(user, "manageFinance");

const leads = new Map<string, Promise<boolean>>();

/**
 * Whether the signed-in person leads a team (the "My team" screen); asked once per session. A
 * session without an organisation (a platform account) or a free learner's has no team to lead:
 * not asked, as the sidebar doesn't (the API answers those with 403, a console error per page).
 */
export function useLeadsTeam(): boolean {
  const { session } = useAuth();
  const token = session && session.kind !== "account" && session.kind !== "learner" ? session.token : undefined;
  const [answer, setAnswer] = useState<{ token: string; leads: boolean } | null>(null);
  useEffect(() => {
    if (!token) return;
    let gone = false;
    let asked = leads.get(token);
    if (!asked) {
      asked = api.management.enabled(token).then(
        (r) => r.enabled,
        () => false,
      );
      leads.set(token, asked);
    }
    void asked.then((v) => !gone && setAnswer({ token, leads: v }));
    return () => {
      gone = true;
    };
  }, [token]);
  return !!token && answer?.token === token && answer.leads;
}

/** Whether the management handbook is the person's: a management duty or a team to lead. */
export function useManages(): boolean {
  const { session } = useAuth();
  const leadsTeam = useLeadsTeam();
  return hasManagementDuty(session?.user) || leadsTeam;
}
