"use client";
// The public page of an Open Badges 3.0 credential: what was earned, its check, and whose it is.
import { useParams } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import type { BadgeVerification } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { SiteFooter } from "@/components/brand";
import { LanguagePicker } from "@/components/language-picker";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText } from "@/components/ui";
import { checkElement, headElement, statusElement, type Credential } from "./_badge-parts";

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Public page of an Open Badges 3.0 credential: anyone with the link can see
 * what was earned and check the issuer's signature and revocation status.
 */
export default function BadgePage() {
  const { id } = useParams<{ id: string }>();
  const { t, date } = useI18n();
  const operator = useOperator();
  const errorText = useErrorText();
  const [data, setData] = useState<{ credential: Credential; jwt: string; verification: BadgeVerification } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [owner, setOwner] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  // The page is signed in (layout.tsx), so is its credential (ADR 0337).
  const token = useAuth().session?.token ?? null;

  // Worded when the answer comes, in the language loaded by then (it loads just after the page opens).
  const failed = useEffectEvent((e: unknown) =>
    setError(e instanceof ApiRequestError && e.status === 404 ? t("badges.notFound") : errorText(e)),
  );
  useEffect(() => {
    if (!token) return;
    api
      .badge(token, id)
      .then((r) => setData({ credential: r.credential as Credential, jwt: r.jwt, verification: r.verification }))
      .catch((e: unknown) => failed(e));
  }, [id, token]);

  async function checkRecipient() {
    const ident = data?.credential.credentialSubject?.identifier?.[0];
    if (!ident) return;
    setOwner(ident.identityHash === `sha256$${await sha256Hex(email.trim().toLowerCase() + ident.salt)}`);
  }

  const c = data?.credential;
  const v = data?.verification;
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
        <div className="mb-4 flex justify-end">
          <LanguagePicker compact />
        </div>
        <p className="mb-8 text-center text-2xl font-semibold tracking-tight text-brand-600">{operator.product}</p>
        <ErrorText error={error} />
        {!data && !error && <p className="text-center text-sm text-slate-500">{t("badges.loading")}</p>}
        {c && v && (
          <Card className="space-y-6">
            {headElement(t, date, c)}
            {statusElement(t, v)}
            {checkElement(t, { email, setEmail, owner, setOwner, checkRecipient })}
            <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(data.jwt);
                  setCopied(true);
                }}
              >
                {copied ? t("badges.copied") : t("badges.copy")}
              </Button>
              <p className="self-center text-xs text-slate-500">{t("badges.standard")}</p>
            </div>
          </Card>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
