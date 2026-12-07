"use client";

import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import type { LabTerminalServerFrame } from "@academy/contracts";
import { API_URL } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";

/**
 * The program in a terminal (ADR 0107): it runs in the lab's sandbox while this is open, and what
 * is typed here reaches it, for programs that ask for input as they go.
 */
export function LabTerminal({ token, projectId, onClose }: { token: string; projectId: string; onClose: () => void }) {
  const { t, maybe } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"starting" | "running" | "ended">("starting");
  // How it ended, translated when shown: the socket's handlers keep the texts of the first render.
  const [ending, setEnding] = useState<Exclude<LabTerminalServerFrame, { op: "ready" }> | null>(null);

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let term: import("@xterm/xterm").Terminal | null = null;
    void import("@xterm/xterm").then(({ Terminal }) => {
      if (disposed || !host.current) return;
      term = new Terminal({
        cols: 100,
        rows: 24,
        convertEol: false,
        cursorBlink: true,
        fontSize: 13,
        theme: { background: "#020617" },
      });
      term.open(host.current);
      term.focus();
      socket = new WebSocket(`${API_URL.replace(/^http/, "ws")}/v1/lab-terminal`);
      socket.binaryType = "arraybuffer";
      socket.onopen = () =>
        socket!.send(JSON.stringify({ op: "auth", token, projectId, cols: term!.cols, rows: term!.rows }));
      socket.onmessage = (e: MessageEvent<ArrayBuffer | string>) => {
        if (typeof e.data !== "string") return term!.write(new Uint8Array(e.data));
        const frame = JSON.parse(e.data) as LabTerminalServerFrame;
        if (frame.op === "ready") setState("running");
        else {
          setState("ended");
          setEnding(frame);
        }
      };
      socket.onclose = () => setState("ended");
      term.onData((data) => {
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op: "input", data }));
      });
    });
    return () => {
      disposed = true;
      socket?.close();
      term?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one terminal per mount: a new token or project must not close the running program, and the parent remounts this to start again.
  }, []);
  const note =
    ending?.op === "exit"
      ? t(`lab.terminal.ended.${ending.reason}`, { code: ending.code ?? "?" })
      : ending
        ? (maybe(`errors.${ending.code}`) ?? ending.message)
        : null;

  return (
    <div
      className="space-y-2 rounded-xl border border-slate-200 bg-slate-950 p-2 dark:border-slate-800"
      data-testid="lab-terminal"
    >
      <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-400">
        <span>{t(`lab.terminal.state.${state}`)}</span>
        <button type="button" onClick={onClose} className="rounded px-2 py-0.5 hover:bg-slate-800">
          {t("lab.terminal.close")}
        </button>
      </div>
      <div ref={host} className="overflow-x-auto" />
      {note && <p className="px-1 text-xs text-amber-300">{note}</p>}
    </div>
  );
}
