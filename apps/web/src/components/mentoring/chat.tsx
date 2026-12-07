"use client";

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  MENTORING_FILE_MAX_BYTES,
  MENTORING_FILE_TYPES,
  topics,
  type MentoringEvent,
  type MentoringFile,
  type MentoringMessage,
  type MentoringWorkspace,
} from "@academy/contracts";
import { ApiRequestError, api, saveBlob } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/ui";
import { FILE_ACCEPT, useFileSize } from "@/components/live-files";
import { Icon } from "@/components/live-room/shell";
import { ReportButton } from "@/components/report-content";

/** How long "… is typing" stays after the last keystroke signal. */
const TYPING_MS = 4000;
/** Typing signals are sent at most this often. */
const TYPING_EVERY_MS = 2500;

type Chat = ReturnType<typeof api.mentoringChat>;

/** Uploads a file to the workspace, checking kind and size first (the API checks again). */
function useUpload(chat: Chat | null) {
  const [progress, setProgress] = useState<number | null>(null);
  /** Said before the files are chosen: a model made them (ADR 0317). */
  const [ai, setAi] = useState(false);
  const upload = async (file: File): Promise<MentoringFile> => {
    const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!ext || !MENTORING_FILE_TYPES[ext]) throw new ApiRequestError(415, "unsupported_file", file.name);
    if (file.size > MENTORING_FILE_MAX_BYTES) throw new ApiRequestError(413, "file_too_large", file.name);
    setProgress(0);
    try {
      return (await chat!.upload(file, setProgress, ai)).file;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, ai, setAi };
}

/** Events of one workspace on the person's own topic (the API sends them to both members only). */
function useWorkspaceEvents(workspaceId: string, on: (e: MentoringEvent) => void) {
  const { session } = useAuth();
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringEvent;
    if (e.kind?.startsWith("mentoring.") && e.workspaceId === workspaceId) on(e);
  });
}

/** A file to download, with its size. */
function FileButton({ file, chat }: { file: MentoringFile; chat: Chat }) {
  const me = useAuth().session?.user.id;
  const size = useFileSize();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="block">
      <button
        type="button"
        onClick={() =>
          chat.download(file.id).then(
            (b) => saveBlob(b, file.name),
            (e) => setError(errorText(e)),
          )
        }
        className="flex max-w-full items-center gap-2 rounded-lg border border-[#e1e8f3] bg-white px-2.5 py-1.5 text-left text-sm text-[#142c50] hover:border-teal-500"
      >
        <Icon name="clip" className="size-4 shrink-0" />
        <span className="min-w-0 truncate">{file.name}</span>
        <span className="shrink-0 text-xs text-[#5b6b84]">{size(file.sizeBytes)}</span>
      </button>
      {/* Someone else's file may be reported (ADR 0332). */}
      {file.uploadedBy && file.uploadedBy !== me && (
        <ReportButton kind="mentoring_file" id={file.id} label={file.name} />
      )}
      <ErrorText error={error} />
    </span>
  );
}

/**
 * The workspace chat: live while both are here, otherwise read later (with an email). Newest at the
 * bottom, older ones on request; files can be attached.
 */
