"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * After the platform moved to another domain (ADR 0501): the person's passkeys were all made for the
 * old address and they have no authenticator app. Browsers without WebAuthn related origins don't
 * accept those passkeys here, so they add a new passkey or the app (and its recovery codes) under
 * My account → Security. Administrators who must use two-step sign-in see it too.
 */
export function PasskeyMoveBanner() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [notice, setNotice] = useState(false);
  const token = session?.token;
  useEffect(() => {
    if (!token) return setNotice(false);
    api.passkeyMove(token).then(
      (r) => setNotice(r.notice),
      () => setNotice(false),
    );
  }, [token]);
  if (!notice) return null;
  return (
    <div
      role="status"
      className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
      data-testid="passkey-move-banner"
    >
      {t("account.passkeyMove")}{" "}
      <Link href="/account#security" className="font-semibold underline">
        {t("account.passkeyMoveSetUp")}
      </Link>
    </div>
  );
}
