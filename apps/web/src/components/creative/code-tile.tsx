"use client";
// The code tile on a canvas: a program run in the lab's sandbox, or a web page shown live.
import { useEffect, useRef, useState } from "react";
import {
  LabPlainProjectLanguage,
  labEntryFile,
  labPlainProjectLanguages,
  labStarterFiles,
  type LabFiles,
  type LabRun,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { projectLanguageName } from "../lab/names";
import { WebPreview } from "../lab/web-preview";
import type { ToolPlace } from "./canvas-files";

/**
 * The code tile (ADR 0104): without a language it is a dark text field as before; with one it runs
 * its program in the lab's sandbox, or shows a web page (HTML, CSS, JavaScript) live. Its files stay
 * in the tile, so whoever may see the canvas sees them, and copying it to "My lab" makes a project.
 */
export function CodeTile({
  data,
  editable,
  place,
  write,
}: {
  data: Record<string, unknown>;
  editable: boolean;
  place?: ToolPlace;
  write: (next: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  // A code tile names a plain language; a workplace lab comes only with its environment (ADR 0549).
  const language = LabPlainProjectLanguage.safeParse(data.language).data ?? null;
  const source = typeof data.source === "string" ? data.source : "";
  const files = tileFiles(language, data.files, source);
  const [page, setPage] = useState("index.html");
  const [run, setRun] = useState<LabRun | null>(null);
  const [stdin, setStdin] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const busy = isBusy(run);

  useEffect(() => {
    if (!place || !run || !busy) return;
    const timer = setInterval(() => {
      api.creativeLabRunResult(place.token, place.spaceId, place.artifactId, run.id).then(
        (r) => r.run.status !== run.status && setRun(r.run),
        () => {},
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [place, run, busy]);

  function choose(next: string) {
    const lang = LabPlainProjectLanguage.safeParse(next).data ?? null;
    setRun(null);
    if (lang === "web")
      write({
        ...data,
        language: lang,
        files: Object.keys(webFiles(data.files)).length ? webFiles(data.files) : labStarterFiles("web"),
      });
    else
      write({ ...data, language: lang ?? "", source: source || (lang ? Object.values(labStarterFiles(lang))[0] : "") });
  }

  async function start() {
    if (!place || !language || language === "web") return;
    setNote(null);
    try {
      setRun(
        (
          await api.creativeLabRun(place.token, place.spaceId, place.artifactId, {
            language,
            files,
            stdin: stdin || undefined,
          })
        ).run,
      );
    } catch (e) {
      setNote(errorText(e));
    }
  }

  async function copy() {
    if (!place || !language) return;
    setNote(null);
    try {
      await api.labProjects(place.token).create({ title: t("creative.canvasPreview.codeCopyTitle"), language, files });
      setNote(t("creative.canvasPreview.codeCopied"));
    } catch (e) {
      setNote(errorText(e));
    }
  }

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-800 px-2 py-1 text-xs">
        <select
          value={language ?? ""}
          disabled={!editable}
          onChange={(e) => choose(e.target.value)}
          className="creative-tile rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-100"
          aria-label={t("lab.language")}
        >
          <option value="">{t("creative.canvasPreview.codePlain")}</option>
          {labPlainProjectLanguages.map((l) => (
            <option key={l} value={l}>
              {projectLanguageName(l, t)}
            </option>
          ))}
        </select>
        {language === "web" &&
          Object.keys(files).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setPage(name)}
              className={`rounded px-1.5 py-0.5 font-mono ${name === page ? "bg-brand-600 text-white" : "bg-slate-800"}`}
            >
              {name}
            </button>
          ))}
        <span className="ml-auto flex gap-1">
          {language && language !== "web" && place && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void start()}
              className="rounded bg-brand-600 px-2 py-0.5 font-medium text-white disabled:opacity-60"
            >
              {busy ? t("learn.lab.running") : t("learn.lab.run")}
            </button>
          )}
          {language && place && (
            <button type="button" onClick={() => void copy()} className="rounded bg-slate-800 px-2 py-0.5">
              {t("creative.canvasPreview.codeCopy")}
            </button>
          )}
        </span>
      </div>
      {language === "web" ? (
        <div className="grid min-h-0 flex-1 grid-cols-2">
          <CodeField
            key={page}
            value={files[page] ?? ""}
            editable={editable}
            write={(text) => write({ ...data, files: { ...files, [page]: text } })}
          />
          <WebPreview files={files} className="m-1 rounded-md border-slate-700" />
        </div>
      ) : (
        <>
          <CodeField
            value={source}
            editable={editable}
            write={(text) => write({ ...data, source: text })}
            placeholder={t("creative.canvasPreview.codeHint")}
          />
          {language && place && (
            <div className="border-t border-slate-800 text-xs">
              <input
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                placeholder={t("creative.canvasPreview.codeInput")}
                className="creative-tile w-full bg-slate-900 px-2 py-1 font-mono text-slate-100 outline-none"
                aria-label={t("learn.lab.stdinLabel")}
              />
              {run && <RunText run={run} />}
            </div>
          )}
        </>
      )}
      {note && <p className="border-t border-slate-800 px-2 py-1 text-xs text-amber-300">{note}</p>}
    </div>
  );
}

/** The tile's files: a web page's several, else the one entry file of its language, else none. */
const tileFiles = (
  language: (typeof labPlainProjectLanguages)[number] | null,
  value: unknown,
  source: string,
): LabFiles => (language === "web" ? webFiles(value) : language ? { [labEntryFile[language]]: source } : {});

/** A run still waiting or running. */
const isBusy = (run: LabRun | null) => run?.status === "queued" || run?.status === "running";

const webFiles = (value: unknown): LabFiles =>
  value && typeof value === "object"
    ? (Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === "string"),
      ) as LabFiles)
    : {};

/** A monospace field written where it stands, kept when it is left (like the other tiles). */
function CodeField({
  value,
  editable,
  write,
  placeholder,
}: {
  value: string;
  editable: boolean;
  write: (v: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setDraft(value);
    }
  }, [value]);
  return (
    <textarea
      className="creative-tile block min-h-24 w-full flex-1 resize-none p-3 font-mono text-xs text-slate-100 outline-none"
      style={{ background: "#020617" }}
      value={draft}
      readOnly={!editable}
      maxLength={20000}
      spellCheck={false}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== last.current) {
          last.current = draft;
          write(draft);
        }
      }}
    />
  );
}

function RunText({ run }: { run: LabRun }) {
  const { t } = useI18n();
  if (run.status === "queued" || run.status === "running")
    return <p className="px-2 py-1 text-slate-400">{t("learn.lab.running")}</p>;
  if (run.status === "error") return <p className="px-2 py-1 text-amber-300">{t("learn.lab.error")}</p>;
  return (
    <pre className="max-h-48 overflow-auto px-2 py-1 font-mono whitespace-pre-wrap">
      {run.stdout}
      {run.stderr && <span className="text-red-400">{run.stderr}</span>}
      {!run.stdout && !run.stderr && (
        <span className="text-slate-500">{run.timedOut ? t("learn.lab.timedOut") : t("learn.lab.noOutput")}</span>
      )}
    </pre>
  );
}
