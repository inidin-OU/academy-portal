"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TwoFactorRequirement } from "@academy/contracts";
import { api } from "@/lib/api";
import { hasDuty } from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { PasskeyMoveBanner } from "@/components/account/passkey-move";

/**
 * Administrators who must set up a second step: until when their rights keep working, or that
 * they rest until then (Platform → Settings → two-step sign-in for administrators). And everyone's
 * passkeys after a move to another domain (ADR 0501).
 */
export function TwoFactorBanner() {
  return (
    <>
      <AdminTwoFactorBanner />
      <PasskeyMoveBanner />
    </>
  );
}

function AdminTwoFactorBanner() {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const [req, setReq] = useState<TwoFactorRequirement | null>(null);
  const admin = !!session && hasDuty(session.user);
  const token = session?.token;
  useEffect(() => {
    if (!admin || !token) return setReq(null);
    api.twoFactorRequired(token).then(setReq, () => setReq(null));
  }, [admin, token]);
  if (!req?.deadline) return null;
  return (
    <div
      role="status"
      className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      data-testid="two-factor-banner"
    >
      {req.paused ? t("account.twoFactorPaused") : t("account.twoFactorDue", { date: date(req.deadline) })}{" "}
      <Link href="/account?twofactor=required#security" className="font-semibold underline">
        {t("account.twoFactorSetUp")}
      </Link>
    </div>
  );
}
