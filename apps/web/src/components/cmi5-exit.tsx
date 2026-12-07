"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";
import { CMI5_SESSION_KEY } from "@/components/launch";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { isWebAddress } from "@/lib/web-address";

/** The cmi5 session this tab runs for an LMS, if any, and a way to end it and go back there. */
export function useCmi5Exit(token: string) {
  const errorText = useErrorText();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    try {
      setSessionId(sessionStorage.getItem(CMI5_SESSION_KEY));
    } catch {
      /* storage blocked (private mode): no session to end */
    }
  }, []);

  async function exit() {
    if (!sessionId) return;
    setBusy(true);
    try {
      const { returnUrl } = await api.terminateCmi5(token, sessionId);
      sessionStorage.removeItem(CMI5_SESSION_KEY);
      // Back to the LMS when it named a web page; otherwise the session is over and the tab stays here.
      if (isWebAddress(returnUrl)) window.location.assign(returnUrl);
      else {
        setSessionId(null);
        setBusy(false);
      }
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
      // Already ended (another tab): nothing left to report, just leave.
      if ((e as { status?: number }).status === 409 || (e as { status?: number }).status === 404) {
        sessionStorage.removeItem(CMI5_SESSION_KEY);
        setSessionId(null);
      }
    }
  }

  return { active: sessionId !== null, busy, error, exit };
}

/** Shown while this tab runs a cmi5 assignable unit launched from an LMS: ends the session and returns there. */
export function Cmi5ExitBar({ token }: { token: string }) {
  const { t } = useI18n();
  const { active, busy, error, exit } = useCmi5Exit(token);
  if (!active) return null;

  return (
    <div className="border-b border-brand-100 bg-brand-50 dark:border-brand-700/40 dark:bg-brand-700/10">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 text-sm">
        <span>{t("launch.fromLms")}</span>
        {error && <span className="text-red-700 dark:text-red-400">{error}</span>}
        <Button className="ml-auto py-1" onClick={() => void exit()} disabled={busy}>
          {busy ? t("launch.exiting") : t("launch.exit")}
        </Button>
      </div>
    </div>
  );
}
