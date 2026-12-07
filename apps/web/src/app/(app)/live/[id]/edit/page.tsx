"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText } from "@/components/ui";
import { useMaterialMeta } from "@/components/live-materials";
import { PlanWizard, type PlanEdit } from "@/components/live-plan-wizard";

/** Changing a planned session with the same five steps as planning it. */
export default function EditLiveSessionPage() {
  const { id } = useParams<{ id: string }>();
  const { session: auth } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const meta = useMaterialMeta();
  const [edit, setEdit] = useState<PlanEdit | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) return;
    const live = api.live(auth.token, id);
    Promise.all([api.liveSummary(auth.token, id), api.manageLiveSession(auth.token, id), live.materials()]).then(
      ([{ session }, manage, { materials }]) =>
        session.status === "scheduled"
          ? setEdit({
              session,
              presenterIds: manage.presenters.map((p) => p.userId),
              materials: materials.map((m) => ({ kind: m.kind, id: m.id, title: m.title, meta: meta(m) })),
            })
          : setError(t("live.details.notEditable")),
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads the session once per account and id; meta and t only word the result, and reloading on a language change would reset the edit in progress
  }, [auth, id, errorText]);

  if (error) return <ErrorText error={error} />;
  if (!edit) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  return <PlanWizard edit={edit} />;
}
