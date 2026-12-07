"use client";

import { useEffect, useState } from "react";
import { LaunchShell, redeemLaunch, useRedirectAfterLaunch, CMI5_SESSION_KEY } from "@/components/launch";
import { API_URL } from "@/lib/api";
import { fragmentParams, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * A launch from a learning platform whose identity someone linked to their Academy account (ADR
 * 0429, point 8): it waits until the person answered "is this you?" in the Academy, then goes on as
 * them (yes) or as a guest (no, or no answer in five minutes).
 */
export default function LmsConfirmPage() {
  const { t } = useI18n();
  const { signIn } = useAuth();
  const go = useRedirectAfterLaunch();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const params = fragmentParams();
    const request = params.get("request") ?? "";
    const session = params.get("session");
    window.history.replaceState(null, "", window.location.pathname);
    if (!request) return setFailed(true);
    if (session) {
      try {
        sessionStorage.setItem(CMI5_SESSION_KEY, session);
      } catch {
        /* no storage: no exit button */
      }
    }
    let stop = false;
    const poll = async () => {
      while (!stop) {
        const res = await fetch(`${API_URL}/v1/lms/link-requests/${encodeURIComponent(request)}/status`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        }).catch(() => null);
        if (!res?.ok) return setFailed(true);
        const body = (await res.json()) as { state: string; ticket?: string; next?: string };
        if (body.ticket) {
          const signed = await redeemLaunch(body.ticket);
          if (!signed) return setFailed(true);
          signIn(signed);
          return go(body.next ?? null);
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    void poll();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on arrival: it reads and then clears the address fragment, so a rerun for a new signIn or go would find no request and show a failure
  }, []);
  return (
    <LaunchShell title={failed ? t("launch.courseFailed") : t("launch.lmsConfirmTitle")}>
      <p className="text-sm text-slate-600">{failed ? t("launch.incomplete") : t("launch.lmsConfirmHint")}</p>
    </LaunchShell>
  );
}
