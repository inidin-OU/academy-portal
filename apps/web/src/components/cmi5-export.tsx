"use client";

import { useCallback, useEffect, useState } from "react";
import type { CourseDetail } from "@academy/contracts";
import { api, saveBlob, type Cmi5Export } from "@/lib/api";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { MoreText } from "@/components/more-text";

/** Packages a published course for any cmi5 LMS; each package can be revoked on its own. */
export function Cmi5ExportCard({ token, course }: { token: string; course: CourseDetail }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [exports, setExports] = useState<Cmi5Export[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.cmi5Exports(token, course.id).then(
      (r) => setExports(r.exports),
      (e) => setError(errorText(e)),
    );
  }, [token, course.id, errorText]);
  useEffect(load, [load]);
  const published = course.status === "published";

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-medium">{t("author.export.title")}</h2>
          <MoreText text={t("author.export.hint")} className="text-sm text-slate-500" />
          <p className="mt-1 text-xs text-slate-400">{t("author.export.format")}</p>
          {!published && <p className="mt-1 text-xs text-slate-500">{t("author.export.publishFirst")}</p>}
          {(course.branchPoints?.length ?? 0) > 0 && (
            <p className="mt-1 text-xs text-slate-500">{t("author.export.branchesNotNeeded")}</p>
          )}
        </div>
        <Button
          variant="secondary"
          disabled={busy || !published}
          title={!published ? t("author.export.publishFirst") : undefined}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              saveBlob(await api.exportCmi5(token, course.id), `${course.slug}-cmi5.zip`);
              load();
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? t("author.export.packaging") : t("author.export.download")}
        </Button>
      </div>
      <ErrorText error={error} />
      {exports.length > 0 && (
        <Fold
          title={t("author.export.packages")}
          count={exports.length}
          meta={t("author.export.activeCount", { count: exports.filter((x) => !x.revokedAt).length })}
          defaultOpen={exports.length <= 3}
        >
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800" data-testid="cmi5-exports">
            {exports.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span>{t("author.export.created", { date: dateTime(x.createdAt) })}</span>
                <span className="text-xs text-slate-500">{t("author.export.launches", { count: x.launches })}</span>
                {x.revokedAt ? (
                  <Badge tone="amber">{t("author.export.revoked")}</Badge>
                ) : (
                  <Button
                    variant="ghost"
                    className="ml-auto px-2 py-1"
                    onClick={async () =>
                      (await askConfirm(t("author.export.revokeConfirm"))) &&
                      api.revokeCmi5(token, x.id).then(load, (e) => setError(errorText(e)))
                    }
                  >
                    {t("author.export.revoke")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Card>
  );
}
