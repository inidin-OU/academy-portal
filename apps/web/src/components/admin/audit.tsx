"use client";

/** Activity log (hash-chained audit trail). */
import { AuditList } from "@/components/security/audit-list";
import { Badge, Button, Card } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { AuditEntryView, AuditVerification } from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { PanelHeader, useFeedback } from "./common";

// ── Activity log (hash-chained audit trail) ───────────────────────────────

export function AuditPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [entries, setEntries] = useState<AuditEntryView[]>([]);
  const [more, setMore] = useState(false);
  const [verification, setVerification] = useState<AuditVerification | null>(null);

  const load = useCallback(
    (before?: number) =>
      run(async () => {
        const r = await api.audit(token, before);
        setEntries((prev) => (before ? [...prev, ...r.entries] : r.entries));
        setMore(r.entries.length === 50);
      }),
    [token, run],
  );
  useEffect(() => void load(), [load]);

  return (
    <Card className="space-y-4">
      <PanelHeader
        title={t("admin.log.title")}
        subtitle={t("admin.log.subtitle")}
        action={
          <Button
            variant="secondary"
            onClick={() => run(async () => setVerification((await api.verifyAudit(token)).verification))}
          >
            {t("admin.log.verify")}
          </Button>
        }
      />
      {verification && (
        <p data-testid="audit-verification" role="status" className="text-sm">
          {verification.valid ? (
            <>
              <Badge tone="green">✓</Badge> {t("admin.log.intact", { count: verification.entries })}
            </>
          ) : (
            <>
              <Badge tone="amber">!</Badge> {t("admin.log.tampered", { seq: verification.brokenAt ?? 0 })}
            </>
          )}
        </p>
      )}
      {view}
      <AuditList entries={entries} />
      {more && (
        <Button variant="ghost" onClick={() => load(entries.at(-1)?.seq)}>
          {t("admin.log.older")}
        </Button>
      )}
    </Card>
  );
}
