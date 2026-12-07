"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AuthCard, Notice } from "@/components/auth-card";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { fragmentParams } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Opened from the email after asking to delete one's account: takes the deletion back within 48 hours. */
export default function KeepAccountPage() {
  const { t } = useI18n();
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  // Once: in development React runs effects twice, and the link works only once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = fragmentParams().get("token") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setState("failed");
      return;
    }
    api.cancelAccountDeletion(token).then(
      () => setState("done"),
      () => setState("failed"),
    );
  }, []);

  return (
    <AuthCard
      title={t("account.deletionCancel.title")}
      footer={
        <Link href="/login" className="text-brand-600 hover:underline">
          {t("account.deletionCancel.signIn")}
        </Link>
      }
    >
      {state === "working" && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t("account.deletionCancel.working")}</p>
      )}
      {state === "done" && <Notice>{t("account.deletionCancel.done")}</Notice>}
      {state === "failed" && <ErrorText error={t("account.deletionCancel.failed")} />}
    </AuthCard>
  );
}
