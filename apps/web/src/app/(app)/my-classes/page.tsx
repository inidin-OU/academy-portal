"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { MyClassSummary, OpenClass } from "@academy/contracts";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { TabBar, useTab } from "@/components/tabs";
import { usePrivacyNotice } from "@/lib/privacy-notices";

/** The page's parts (#mine, #open). */
const PARTS = ["mine", "open"] as const;

function MyClassCard({ c }: { c: MyClassSummary }) {
  const { t } = useI18n();
  return (
    <li>
      <Link
        href={`/my-classes/${c.id}`}
        className="block h-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-400 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 font-semibold break-words text-brand-600">{c.name}</h2>
          {c.myRole === "teacher" && <Badge tone="brand">{t("portal.classes.youTeach")}</Badge>}
        </div>
        {c.description && <p className="mt-1 line-clamp-2 text-sm break-words text-slate-500">{c.description}</p>}
        {c.teachers.length > 0 && (
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            {t("portal.classes.teachers", { names: c.teachers.join(", ") })}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">
          {t("portal.classes.learnerCount", { count: c.learners })} ·{" "}
          {t("portal.classes.courseCount", { count: c.courses })}
        </p>
      </Link>
      {c.creativeSpaceId && (
        <Link href={`/creative/${c.creativeSpaceId}`} className="mt-2 inline-block text-sm font-medium text-brand-600">
          {t("portal.classes.creative")} →
        </Link>
      )}
    </li>
  );
}

/** A public class to join; a free learner sees, before joining, what the organisation receives (ADR 0312). */
function OpenClassCard({
  c,
  shownTo,
  busy,
  onJoin,
}: {
  c: OpenClass;
  shownTo: { slug: string } | null;
  busy: boolean;
  onJoin: () => void;
}) {
  const { t } = useI18n();
  return (
    <li>
      <Card className="h-full space-y-2">
        <h3 className="font-semibold break-words">{c.name}</h3>
        {c.description && <p className="line-clamp-3 text-sm break-words text-slate-500">{c.description}</p>}
        {c.teachers.length > 0 && (
          <p className="text-sm">{t("portal.classes.teachers", { names: c.teachers.join(", ") })}</p>
        )}
        <p className="text-xs text-slate-500">{t("portal.classes.learnerCount", { count: c.learners })}</p>
        {!c.courseTitle && shownTo && <OrganisationDataNotice slug={shownTo.slug} of={{ class: c.id }} />}
        {c.courseTitle ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t("portal.classes.viaCourse", { course: c.courseTitle })}
          </p>
        ) : (
          <Button disabled={busy} onClick={onJoin}>
            {t("portal.classes.join")}
          </Button>
        )}
      </Card>
    </li>
  );
}

/** The classes I'm in, as a member: who teaches, how many learn along, how many courses; and public classes I can join (ADR 0085). */
export default function MyClassesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [classes, setClasses] = useState<MyClassSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<OpenClass[]>([]);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [part, setPart] = useTab(PARTS);
  // A free learner sees, before joining, what the organisation receives (ADR 0312).
  const notice = usePrivacyNotice();
  const shownTo = notice?.external ? notice.organisation : null;

  useEffect(() => {
    if (!session) return;
    api.myClasses(session.token).then(
      (r) => setClasses(r.classes),
      (e) => setError(errorText(e)),
    );
    api.openClasses(session.token).then(
      (r) => setOpen(r.classes),
      () => setOpen([]),
    );
  }, [session, revision, errorText]);

  const join = (id: string) => {
    if (!session) return;
    setBusy(true);
    api
      .joinClass(session.token, id)
      .then(
        () => setRevision((n) => n + 1),
        (e) => setError(errorText(e)),
      )
      .finally(() => setBusy(false));
  };
  const shown = part === "open" && open.length > 0 ? "open" : "mine";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("portal.classes.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("portal.classes.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {open.length > 0 && (
        <TabBar
          tabs={[
            { id: "mine" as const, label: `${t("portal.classes.title")} (${classes?.length ?? 0})` },
            { id: "open" as const, label: `${t("portal.classes.openTitle")} (${open.length})` },
          ]}
          value={shown}
          onChange={setPart}
          label={t("portal.classes.title")}
        />
      )}
      {shown === "mine" &&
        (classes === null ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : classes.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-500">{t("portal.classes.empty")}</p>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {classes.map((c) => (
              <MyClassCard key={c.id} c={c} />
            ))}
          </ul>
        ))}
      {shown === "open" && (
        <section className="space-y-3">
          <p className="text-sm text-slate-500">{t("portal.classes.openHint")}</p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {open.map((c) => (
              <OpenClassCard key={c.id} c={c} shownTo={shownTo} busy={busy} onJoin={() => join(c.id)} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
