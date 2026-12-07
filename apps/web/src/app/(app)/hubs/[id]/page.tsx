"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type HubDetail } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Card, ErrorText } from "@/components/ui";
import { TabBar, useTab } from "@/components/tabs";
import { AddMemberButton, NewDocButton } from "@/components/hubs/hub-dialogs";

/** The page's parts (#documents, #members). */
const PARTS = ["documents", "members"] as const;

export default function HubPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [hub, setHub] = useState<HubDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);

  const load = useCallback(() => {
    if (!session) return;
    api
      .hub(session.token, id)
      .then((r) => setHub(r.hub))
      .catch((e) => setError(errorText(e)));
  }, [session, id, errorText]);
  useEffect(load, [load]);
  // Membership and document changes from teammates.
  useTopic(session && hub ? topics.hub(session.user.tenantId, hub.id) : null, (d) => {
    const k = (d as { kind?: string }).kind;
    if (k === "members" || k === "docs") load();
  });

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (error && !hub) return <ErrorText error={error} />;
  if (!hub || !session) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const canEdit = hub.myRole === "owner" || hub.myRole === "editor";
  const isOwner = hub.myRole === "owner";

  return (
    <div className="space-y-6">
      <Link href="/hubs" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        ← {t("hubs.allGroups")}
      </Link>
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{hub.name}</h1>
          {hub.myRole && <Badge>{t(`hubs.roles.${hub.myRole}`)}</Badge>}
        </div>
        {hub.description && (
          <p className="mt-1 max-w-2xl break-words text-slate-600 dark:text-slate-400">{hub.description}</p>
        )}
      </div>
      <ErrorText error={error} />
      <TabBar
        tabs={[
          { id: "documents" as const, label: `${t("hubs.documents")} (${hub.docs.length})` },
          { id: "members" as const, label: `${t("hubs.members")} (${hub.members.length})` },
        ]}
        value={part}
        onChange={setPart}
        label={hub.name}
      />
      {part === "documents" && (
        <section className="min-w-0 space-y-4">
          {canEdit && (
            <div className="flex justify-end">
              <NewDocButton token={session.token} hubId={id} />
            </div>
          )}
          <Card>
            <h2 className="font-medium">{t("hubs.documents")}</h2>
            {hub.docs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">{canEdit ? t("hubs.noDocsNew") : t("hubs.noDocsViewer")}</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800" data-testid="hub-docs">
                {hub.docs.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/hubs/${id}/docs/${d.id}`}
                      className="-mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Badge tone="brand">{t(`hubs.kinds.${d.kind}`)}</Badge>
                        <span className="min-w-0 break-words">{d.title}</span>
                        {d.language && <span className="text-xs text-slate-500">{d.language}</span>}
                      </span>
                      <span className="text-xs text-slate-500">{dateTime(d.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      )}
      {part === "members" && (
        <section className="min-w-0 space-y-4">
          {isOwner && (
            <div className="flex justify-end">
              <AddMemberButton token={session.token} hubId={id} onAdded={load} />
            </div>
          )}
          <Card className="space-y-3">
            <h2 className="font-medium">{t("hubs.members")}</h2>
            <ul className="space-y-2 text-sm" data-testid="hub-members">
              {hub.members.map((m) => (
                <li key={m.userId} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{m.name}</span>
                    <span className="block truncate text-xs text-slate-500">{m.email}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge tone={m.role === "owner" ? "brand" : "slate"}>{t(`hubs.roles.${m.role}`)}</Badge>
                    {(isOwner || m.userId === session.user.id) && m.role !== "owner" && (
                      <button
                        type="button"
                        className="text-xs text-slate-400 hover:text-red-600"
                        aria-label={
                          m.userId === session.user.id ? t("hubs.leave") : t("hubs.removeMember", { name: m.name })
                        }
                        title={
                          m.userId === session.user.id ? t("hubs.leave") : t("hubs.removeMember", { name: m.name })
                        }
                        onClick={() =>
                          act(async () => {
                            await api.removeHubMember(session.token, id, m.userId);
                            if (m.userId === session.user.id) router.push("/hubs");
                          })
                        }
                      >
                        ×
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}
