"use client";
// A lab session in its environment: starting and stopping it, actions, output, the command line and the preview.
import { useCallback, useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import type { LabActionResult, LabProject, LabSessionView, LabTimeView } from "@academy/contracts";
import { api } from "@/lib/api";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "../ui";

/** While a session runs, the lab looks again this often (it may have stopped by itself). */
const REFRESH_MS = 30_000;

/**
 * A project in a lab environment runs in a session (ADR 0184): the lab starts and stops it, shows
 * the environment's buttons, saves what the session made into the project, and opens its command
 * line. The editor stays where it is: this is only its backend.
 */
export function LabSessionArea({
  token,
  project,
  beforeStart,
  onProject,
}: {
  token: string;
  project: LabProject;
  /** Saves the editor's changes first. */
  beforeStart: () => Promise<void>;
  /** The project came back from the session (stopped or synced). */
  onProject: (project: LabProject) => void;
}) {
  const { t, maybe } = useI18n();
  const errorText = useErrorText();
  const sessions = api.labSessions(token);
  const env = project.environment!;
  const [session, setSession] = useState<LabSessionView | null | undefined>(undefined);
  // The learner's lab time from the course or class (ADR 0215).
  const [labTime, setLabTime] = useState<LabTimeView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<LabActionResult | null>(null);
  const [shell, setShell] = useState(0);
  // Output, command line and preview are tabs, so a phone shows one at a time; the shell stays connected while hidden.
  const [panel, setPanel] = useState<"output" | "shell" | "preview">("output");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const running = session?.status === "running";

  const refresh = useCallback(async () => {
    try {
      // Built here, not taken from `sessions`, which is new on every render.
      const r = await api.labSessions(token).get(project.id);
      setSession(r.session);
      setLabTime(r.labTime);
    } catch (e) {
      setError(errorText(e));
    }
  }, [project.id, token, errorText]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, refresh]);

  async function act(what: string, fn: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const start = () =>
    act("start", async () => {
      await beforeStart();
      const r = await sessions.start(project.id);
      setSession(r.session);
      setLabTime(r.labTime);
    });
  const stop = () =>
    act("stop", async () => {
      setShell(0);
      setPreviewUrl(null);
      setPanel("output");
      await beforeStart();
      setSession((await sessions.stop(project.id)).session);
      onProject((await api.labProjects(token).get(project.id)).project);
    });
  const sync = () =>
    act("sync", async () => {
      await beforeStart();
      onProject((await sessions.sync(project.id)).project);
    });
  const run = (action: string) =>
    act(action, async () => {
      setPanel("output");
      await beforeStart();
      setOutput((await sessions.action(project.id, action)).result);
    });

  // The preview opens in a tab of its own (also on a phone); the tab is opened at the click, so no blocker stops it.
  const openPreview = () =>
    act("preview", async () => {
      const tab = window.open("about:blank", "_blank");
      try {
        const { url } = await sessions.preview(project.id);
        if (tab) tab.location.href = url;
        else window.location.href = url;
      } catch (e) {
        tab?.close();
        throw e;
      }
    });
  const hasPreview = previewable(env);
  // In the lab, the preview is a tab with a fresh ticket each time it is (re)loaded.
  const loadPreview = () =>
    act("preview", async () => {
      setPreviewUrl((await sessions.preview(project.id)).url);
    });
  const show = (next: typeof panel) => {
    setPanel(next);
    if (next === "shell" && !shell) setShell(1);
    if (next === "preview" && !previewUrl) void loadPreview();
  };
  const panels = [
    { key: "output" as const, label: t("lab.session.panels.output") },
    { key: "shell" as const, label: t("lab.session.panels.shell") },
    ...(hasPreview ? [{ key: "preview" as const, label: t("lab.session.panels.preview") }] : []),
  ];

  const label = (action: string) => maybe(`lab.session.action.${action}`) ?? action;
  const status = statusOf(session);
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800" data-testid="lab-session">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-slate-500">
          {t("lab.session.environment", { name: env.title, version: env.version })}
        </span>
        <span className="text-xs text-slate-500">{t(`lab.session.state.${status}`)}</span>
      </div>
      {!env.imageReady && <p className="text-sm text-amber-600">{t("lab.session.imageWaiting")}</p>}
      {labTime?.allowedMinutes != null && labTimeElement(t, labTime, labTime.allowedMinutes)}
      {session?.stopReason && !running && (
        <p className="text-xs text-slate-500">
          {maybe(`lab.session.stopped.${session.stopReason}`) ?? session.stopReason}
        </p>
      )}
      {/* The action bar: fixed at the bottom of a phone's screen, in place on a larger one. */}
      <div
        className="fixed inset-x-0 bottom-0 z-30 flex gap-2 max-md:mb-0 overflow-x-auto border-t border-slate-200 bg-white/95 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:static md:z-auto md:flex-wrap md:overflow-visible md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none dark:border-slate-800 dark:bg-slate-950/95 md:dark:bg-transparent"
        data-testid="lab-session-actions"
      >
        {!running ? (
          <Button type="button" className="shrink-0" onClick={start} disabled={!env.imageReady || busy !== null}>
            {busy === "start" ? t("lab.session.starting") : t("lab.session.start")}
          </Button>
        ) : (
          <>
            {env.actions.map((a) => (
              <Button
                key={a}
                type="button"
                variant="secondary"
                className="shrink-0"
                onClick={() => run(a)}
                disabled={busy !== null}
              >
                {busy === a ? "…" : label(a)}
              </Button>
            ))}
            <Button type="button" variant="secondary" className="shrink-0" onClick={sync} disabled={busy !== null}>
              {t("lab.session.sync")}
            </Button>
            <Button type="button" variant="secondary" className="shrink-0" onClick={stop} disabled={busy !== null}>
              {busy === "stop" ? "…" : t("lab.session.stop")}
            </Button>
          </>
        )}
      </div>
      <ErrorText error={error} />
      {running && (
        <div className="space-y-2">
          <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label={t("lab.session.panels.label")}>
            {panels.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={panel === p.key}
                onClick={() => show(p.key)}
                className={`min-h-9 shrink-0 rounded-lg px-3 text-sm ${panel === p.key ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div hidden={panel !== "output"} data-testid="lab-session-output">
            {outputElement(t, output, label)}
          </div>
          <div hidden={panel !== "shell"}>
            {shell > 0 ? (
              <LabSessionShell key={shell} token={token} projectId={project.id} onClose={() => setShell(0)} />
            ) : (
              <Button type="button" variant="secondary" onClick={() => setShell((n) => n + 1)}>
                {t("lab.session.openShell")}
              </Button>
            )}
          </div>
          {hasPreview && (
            <div hidden={panel !== "preview"} className="space-y-2" data-testid="lab-session-preview">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="text-xs"
                  onClick={loadPreview}
                  disabled={busy !== null}
                >
                  {t("lab.session.previewReload")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="text-xs"
                  onClick={openPreview}
                  disabled={busy !== null}
                >
                  {t("lab.session.preview")}
                </Button>
              </div>
              {previewUrl ? (
                <iframe
                  key={previewUrl}
                  src={previewUrl}
                  title={t("lab.session.panels.preview")}
                  className="h-[60dvh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals allow-downloads"
                />
              ) : (
                <p className="text-sm text-slate-500">{t("lab.session.previewLoading")}</p>
              )}
            </div>
          )}
        </div>
      )}
      {/* Room for the action bar at the bottom of a phone's screen. */}
      <div className="h-14 md:hidden" aria-hidden />
    </div>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** Whether the environment has a preview (a web server, a dev server or static pages). */
const previewable = (env: NonNullable<LabProject["environment"]>) =>
  env.preview.kind === "web-http" || env.preview.kind === "web-dev" || env.preview.kind === "static";

/** The session's state in a word (none before the first answer or without a session). */
const statusOf = (session: LabSessionView | null | undefined) => session?.status ?? "none";

/** The lab time left from the course or class (ADR 0215), amber in the last ten minutes. */
function labTimeElement(t: T, labTime: LabTimeView, allowed: number) {
  return (
    <p
      className={`text-xs ${allowed - labTime.usedMinutes <= 10 ? "text-amber-700 dark:text-amber-300" : "text-slate-500"}`}
      data-testid="lab-time"
    >
      {t(labTime.source === "class" ? "lab.session.timeClass" : "lab.session.timeCourse", {
        left: Math.max(0, allowed - labTime.usedMinutes),
        total: allowed,
      })}
    </p>
  );
}

/** The last action's output with its exit code, or the note that there is none yet. */
function outputElement(t: T, output: LabActionResult | null, label: (action: string) => string) {
  return output ? (
    <div className="space-y-1">
      <p className="text-xs text-slate-500">
        {t("lab.session.output", { action: label(output.action) })} ·{" "}
        {t("lab.session.exit", { code: output.exitCode ?? "?" })}
      </p>
      <pre className="max-h-[50dvh] overflow-auto rounded-lg bg-slate-950 p-3 text-xs whitespace-pre-wrap text-slate-100">{`${output.stdout}${output.stderr}`}</pre>
    </div>
  ) : (
    <p className="text-sm text-slate-500">{t("lab.session.noOutput")}</p>
  );
}

/** Keys a phone's keyboard doesn't have, for the command line. */
const KEYS = [
  { label: "tab", data: "\t" },
  { label: "esc", data: "\u001b" },
  { label: "ctrlC", data: "\u0003" },
  { label: "up", data: "\u001b[A" },
  { label: "down", data: "\u001b[B" },
  { label: "left", data: "\u001b[D" },
  { label: "right", data: "\u001b[C" },
] as const;

/** The session's command line (ADR 0184), with a row of keys for touch screens. */
export function LabSessionShell({
  token,
  projectId,
  onClose,
}: {
  token: string;
  projectId: string;
  onClose: () => void;
}) {
  const { t, maybe } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const socket = useRef<WebSocket | null>(null);
  const [state, setState] = useState<"starting" | "running" | "ended">("starting");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let term: import("@xterm/xterm").Terminal | null = null;
    void import("@xterm/xterm").then(({ Terminal }) => {
      if (disposed || !host.current) return;
      // Narrow screens get fewer columns, so lines don't run off the side.
      const cols = Math.max(40, Math.min(120, Math.floor(host.current.clientWidth / 8)));
      term = new Terminal({ cols, rows: 20, cursorBlink: true, fontSize: 13, theme: { background: "#020617" } });
      term.open(host.current);
      term.focus();
      const ws = new WebSocket(`${API_URL.replace(/^http/, "ws")}/v1/lab-session-shell`);
      socket.current = ws;
      ws.binaryType = "arraybuffer";
      ws.onopen = () => ws.send(JSON.stringify({ token, projectId, cols: term!.cols, rows: term!.rows }));
      ws.onmessage = (e: MessageEvent<ArrayBuffer | string>) => {
        if (typeof e.data !== "string") return term!.write(new Uint8Array(e.data));
        const frame = JSON.parse(e.data) as { op: string; code?: string | number | null; message?: string };
        if (frame.op === "ready") setState("running");
        else if (frame.op === "exit") setState("ended");
        else if (frame.op === "error") {
          setState("ended");
          setNote(maybe(`errors.${frame.code}`) ?? frame.message ?? null);
        }
      };
      ws.onclose = () => setState("ended");
      term.onData((data) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op: "input", data }));
      });
    });
    return () => {
      disposed = true;
      socket.current?.close();
      term?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- One shell per mount (the parent remounts it to open another); a new token, project or `maybe` must not close the open connection.
  }, []);

  const send = (data: string) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ op: "input", data }));
  };

  return (
    <div
      className="space-y-2 rounded-xl border border-slate-200 bg-slate-950 p-2 dark:border-slate-800"
      data-testid="lab-session-shell"
    >
      <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-400">
        <span>{t(`lab.session.shellState.${state}`)}</span>
        <button type="button" onClick={onClose} className="rounded px-2 py-0.5 hover:bg-slate-800">
          {t("lab.session.closeShell")}
        </button>
      </div>
      <div ref={host} className="overflow-x-auto" />
      <div className="flex flex-wrap gap-1 px-1">
        {KEYS.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => send(k.data)}
            className="min-h-9 min-w-11 rounded bg-slate-800 px-2 text-xs text-slate-200 hover:bg-slate-700"
          >
            {t(`lab.session.keys.${k.label}`)}
          </button>
        ))}
      </div>
      {note && <p className="px-1 text-xs text-amber-300">{note}</p>}
    </div>
  );
}
