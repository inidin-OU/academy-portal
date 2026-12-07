"use client";
/**
 * A mentoring workspace page: header, the area tabs and the side column. The overview, the appointments and the
 * shared cards live in `_workspace/`.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type MentoringWorkspace } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/ui";
import { Icon } from "@/components/live-room/shell";
import { WorkspaceIcon, type WorkspaceIconName } from "@/components/mentoring/icons";
import { WorkspaceMilestones, WorkspaceTasks } from "@/components/mentoring/plan";
import { WorkspaceCourses } from "@/components/mentoring/courses";
import { WorkspaceBoards, WorkspaceDocs } from "@/components/mentoring/library";
import { CallButtons } from "@/components/mentoring/calls";
import { Pair, workspaceTitle } from "@/components/mentoring/workspaces";
import { WorkspaceChat, WorkspaceFiles } from "@/components/mentoring/chat";
import { Overview } from "./_workspace/overview";
import { NextSession, Panel } from "./_workspace/panel";
import { Sessions } from "./_workspace/sessions";

const TABS = ["overview", "chat", "tasks", "courses", "milestones", "sessions", "docs", "boards", "files"] as const;
type Tab = (typeof TABS)[number];
type T = ReturnType<typeof useI18n>["t"];
/** One area in the side navigation, with its count badge if any. */
type TabEntry = { id: Tab; label: string; icon: WorkspaceIconName; badge?: number };

/** The areas with their labels, icons and counts (the chat's unread count hides while the chat is open). */
function tabsOf(t: T, w: MentoringWorkspace, tab: Tab): TabEntry[] {
  return [
    { id: "overview", label: t("mentoring.workspace.tabs.overview"), icon: "layers" },
    {
      id: "chat",
      label: t("mentoring.workspace.tabs.chat"),
      icon: "chat",
      badge: tab === "chat" ? undefined : w.unread || undefined,
    },
    { id: "tasks", label: t("mentoring.workspace.tabs.tasks"), icon: "tasks", badge: w.openTasks || undefined },
    { id: "courses", label: t("mentoring.workspace.tabs.courses"), icon: "course" },
    { id: "milestones", label: t("mentoring.workspace.tabs.milestones"), icon: "flag" },
    {
      id: "sessions",
      label: t("mentoring.workspace.tabs.sessions"),
      icon: "calendar",
      badge: w.sessionsPlanned || undefined,
    },
    { id: "docs", label: t("mentoring.workspace.tabs.docs"), icon: "notes" },
    { id: "boards", label: t("mentoring.workspace.tabs.boards"), icon: "pen" },
    { id: "files", label: t("mentoring.workspace.tabs.files"), icon: "clip" },
  ];
}

/** While the workspace loads: the load error, or the loading line. */
function loadingElement(t: T, error: string | null) {
  return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
}

/**
 * A mentoring workspace: the closed space of one mentor and one mentee. Light, in the live room's
 * colours, with the areas on the left and what is next on the right.
 */
