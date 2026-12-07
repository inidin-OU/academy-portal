"use client";
import type { OrganisationProfile } from "@academy/contracts";
import { Badge, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useInternalAudience } from "@/lib/organisation-audience";

export { profileParts } from "@/lib/organisation-audience";

/**
 * Admin → Organisation → Profile → Public page: for an organisation with outside participants, whether the
 * page is online, and its address; for one of its own people only, that it has none (ADR 0485). Whom it
 * serves, its country and its time zone are under General (profile-parts.tsx).
 */
export function PublishCard({
  org,
  busy,
  onPublish,
}: {
  org: OrganisationProfile;
  busy: boolean;
  onPublish: (published: boolean) => void;
}) {
  const internal = useInternalAudience();
  return internal ? (
    <p className="text-sm text-slate-500" data-testid="publish-internal">
      <InternalNote />
    </p>
  ) : (
    <Publishing org={org} busy={busy} onPublish={onPublish} />
  );
}

function InternalNote() {
  const { t } = useI18n();
  return <>{t("admin.organisation.publish.internal")}</>;
}

function Publishing({
  org,
  busy,
  onPublish,
}: {
  org: OrganisationProfile;
  busy: boolean;
  onPublish: (published: boolean) => void;
}) {
  const { t } = useI18n();
  const pageHref = `/o/${org.slug}`;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            {t("admin.organisation.publish.title")}
            <Badge tone={org.published ? "green" : "slate"}>
              {org.published ? t("admin.organisation.publish.online") : t("admin.organisation.publish.offline")}
            </Badge>
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">{t("admin.organisation.publish.hint")}</p>
        </div>
        {org.published && (
          <a
            href={pageHref}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-brand-600 hover:underline"
          >
            {t("admin.organisation.publish.view")}
          </a>
        )}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
          checked={org.published}
          disabled={busy}
          onChange={(e) => onPublish(e.target.checked)}
        />
        <span>
          {t("admin.organisation.publish.label")}
          <span className="block text-xs text-slate-500">
            {t("admin.organisation.publish.address")}{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">{pageHref}</code>
          </span>
        </span>
      </label>
    </Card>
  );
}
