"use client";

import { useEffect, useRef, useState } from "react";
import type { LabFiles } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { usePortal } from "@/lib/portal";
import { Button } from "../ui";

/** Passes the page's console and errors to the lab, which shows them under the preview. */
const BRIDGE =
  '<script>(function(){function s(l,a){try{parent.postMessage({academyLab:1,level:l,text:Array.prototype.map.call(a,function(x){if(typeof x==="string")return x;try{return JSON.stringify(x)}catch(e){return String(x)}}).join(" ")},"*")}catch(e){}}' +
  '["log","info","warn","error"].forEach(function(l){var o=console[l];console[l]=function(){s(l,arguments);return o.apply(console,arguments)}});' +
  'addEventListener("error",function(e){s("error",[e.message+(e.lineno?" (line "+e.lineno+")":"")])});' +
  'addEventListener("unhandledrejection",function(e){s("error",[String(e.reason)])})})();</script>';

/**
 * One page of a web project, its style sheets and scripts written into it: the preview has no
 * address of its own to load the other files from.
 */
export function webDocument(files: LabFiles, page = "index.html"): string {
  let doc = files[page] ?? "<!doctype html><p>index.html</p>";
  doc = doc.replace(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi, (tag: string, href: string) =>
    /stylesheet/i.test(tag) && files[href] !== undefined
      ? `<style>${files[href].replace(/<\/(style)/gi, "<\\/$1")}</style>`
      : tag,
  );
  doc = doc.replace(
    /<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (tag: string, before: string, src: string, after: string) =>
      files[src] !== undefined
        ? `<script${before}${after}>${files[src].replace(/<\/(script)/gi, "<\\/$1")}</script>`
        : tag,
  );
  return /<head[^>]*>/i.test(doc) ? doc.replace(/<head[^>]*>/i, (head) => head + BRIDGE) : BRIDGE + doc;
}

interface LogLine {
  level: string;
  text: string;
}

/**
 * Shows a web project in a frame of its own: scripts run, but without the portal's origin (no
 * same-origin), so the page can't reach the learner's session, cookies or the portal around it.
 * With a content host the page runs there (/scorm/lab-preview), under that host's policy; a srcdoc
 * frame would inherit the app's Content Security Policy, which stops its scripts.
 */
export function WebPreview({ files, className }: { files: LabFiles; className?: string }) {
  const { t } = useI18n();
  const host = usePortal().context.contentUrl;
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState(() => webDocument(files));
  const current = useRef(doc);
  current.current = doc;
  const [reloads, setReloads] = useState(0);
  const [version, setVersion] = useState(0);
  const [logs, setLogs] = useState<LogLine[]>([]);

  // Typing updates the preview after a short pause, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setLogs([]);
      setDoc(webDocument(files));
      setVersion((v) => v + 1);
    }, 600);
    return () => clearTimeout(timer);
  }, [files]);

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      if (!win || e.source !== win) return;
      const data = e.data as { academyLab?: number; academyLabReady?: number; level?: unknown; text?: unknown } | null;
      // The page on the content host is ready: it gets the document to show (its origin is opaque, hence "*").
      if (data?.academyLabReady === 1) return win.postMessage({ academyLabDoc: 1, html: current.current }, "*");
      if (data?.academyLab !== 1) return;
      setLogs((lines) => [...lines.slice(-199), { level: String(data.level), text: String(data.text).slice(0, 2000) }]);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);

  return (
    <div
      className={`flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 ${className ?? ""}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <span>{t("lab.preview")}</span>
        <Button
          type="button"
          variant="ghost"
          className="px-2! py-0.5! text-xs"
          onClick={() => {
            setLogs([]);
            setReloads((n) => n + 1);
          }}
        >
          {t("lab.reload")}
        </Button>
      </div>
      <iframe
        // A new document means a new frame: the page on the content host writes only one.
        key={host ? `${reloads}:${version}` : reloads}
        ref={frame}
        title={t("lab.preview")}
        sandbox="allow-scripts allow-modals allow-forms"
        referrerPolicy="no-referrer"
        {...(host ? { src: `${host}/scorm/lab-preview` } : { srcDoc: doc })}
        className="min-h-48 w-full flex-1 bg-white"
        data-testid="web-preview"
      />
      <div
        className="max-h-36 min-h-12 overflow-auto border-t border-slate-200 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 dark:border-slate-800"
        aria-live="polite"
      >
        {logs.length === 0 ? (
          <span className="text-slate-500">{t("lab.consoleEmpty")}</span>
        ) : (
          logs.map((line, i) => (
            <div
              key={i}
              className={line.level === "error" ? "text-red-400" : line.level === "warn" ? "text-amber-300" : ""}
            >
              {line.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