export default function MentoringWorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [workspace, setWorkspace] = useState<MentoringWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const token = session?.token;

  const load = useCallback(() => {
    if (!token) return;
    api
      .mentoringWorkspace(token, id)
      .then((r) => setWorkspace(r.workspace))
      .catch((e) => ((e as { status?: number }).status === 404 ? setMissing(true) : setError(errorText(e))));
  }, [token, id, errorText]);
  useEffect(load, [load]);
  // Links (e.g. from the email about a new message) may name the area: ?tab=chat.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && (TABS as readonly string[]).includes(wanted)) setTab(wanted as Tab);
  }, []);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const m = d as { kind?: string; workspaceId?: string; booking?: { workspaceId?: string } };
    if (
      ((m.kind === "mentoring.workspace" || m.kind === "mentoring.message" || m.kind === "mentoring.call") &&
        m.workspaceId === id) ||
      (m.kind === "booking" && m.booking?.workspaceId === id)
    )
      load();
  });

  if (!session) return null;
  if (missing)
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-500">{t("mentoring.workspace.notFound")}</p>
        <Link href="/mentoring" className="text-sm text-brand-600 underline">
          {t("mentoring.workspace.back")}
        </Link>
      </div>
    );
  if (!workspace) return loadingElement(t, error);

  const w = workspace;
  const archived = w.status === "archived";
  const tabs = tabsOf(t, w, tab);

  return (
    <div className="space-y-3">
      <Link
        href="/mentoring"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"
      >
        ← {t("mentoring.workspace.back")}
      </Link>
      <div
        className="overflow-hidden rounded-2xl border border-[#e1e8f3] bg-[#f4f7fb] text-[#142c50]"
        data-testid="mentoring-workspace"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-[#e1e8f3] bg-white px-4 py-3">
          <Pair workspace={w} />
          <div className="min-w-0">
            <h1 className="truncate font-semibold">{workspaceTitle(w, t)}</h1>
            <p className="text-xs text-[#5b6b84]">
              {t("mentoring.workspace.since", { date: date(w.createdAt, "long") })}
            </p>
          </div>
          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#eef3fa] px-2.5 py-1 text-xs text-[#3d4f6b]"
            title={t("mentoring.workspace.privateHint", { mentor: w.mentor.name, mentee: w.mentee.name })}
          >
            <Icon name="lock" className="size-3.5" />
            {t("mentoring.workspace.private")}
          </span>
          {archived && (
            <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs text-amber-900">
              {t("mentoring.workspace.archived")}
            </span>
          )}
          {w.credits && !archived && (
            <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs text-teal-800">
              {t("mentoring.packages.left", { remaining: w.credits.remaining, total: w.credits.total })}
            </span>
          )}
          <span className="grow" />
          {w.nextSession && (
            <Link
              href={`/live/${w.nextSession.liveSessionId}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#e1e8f3] bg-white px-4 text-sm font-medium text-[#142c50] hover:border-teal-500"
            >
              <Icon name="calendar" className="size-4" />
              {t("mentoring.workspace.joinNext")}
            </Link>
          )}
          <CallButtons workspace={w} />
        </header>

        <div className="grid lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_18rem]">
          <nav
            role="tablist"
            aria-label={t("mentoring.workspace.tabsLabel")}
            className="flex gap-1 overflow-x-auto border-b border-[#e1e8f3] bg-white p-2 lg:flex-col lg:border-r lg:border-b-0"
          >
            {tabs.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={tab === x.id}
                onClick={() => setTab(x.id)}
                className={`flex min-h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-left text-sm transition ${
                  tab === x.id ? "bg-[#eef3fa] font-semibold text-[#142c50]" : "text-[#3d4f6b] hover:bg-[#eef3fa]"
                }`}
              >
                <WorkspaceIcon name={x.icon} className={`size-[18px] ${tab === x.id ? "text-teal-700" : ""}`} />
                {x.label}
                {x.badge ? (
                  <span className="ml-auto rounded-full bg-[#eef3fa] px-2 text-[11px] font-semibold text-[#5b6b84]">
                    {x.badge}
                  </span>
                ) : null}
              </button>
            ))}
            <p className="mt-auto hidden gap-2 border-t border-[#e1e8f3] p-2 pt-3 text-xs text-[#5b6b84] lg:flex">
              <Icon name="lock" className="size-4 shrink-0" />
              {t("mentoring.workspace.privateHint", { mentor: w.mentor.name, mentee: w.mentee.name })}
            </p>
          </nav>

          <main role="tabpanel" className="min-w-0 space-y-4 p-4 sm:p-6">
            {archived && (
              <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {t("mentoring.workspace.archivedNote")}
              </p>
            )}
            {tab === "overview" && (
              <Overview workspace={w} onChange={setWorkspace} onPlan={() => setTab("sessions")} onOpen={setTab} />
            )}
            {tab === "chat" && (
              <WorkspaceChat workspace={w} onRead={() => setWorkspace((x) => (x ? { ...x, unread: 0 } : x))} />
            )}
            {tab === "tasks" && <WorkspaceTasks workspace={w} />}
            {tab === "courses" && <WorkspaceCourses workspace={w} />}
            {tab === "milestones" && <WorkspaceMilestones workspace={w} />}
            {tab === "sessions" && <Sessions workspace={w} onChange={load} />}
            {tab === "docs" && <WorkspaceDocs workspace={w} />}
            {tab === "boards" && <WorkspaceBoards workspace={w} />}
            {tab === "files" && <WorkspaceFiles workspace={w} />}
          </main>

          <aside className="hidden space-y-4 border-l border-[#e1e8f3] p-4 xl:block">
            <NextSession workspace={w} onPlan={() => setTab("sessions")} />
            <Panel title={t("mentoring.workspace.people")}>
              <ul className="space-y-3">
                {[
                  { p: w.mentor, role: t("mentoring.workspace.roleMentor") },
                  { p: w.mentee, role: t("mentoring.workspace.roleMentee") },
                ].map(({ p, role }) => (
                  <li key={p.id} className="flex items-center gap-2.5">
                    <Avatar name={p.name} url={p.avatarUrl} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block text-xs text-[#5b6b84]">
                        {p.id === session.user.id ? t("mentoring.workspace.youAre", { role }) : role}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </aside>
        </div>
      </div>
    </div>
  );
}
