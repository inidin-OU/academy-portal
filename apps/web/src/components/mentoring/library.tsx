"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type MentoringEvent, type MentoringLibraryItem, type MentoringWorkspace } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { DiagramThumb, TEMPLATES, TEMPLATE_TYPE, type Template } from "@/components/diagram/look";
import { WorkspaceIcon } from "./icons";

/** The workspace's documents, or its whiteboards and diagrams, kept current while either of the two changes them. */
function useLibrary(workspaceId: string) {
  const { session } = useAuth();
  const errorText = useErrorText();
  const [items, setItems] = useState<MentoringLibraryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  const load = useCallback(() => {
    if (token)
      api
        .mentoringLibrary(token, workspaceId)
        .list()
        .then((r) => setItems(r.items))
        .catch((e) => setError(errorText(e)));
  }, [token, workspaceId, errorText]);
  useEffect(load, [load]);
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringEvent;
    if (e.kind === "mentoring.library" && e.workspaceId === workspaceId) load();
  });
  return { items, error, setError, load };
}

const hrefOf = (workspaceId: string, item: Pick<MentoringLibraryItem, "kind" | "id">) =>
  `/mentoring/${workspaceId}/${item.kind}s/${item.id}`;

function ItemList({
  workspace: w,
  items,
  onRemove,
}: {
  workspace: MentoringWorkspace;
  items: MentoringLibraryItem[];
  onRemove: (i: MentoringLibraryItem) => void;
}) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const people = new Map([w.mentor, w.mentee].map((p) => [p.id, p.name]));
  if (!session) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((i) => (
        <li
          key={`${i.kind}-${i.id}`}
          className="flex flex-col overflow-hidden rounded-xl border border-[#e1e8f3] bg-white"
        >
          <Link href={hrefOf(w.id, i)} className="group flex flex-1 flex-col">
            {i.kind === "diagram" && i.diagramType ? (
              <DiagramThumb
                type={i.diagramType}
                className="block aspect-[200/110] w-full border-b border-[#e1e8f3] bg-[#f4f7fb]"
              />
            ) : (
              <span className="grid aspect-[200/110] w-full place-items-center border-b border-[#e1e8f3] bg-[#f4f7fb] text-[#8aa0bf]">
                <WorkspaceIcon name={i.kind === "doc" ? "notes" : "pen"} className="size-10" />
              </span>
            )}
            <span className="block p-3">
              <span className="block font-semibold break-words group-hover:underline">{i.title}</span>
              <span className="block text-xs text-[#5b6b84]">
                {t(`mentoring.library.kinds.${i.kind}`)} · {(i.createdBy && people.get(i.createdBy)) ?? "—"} ·{" "}
                {dateTime(i.updatedAt)}
              </span>
            </span>
          </Link>
          {w.status === "active" && (i.createdBy === session.user.id || w.role === "mentor") && (
            <div className="flex justify-end border-t border-[#e1e8f3] px-2 py-1">
              <button
                type="button"
                onClick={() => onRemove(i)}
                className="rounded-lg px-2 py-1 text-xs text-[#5b6b84] hover:bg-[#eef3fa] hover:text-red-700"
              >
                {t("common.remove")}
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The confirm step before something both of you made disappears. */
function useRemove(workspaceId: string, setError: (e: string | null) => void, reload: () => void) {
  const { session } = useAuth();
  const errorText = useErrorText();
  const [pending, setPending] = useState<MentoringLibraryItem | null>(null);
  const confirm = async () => {
    if (!session || !pending) return;
    try {
      await api.mentoringLibrary(session.token, workspaceId).remove(pending.kind, pending.id);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
    setPending(null);
  };
  return { pending, ask: setPending, cancel: () => setPending(null), confirm };
}

function ConfirmRemove({
  item,
  onConfirm,
  onCancel,
}: {
  item: MentoringLibraryItem;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alertdialog"
      aria-label={t("mentoring.library.removeTitle")}
      className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <span className="min-w-0 flex-1">{t("mentoring.library.removeConfirm", { title: item.title })}</span>
      <Button onClick={onConfirm}>{t("common.remove")}</Button>
      <Button variant="ghost" onClick={onCancel}>
        {t("common.cancel")}
      </Button>
    </div>
  );
}

/** Shared documents: written together live, with the other person's cursor. */
export function WorkspaceDocs({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { items, error, setError, load } = useLibrary(w.id);
  const remove = useRemove(w.id, setError, load);
  const [title, setTitle] = useState("");
  if (!session) return null;
  const docs = items?.filter((i) => i.kind === "doc");
  return (
    <div className="space-y-4">
      <p className="text-sm text-[#5b6b84]">{t("mentoring.library.docsIntro")}</p>
      {w.status === "active" && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border border-[#e1e8f3] bg-white p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const { doc } = await api.mentoringLibrary(session.token, w.id).createDoc({ title: title.trim() });
              router.push(hrefOf(w.id, { kind: "doc", id: doc.id }));
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          <div className="min-w-48 flex-1">
            <Field label={t("mentoring.library.newDoc")}>
              <Input
                value={title}
                required
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("mentoring.library.docPlaceholder")}
              />
            </Field>
          </div>
          <Button type="submit" disabled={!title.trim()}>
            {t("mentoring.library.create")}
          </Button>
        </form>
      )}
      <ErrorText error={error} />
      {remove.pending && <ConfirmRemove item={remove.pending} onConfirm={remove.confirm} onCancel={remove.cancel} />}
      {docs === undefined ? (
        <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>
      ) : docs.length === 0 ? (
        <p className="rounded-xl border border-[#e1e8f3] bg-white p-4 text-sm text-[#5b6b84]">
          {t("mentoring.library.noDocs")}
        </p>
      ) : (
        <ItemList workspace={w} items={docs} onRemove={remove.ask} />
      )}
    </div>
  );
}

/** Whiteboards (free drawing) and diagrams (mind maps, flowcharts, Kanban …) of the two. */
export function WorkspaceBoards({ workspace: w }: { workspace: MentoringWorkspace }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const { items, error, setError, load } = useLibrary(w.id);
  const remove = useRemove(w.id, setError, load);
  const [busy, setBusy] = useState<string | null>(null);
  if (!session) return null;
  const boards = items?.filter((i) => i.kind !== "doc");
  const lib = api.mentoringLibrary(session.token, w.id);

  async function create(what: "whiteboard" | Template) {
    setBusy(what);
    setError(null);
    try {
      if (what === "whiteboard") {
        const { whiteboard } = await lib.createWhiteboard({ title: t("mentoring.library.newWhiteboardTitle") });
        router.push(hrefOf(w.id, { kind: "whiteboard", id: whiteboard.id }));
      } else {
        const { diagram } = await lib.createDiagram({ title: t(`diagrams.types.${what}`), type: TEMPLATE_TYPE[what] });
        router.push(hrefOf(w.id, { kind: "diagram", id: diagram.id }));
      }
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[#5b6b84]">{t("mentoring.library.boardsIntro")}</p>
      <ErrorText error={error} />
      {remove.pending && <ConfirmRemove item={remove.pending} onConfirm={remove.confirm} onCancel={remove.cancel} />}
      {boards === undefined ? (
        <p className="text-sm text-[#5b6b84]">{t("common.loading")}</p>
      ) : boards.length === 0 ? (
        <p className="rounded-xl border border-[#e1e8f3] bg-white p-4 text-sm text-[#5b6b84]">
          {t("mentoring.library.noBoards")}
        </p>
      ) : (
        <ItemList workspace={w} items={boards} onRemove={remove.ask} />
      )}
      {w.status === "active" && (
        <section className="space-y-3 rounded-xl border border-[#e1e8f3] bg-white p-4">
          <h3 className="text-sm font-semibold">{t("mentoring.library.newBoard")}</h3>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            <li>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void create("whiteboard")}
                className="flex w-full flex-col overflow-hidden rounded-lg border border-[#e1e8f3] text-left text-sm hover:border-teal-500 disabled:opacity-60"
              >
                <span className="grid aspect-[200/110] w-full place-items-center bg-[#f4f7fb] text-[#8aa0bf]">
                  <WorkspaceIcon name="pen" className="size-8" />
                </span>
                <span className="px-2 py-1.5 font-medium">{t("mentoring.library.kinds.whiteboard")}</span>
              </button>
            </li>
            {TEMPLATES.map((tpl) => (
              <li key={tpl}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void create(tpl)}
                  className="flex w-full flex-col overflow-hidden rounded-lg border border-[#e1e8f3] text-left text-sm hover:border-teal-500 disabled:opacity-60"
                >
                  <DiagramThumb type={tpl} className="block aspect-[200/110] w-full bg-[#f4f7fb]" />
                  <span className="px-2 py-1.5 font-medium">{t(`diagrams.types.${tpl}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
