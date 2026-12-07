"use client";
/**
 * A class's closed creative room: the canvas fills the room and the panels open beside it. The overview panel and
 * the panel address hook live in `_room/`.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CreativeMember, CreativeProject, CreativeSpace } from "@academy/contracts";
import { CreativeCanvases } from "@/components/creative/canvases";
import { HelpTip } from "@/components/creative/help-tip";
import { Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { PANELS, usePanel, type Panel } from "./_room/panels";
import { headerElement, invitationElement, panelsElement, railElement, waitingElement } from "./_room/room-parts";

export default function CreativeRoomPage() {
  const { session } = useAuth();
  const { id } = useParams<{ id: string }>();
  return session ? (
    <CreativeRoom key={session.user.id + ":" + session.user.tenantId + ":" + id} token={session.token} id={id} />
  ) : null;
}

/**
 * A class's closed room (ADR 0084): the canvas is the room (ADR 0111). Projects and tasks, feedback,
 * the drafts made before the canvas, dates, the class's exchange and the room's own page open as
 * panels beside it; nobody outside the class gets in.
 */
function CreativeRoom({ token, id }: { token: string; id: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [detail, setDetail] = useState<{ space: CreativeSpace; members: CreativeMember[] } | null>(null);
  const [projects, setProjects] = useState<CreativeProject[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [review, setReview] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ id: string; request: number } | null>(null);
  const [panel, setPanel] = usePanel();
  const [wide, setWide] = useState(false);
  // Panels stay mounted once opened, so open editors and unsaved changes survive closing them.
  const [visited, setVisited] = useState<Set<Panel>>(new Set());
  useEffect(() => {
    if (panel) setVisited((v) => (v.has(panel) ? v : new Set(v).add(panel)));
  }, [panel]);
  const client = api.creative(token);
  const room = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement === room.current && !!room.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void room.current?.requestFullscreen().catch(() => {});
  };
  useEffect(() => {
    let live = true;
    void api
      .creative(token)
      .get(id)
      .then(
        (r) => {
          if (live) setDetail(r);
        },
        (e) => {
          if (live) {
            setDetail(null);
            setError(errorText(e));
          }
        },
      );
    return () => {
      live = false;
    };
  }, [token, id, revision, errorText]);
  useEffect(() => {
    let live = true;
    if (detail?.space.membershipStatus === "active")
      void api
        .creative(token)
        .projects(id)
        .then(
          (r) => {
            if (live) setProjects(r.projects);
          },
          () => {},
        );
    return () => {
      live = false;
    };
  }, [token, id, detail?.space.membershipStatus, panel]);
  /** Tells whether it worked, so a window can stay open with its input when it did not. */
  const run = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        await action();
        setRevision((n) => n + 1);
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  const openArtifact = useCallback(
    (artifactId: string) => {
      setOpened({ id: artifactId, request: Date.now() });
      setPanel("drafts");
    },
    [setPanel],
  );
  const openReview = useCallback(
    (versionId: string) => {
      setReview(versionId);
      setPanel("feedback");
    },
    [setPanel],
  );
  const space = detail?.space;
  if (!detail || !space) return waitingElement(t, error);
  const manage = space.membershipStatus === "active" && ["owner", "trainer"].includes(space.myRole);
  const archived = space.status === "archived";
  const panels = PANELS.filter((k) => k !== "exchange" || space.kind === "class");
  const shown = (k: Panel) => visited.has(k) || panel === k;

  // The room fills the work area (the app treats it like a lesson); in full screen it is the whole screen.
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Link
        href="/creative"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"
      >
        ← {t("creative.title")}
      </Link>
      <div
        ref={room}
        className="flex min-h-[calc(100dvh-9rem)] flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 xl:min-h-0 dark:border-slate-800 dark:bg-slate-900 [&:fullscreen]:h-dvh [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
        data-testid="creative-room"
      >
        {headerElement({ t, space, archived, fullscreen, toggleFullscreen })}
        {space.membershipStatus === "invited" ? (
          invitationElement(t, { busy, archived, accept: () => void run(() => client.accept(id)) })
        ) : (
          <div className="relative flex min-h-0 flex-1">
            {/* The canvas always fits the room: it is zoomed and moved, never scrolled. */}
            <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden p-2 sm:p-3">
              <ErrorText error={error} />
              {archived && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  {t("creative.room.archivedNote")}
                </p>
              )}
              <CreativeCanvases token={token} space={space} members={detail.members} />
            </main>
            <aside
              aria-label={panel ? t(`creative.room.tabs.${panel}`) : undefined}
              className={`absolute inset-y-0 right-12 left-0 z-[60] ${panel ? "flex" : "hidden"} min-h-0 flex-col border-l border-slate-200 bg-white shadow-xl sm:left-auto sm:w-[34rem] lg:static lg:shadow-none dark:border-slate-800 dark:bg-slate-950 ${wide ? "lg:w-[min(64rem,60%)]" : ""}`}
            >
              <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
                <h2 className="min-w-0 truncate font-semibold">{panel && t(`creative.room.tabs.${panel}`)}</h2>
                {panel && <HelpTip key={panel} text={t(`creative.room.help.${panel}`)} />}
                <span className="flex-1" />
                <Button
                  variant="ghost"
                  className="hidden px-2 py-1 text-xs lg:inline-flex"
                  aria-pressed={wide}
                  onClick={() => setWide((v) => !v)}
                >
                  {t(wide ? "creative.room.narrower" : "creative.room.wider")}
                </Button>
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setPanel(null)}>
                  {t("creative.room.closePanel")}
                </Button>
              </div>
              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-4">
                {panelsElement({
                  t,
                  token,
                  space,
                  members: detail.members,
                  projects,
                  panel,
                  shown,
                  review,
                  setReview,
                  revision,
                  setRevision,
                  opened,
                  openArtifact,
                  openReview,
                  manage,
                  busy,
                  run,
                  setPanel,
                  error,
                })}
              </div>
            </aside>
            {railElement(t, { panels, panel, setPanel })}
          </div>
        )}
      </div>
    </div>
  );
}