export function WorkspaceChat({ workspace: w, onRead }: { workspace: MentoringWorkspace; onRead: () => void }) {
  const { session } = useAuth();
  const { t, time, date } = useI18n();
  const errorText = useErrorText();
  const chat = session ? api.mentoringChat(session.token, w.id) : null;
  const [messages, setMessages] = useState<MentoringMessage[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { upload, progress } = useUpload(chat);
  const list = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTyping = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const active = w.status === "active";
  const other = w.role === "mentor" ? w.mentee : w.mentor;
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p]));
  const token = session?.token;

  const scrollDown = () => requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }));
  const markRead = useCallback(() => {
    if (token)
      api
        .mentoringChat(token, w.id)
        .read()
        .then(onRead, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onRead is a new arrow on each parent render that only clears the unread count through a state updater; listing it would make markRead new each render and load the messages again.
  }, [token, w.id]);

  useEffect(() => {
    if (!token) return;
    api
      .mentoringChat(token, w.id)
      .messages()
      .then((p) => {
        setMessages(p.messages);
        setHasMore(p.hasMore);
        scrollDown();
        markRead();
      })
      .catch((e) => setError(errorText(e)));
  }, [token, w.id, markRead, errorText]);

  useWorkspaceEvents(w.id, (e) => {
    if (e.kind === "mentoring.message") {
      setMessages((ms) =>
        ms
          ? ms.some((m) => m.id === e.message.id)
            ? ms.map((m) => (m.id === e.message.id ? e.message : m))
            : [...ms, e.message]
          : ms,
      );
      if (e.message.authorId !== session?.user.id) {
        setTyping(false);
        if (document.visibilityState === "visible") markRead();
      }
      scrollDown();
    } else if (e.kind === "mentoring.typing") {
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), TYPING_MS);
    }
  });

  if (!session || !chat) return null;

  async function send(body: string, fileId?: string) {
    setError(null);
    try {
      const { message } = await chat!.send({ body, ...(fileId ? { fileId } : {}) });
      setMessages((ms) => (ms && !ms.some((m) => m.id === message.id) ? [...ms, message] : ms));
      scrollDown();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function attach(file: File) {
    setError(null);
    try {
      const f = await upload(file);
      await send(text.trim(), f.id);
      setText("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function older() {
    const first = messages?.[0];
    if (!first) return;
    const p = await chat!.messages(first.createdAt);
    setMessages((ms) => [...p.messages, ...(ms ?? [])]);
    setHasMore(p.hasMore);
  }

  let lastDay = "";
  return (
    <section
      className="flex h-[min(70vh,40rem)] flex-col overflow-hidden rounded-xl border border-[#e1e8f3] bg-white"
      aria-label={t("mentoring.chat.title")}
      onDragOver={(e: DragEvent) => active && e.preventDefault()}
      onDrop={(e: DragEvent) => {
        if (!active) return;
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) void attach(f);
      }}
    >
      <div ref={list} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4" aria-live="polite">
        {hasMore && (
          <button
            type="button"
            onClick={() => void older()}
            className="self-center rounded-full bg-[#eef3fa] px-3 py-1 text-xs text-[#3d4f6b] hover:bg-[#dbe5f3]"
          >
            {t("mentoring.chat.older")}
          </button>
        )}
        {messages === null ? (
          <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>
        ) : messages.length === 0 ? (
          <p className="m-auto max-w-sm text-center text-sm text-[#5b6b84]">
            {t("mentoring.chat.empty", { name: other.name })}
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.authorId === session.user.id;
            const author = m.authorId ? people.get(m.authorId) : undefined;
            const day = date(m.createdAt);
            const divider = day !== lastDay;
            lastDay = day;
            return (
              <div key={m.id} className="contents">
                {divider && (
                  <span className="my-1 self-center rounded-full bg-[#eef3fa] px-2.5 py-0.5 text-[11px] text-[#5b6b84]">
                    {day}
                  </span>
                )}
                <div
                  className={`group flex max-w-[85%] items-end gap-2 sm:max-w-[75%] ${mine ? "flex-row-reverse self-end" : "self-start"}`}
                >
                  {!mine && <Avatar name={author?.name ?? "?"} url={author?.avatarUrl} size="sm" />}
                  <div
                    className={`min-w-0 rounded-2xl px-3 py-2 text-sm ${mine ? "rounded-br-md bg-[#1a3865] text-white" : "rounded-bl-md bg-[#eef3fa] text-[#142c50]"}`}
                  >
                    {m.deleted ? (
                      <p className="italic opacity-75">{t("mentoring.chat.deleted")}</p>
                    ) : (
                      <>
                        {m.body && <p className="break-words whitespace-pre-line">{m.body}</p>}
                        {m.file && (
                          <div className={m.body ? "mt-1.5" : ""}>
                            <FileButton file={m.file} chat={chat} />
                          </div>
                        )}
                        {m.fileRemoved && <p className="italic opacity-75">{t("mentoring.chat.fileRemoved")}</p>}
                      </>
                    )}
                    <p
                      className={`mt-0.5 flex items-center gap-2 text-[10px] ${mine ? "text-white/70" : "text-[#5b6b84]"}`}
                    >
                      <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                      {mine && !m.deleted && active && (
                        <button
                          type="button"
                          className="underline opacity-0 group-hover:opacity-100 focus:opacity-100"
                          onClick={() => chat.remove(m.id).catch((e) => setError(errorText(e)))}
                        >
                          {t("mentoring.chat.delete")}
                        </button>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      <p className="h-5 px-4 text-xs text-[#5b6b84]" aria-live="polite">
        {typing
          ? t("mentoring.chat.typing", { name: other.name })
          : progress !== null
            ? t("mentoring.chat.uploading", { percent: Math.round(progress * 100) })
            : ""}
      </p>
      <ErrorText error={error} />
      {active ? (
        <form
          className="flex items-center gap-2 border-t border-[#e1e8f3] p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            const body = text.trim();
            if (!body) return;
            setText("");
            void send(body);
          }}
        >
          <input
            ref={fileInput}
            type="file"
            accept={FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void attach(f);
            }}
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            aria-label={t("mentoring.chat.attach")}
            title={t("mentoring.chat.attach")}
            className="grid size-10 shrink-0 place-items-center rounded-xl text-[#3d4f6b] hover:bg-[#eef3fa]"
          >
            <Icon name="clip" />
          </button>
          <label htmlFor="mentoring-chat-input" className="sr-only">
            {t("mentoring.chat.label")}
          </label>
          <input
            id="mentoring-chat-input"
            value={text}
            maxLength={4000}
            autoComplete="off"
            onChange={(e) => {
              setText(e.target.value);
              if (Date.now() - lastTyping.current > TYPING_EVERY_MS) {
                lastTyping.current = Date.now();
                chat.typing().catch(() => {});
              }
            }}
            placeholder={t("mentoring.chat.placeholder", { name: other.name })}
            className="min-h-10 min-w-0 flex-1 rounded-xl border border-[#e1e8f3] bg-[#f4f7fb] px-3 text-sm text-[#142c50] outline-none focus:border-teal-500"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            aria-label={t("mentoring.chat.send")}
            title={t("mentoring.chat.send")}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-500 text-[#06211f] hover:bg-teal-600 hover:text-white disabled:opacity-50"
          >
            <Icon name="chat" />
          </button>
        </form>
      ) : null}
    </section>
  );
}

/** All files of the workspace: upload (button or drop), download, remove (own ones; the mentor all). */
export function WorkspaceFiles({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const size = useFileSize();
  const chat = session ? api.mentoringChat(session.token, w.id) : null;
  const { upload, progress, ai, setAi } = useUpload(chat);
  const [files, setFiles] = useState<MentoringFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const token = session?.token;
  const active = w.status === "active";
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p.name]));

  const load = useCallback(() => {
    if (token)
      api
        .mentoringChat(token, w.id)
        .files()
        .then((r) => setFiles(r.files))
        .catch((e) => setError(errorText(e)));
  }, [token, w.id, errorText]);
  useEffect(load, [load]);
  useWorkspaceEvents(w.id, (e) => e.kind === "mentoring.files" && load());

  if (!session || !chat) return null;
  const add = async (list: FileList | null) => {
    setError(null);
    for (const f of Array.from(list ?? [])) {
      try {
        await upload(f);
      } catch (e) {
        setError(errorText(e));
      }
    }
    load();
  };

  return (
    <div className="space-y-4">
      {active && (
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void add(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed p-5 text-center text-sm text-[#5b6b84] ${over ? "border-teal-500 bg-teal-50" : "border-[#cfd9e8] bg-white"}`}
        >
          <Icon name="clip" className="mx-auto size-6" />
          <p className="mt-2">
            {t("mentoring.files.drop")}{" "}
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="font-semibold text-teal-700 underline"
            >
              {t("mentoring.files.choose")}
            </button>
          </p>
          <p className="mt-1 text-xs">
            {progress !== null
              ? t("mentoring.chat.uploading", { percent: Math.round(progress * 100) })
              : t("mentoring.files.hint")}
          </p>
          <input
            ref={input}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="hidden"
            onChange={(e) => (void add(e.target.files), (e.target.value = ""))}
          />
          <AiUploadCheck checked={ai} onChange={setAi} disabled={progress !== null} className="mt-2 justify-center" />
        </div>
      )}
      <ErrorText error={error} />
      {files === null ? (
        <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>
      ) : files.length === 0 ? (
        <p className="text-sm text-[#5b6b84]">{t("mentoring.files.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#e1e8f3] bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#e1e8f3] text-left text-xs text-[#5b6b84]">
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t("mentoring.files.name")}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t("mentoring.files.size")}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t("mentoring.files.from")}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t("mentoring.files.date")}
                </th>
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">{t("mentoring.files.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id} className="border-b border-[#e1e8f3] last:border-0">
                  <td className="max-w-[18rem] px-3 py-2">
                    <span className="flex items-center gap-2">
                      <Icon name="clip" className="size-4 shrink-0 text-[#5b6b84]" />
                      <span className="truncate">{f.name}</span>
                      <AiFileBadge ai={f.aiGenerated} />
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{size(f.sizeBytes)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{(f.uploadedBy && people.get(f.uploadedBy)) ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{dateTime(f.createdAt)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        chat.download(f.id).then(
                          (b) => saveBlob(b, f.name),
                          (e) => setError(errorText(e)),
                        )
                      }
                      className="rounded-lg px-2 py-1 text-teal-700 hover:bg-[#eef3fa]"
                    >
                      {t("mentoring.files.download")}
                    </button>
                    {active && (f.uploadedBy === session.user.id || w.role === "mentor") && (
                      <button
                        type="button"
                        onClick={() => chat.deleteFile(f.id).then(load, (e) => setError(errorText(e)))}
                        className="rounded-lg px-2 py-1 text-[#5b6b84] hover:bg-[#eef3fa] hover:text-red-700"
                      >
                        {t("common.remove")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
