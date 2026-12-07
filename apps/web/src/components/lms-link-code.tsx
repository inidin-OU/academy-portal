"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * For a guest who has an Academy account (ADR 0429, point 8): a code to link this learning platform
 * to it under My account. No offer to make an account: the platform doesn't court guests.
 */
export function LmsLinkCode() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  return (
    <div className="space-y-2 text-sm" data-testid="lms-link-code">
      <p className="text-slate-600">{t("launch.lmsLinkHint")}</p>
      {code ? (
        <p>
          {t("launch.lmsLinkCode")} <span className="font-mono font-semibold tracking-wider">{code}</span>
        </p>
      ) : (
        <Button
          variant="secondary"
          onClick={() =>
            api.lmsLinkCode(session.token).then(
              (r) => setCode(r.code),
              (e) => setError(errorText(e)),
            )
          }
        >
          {t("launch.lmsLinkButton")}
        </Button>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}
