"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Card } from "./ui";

export function EvaluationInvitationsCard({ token }: { token: string }) {
  const { t } = useI18n();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    setCount(0);
    void api.evaluations
      .mine(token)
      .then((r) => {
        if (active) setCount(r.invitations.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);
  return count ? (
    <Card>
      <Link className="font-semibold text-brand-600 hover:underline" href="/evaluations">
        {t("evaluations.pending", { count })}
      </Link>
    </Card>
  ) : null;
}
