"use client";

import { useEffect, useState } from "react";
import type { AuthMethods } from "@academy/contracts";
import { Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * Whether the closed beta is on (ADR 0401), by the server's `betaMode` alone: the one source for the
 * code field of the sign-up pages and the "Beta" badge of the sign-in page. Unknown methods: off.
 */
export const betaCodeRequired = (methods: Pick<AuthMethods, "betaCode"> | null | undefined): boolean =>
  methods?.betaCode === true;

/** The sign-in page's badge: its label while the beta is on, else none. */
export const betaBadge = (methods: Pick<AuthMethods, "betaCode"> | null | undefined, label: string) =>
  betaCodeRequired(methods) ? label : undefined;

/** Whether signing up needs a beta code just now (the closed beta, ADR 0401). */
export function useBetaCodeRequired(): boolean {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    api.authMethods().then(
      (m) => setRequired(betaCodeRequired(m)),
      () => {},
    );
  }, []);
  return required;
}

/** The beta code a person got from the platform team; only shown during the closed beta. */
export function BetaCodeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n();
  return (
    <Field label={t("auth.beta.label")} hint={t("auth.beta.hint")}>
      <Input
        required
        maxLength={40}
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        placeholder="BETA-XXXX-XXXX-XXXX"
        autoComplete="off"
        spellCheck={false}
        data-testid="beta-code"
      />
    </Field>
  );
}
