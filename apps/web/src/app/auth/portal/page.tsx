"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, sessionFromToken, fragmentParams } from "@/lib/auth";
import { api } from "@/lib/api";
import { usePortal, verifierKey } from "@/lib/portal";
import { isSessionHandle } from "@/lib/session-slot";
import { AuthCard } from "@/components/auth-card";
import { useI18n } from "@/lib/i18n";
export default function PortalCallback() {
  const { signIn } = useAuth();
  const { context } = usePortal();
  const { t } = useI18n();
  const router = useRouter();
  const once = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const ticket = fragmentParams().get("ticket"),
      verifier = sessionStorage.getItem(verifierKey);
    history.replaceState(null, "", location.pathname);
    sessionStorage.removeItem(verifierKey);
    if (!context.custom || !ticket || !verifier) {
      setFailed(true);
      return;
    }
    void api.portal
      .redeem({ ticket, verifier })
      .then(async (r) => {
        // On the portal's own domain the API answers with the handle of a first-party cookie (ADR 0371);
        // the organisation is then read from the account, not from the token.
        const handle = isSessionHandle(r.token);
        const session = handle ? null : sessionFromToken(r.token);
        if (!handle && !session) throw new Error("wrong portal");
        const account = await api.account(r.token);
        if (
          account.user.tenantId !== context.branding?.tenantId ||
          (session && session.user.tenantId !== account.user.tenantId)
        )
          throw new Error("wrong portal");
        signIn({
          token: r.token,
          user: account.user,
          ...(handle ? { sessionAccount: r.sessionAccount ?? null, sessionExpiresAt: r.sessionExpiresAt } : {}),
        });
        const next = sessionStorage.getItem("academy.portal.next") ?? "/home";
        sessionStorage.removeItem("academy.portal.next");
        router.replace(next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/home");
      })
      .catch(() => setFailed(true));
  }, [context, signIn, router]);
  return (
    <AuthCard title={t("auth.callback.signingIn")}>
      {failed ? <a href="/login">{t("branding.retryLogin")}</a> : t("common.loading")}
    </AuthCard>
  );
}
