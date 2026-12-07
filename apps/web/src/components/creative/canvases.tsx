"use client";
// A room's canvases (ADR 0097, 0103): one's own, the class's, the groups' and others', and the trainer's boards.
import { useCallback, useEffect, useState } from "react";
import type {
  CreativeArtifact,
  CreativeBoardInfo,
  CreativeBoardKind,
  CreativeCanvases,
  CreativeMember,
  CreativeSpace,
} from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { readChoice, writeChoice } from "@/lib/device-storage";
import { CreativeCanvasBoard } from "./canvas-board";
import { HelpTip } from "./help-tip";
import { askConfirm } from "@/components/dialogs";

/** A canvas one may open, with what it is and what one may do on it (ADR 0103). */
interface Entry {
  canvas: CreativeArtifact;
  label: string;
  section: "own" | "class" | "groups" | "others";
  kind: string;
  rights: string;
  board: CreativeBoardInfo | null;
}

/**
 * The room's canvases (ADR 0097, 0103): one's sketchbook, the boards the trainer set up (personal,
 * for the whole class, presentation), the groups' canvases, and others' one may see. A sign above
 * the canvas says which kind it is and who works on it; trainers set boards up here.
 */
export function CreativeCanvases({
  token,
  space,
  members,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const key = "academy.creative.canvas." + space.id;
  const manage =
    space.membershipStatus === "active" && ["owner", "trainer"].includes(space.myRole) && space.status === "active";
  const [data, setData] = useState<CreativeCanvases | null>(null),
    [chosen, setChosen] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<CreativeSpace[]>([]),
    [form, setForm] = useState<CreativeBoardInfo | "new" | null>(null);
  const open = space.defaultWorkMode === "open";
  const entries = data ? entriesOf(data, open, t) : [];
  const load = useCallback(
    async (pick?: (r: CreativeCanvases) => string | undefined) => {
      const r = await api.creative(token).canvases(space.id);
      setData(r);
      const all = entriesOf(r, open, t).map((e) => e.canvas.id);
      // A canvas asked for (a new board, or "My canvases" in the address), else the one opened last in this session (ADR 0314).
      const wanted = new URLSearchParams(window.location.search).get("canvas");
      const saved = readChoice(key);
      const asked =
        pick?.(r) ?? (wanted === "mine" ? r.mine?.id : wanted === "class" ? r.classCanvas?.id : (wanted ?? undefined));
      setChosen((current) => [asked, current, saved].find((id) => id && all.includes(id)) ?? all[0] ?? null);
    },
    [token, space.id, open, key, t],
  );
  useEffect(() => {
    let live = true;
    load().catch((e) => {
      if (live) setError(errorText(e));
    });
    // The other class rooms, to change class without going back to the overview.
    void api
      .creative(token)
      .list(space.scope)
      .then(
        (r) => {
          if (live) setRooms(r.spaces.filter((s) => s.kind === "class" && s.status === "active"));
        },
        () => {},
      );
    return () => {
      live = false;
    };
  }, [token, space.scope, load, errorText]);
  const choose = (id: string) => {
    setChosen(id);
    setForm(null);
    writeChoice(key, id);
  };
  const current = entries.find((e) => e.canvas.id === chosen) ?? null;
  const sections = (["own", "class", "groups", "others"] as const)
    .map((s) => [s, entries.filter((e) => e.section === s)] as const)
    .filter(([, list]) => list.length);
  const targets = entries
    .filter((e) => e.canvas.editable && e.canvas.id !== chosen)
    .map((e) => ({ id: e.canvas.id, label: e.label }));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {rooms.length > 1 && (
          <Select
            value={space.id}
            onChange={(e) => window.location.assign(`/creative/${e.target.value}`)}
            aria-label={t("creative.canvasPreview.chooseClass")}
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.className ?? r.title}
              </option>
            ))}
          </Select>
        )}
        {data && (
          <Select
            value={chosen ?? ""}
            onChange={(e) => choose(e.target.value)}
            aria-label={t("creative.canvasPreview.choose")}
          >
            {sections.map(([s, list]) => (
              <optgroup key={s} label={t(`creative.canvasPreview.sections.${s}`)}>
                {list.map((e) => (
                  <option key={e.canvas.id} value={e.canvas.id}>
                    {e.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        )}
        {current && (
          <span className="flex items-center gap-2 text-xs text-slate-600">
            <Badge>{current.kind}</Badge>
            {current.rights}
          </span>
        )}
        <HelpTip text={t("creative.canvasPreview.help")} />
        <span className="flex-1" />
        {manage && current?.board && (
          <Button variant="ghost" onClick={() => setForm(current.board)}>
            {t("creative.canvasPreview.editBoard")}
          </Button>
        )}
        {manage && (
          <Button variant="secondary" onClick={() => setForm("new")}>
            {t("creative.canvasPreview.newBoard")}
          </Button>
        )}
      </div>
      {form && (
        <BoardForm
          token={token}
          space={space}
          members={members}
          board={form === "new" ? null : form}
          close={() => setForm(null)}
          done={(boardId) => {
            setForm(null);
            load((r) => {
              const b = r.boards.find((x) => x.board.id === boardId);
              return b?.canvas?.id ?? b?.mine?.id;
            }).catch((e) => setError(errorText(e)));
          }}
        />
      )}
      <ErrorText error={error} />
      {chosen ? (
        <div className="min-h-0 flex-1">
          <CreativeCanvasBoard
            key={chosen}
            token={token}
            spaceId={space.id}
            artifactId={chosen}
            targets={targets}
            own={
              !!current?.canvas.mine &&
              current.canvas.canvasRole === "person" &&
              ["owner", "trainer", "student"].includes(space.myRole)
            }
          />
        </div>
      ) : (
        data && <p className="text-sm text-slate-500">{t("creative.canvasPreview.none")}</p>
      )}
    </div>
  );
}

function entriesOf(data: CreativeCanvases, open: boolean, t: ReturnType<typeof useI18n>["t"]): Entry[] {
  const k = (s: string) => t(`creative.canvasPreview.kinds.${s}` as never),
    r = (s: string, values?: Record<string, string>) =>
      t(`creative.canvasPreview.rights.${s}` as never, values as never);
  return [...ownAndClassEntries(data, open, t, k, r), ...groupAndOtherEntries(data, t, k, r)];
}

/** Names a canvas kind. */
type KindName = (s: string) => string;
/** Names what one may do on a canvas. */
type RightsName = (s: string, values?: Record<string, string>) => string;

/** One's own canvases (sketchbook, personal boards), then the class's (class canvas, shared boards). */
function ownAndClassEntries(
  data: CreativeCanvases,
  open: boolean,
  t: ReturnType<typeof useI18n>["t"],
  k: KindName,
  r: RightsName,
): Entry[] {
  const out: Entry[] = [];
  if (data.mine)
    out.push({
      canvas: data.mine,
      label: t("creative.canvasPreview.mine"),
      section: "own",
      kind: k("sketchbook"),
      rights: r(open ? "ownOpen" : "own"),
      board: null,
    });
  for (const { board, mine } of data.boards)
    if (board.kind === "person" && mine)
      out.push({
        canvas: mine,
        label: board.title,
        section: "own",
        kind: k("person"),
        rights: r(open ? "ownOpen" : "own"),
        board,
      });
  if (data.classCanvas)
    out.push({
      canvas: data.classCanvas,
      label: t("creative.canvasPreview.classCanvas"),
      section: "class",
      kind: k("class"),
      rights: r("all"),
      board: null,
    });
  for (const { board, canvas } of data.boards)
    if (board.kind !== "person" && canvas)
      out.push({
        canvas,
        label: board.title,
        section: "class",
        kind: k(board.kind),
        board,
        rights: board.kind === "class" ? r("all") : canvas.editable ? r("mayAdd") : r("viewOnly"),
      });
  return out;
}

/** The groups' canvases, then the others' sketchbooks and personal boards. */
function groupAndOtherEntries(
  data: CreativeCanvases,
  t: ReturnType<typeof useI18n>["t"],
  k: KindName,
  r: RightsName,
): Entry[] {
  const out: Entry[] = [];
  for (const g of data.groups)
    out.push({
      canvas: g.canvas,
      label: g.groupName ? `${g.groupName}${g.projectTitle ? " · " + g.projectTitle : ""}` : g.canvas.title,
      section: "groups",
      kind: k("group"),
      rights: g.canvas.editable ? r("group") : r("viewOnly"),
      board: null,
    });
  const nobody = t("creative.artifacts.formerMember");
  for (const p of data.people)
    out.push({
      canvas: p.canvas,
      label: `${t("creative.canvasPreview.mine")} · ${p.name ?? nobody}`,
      section: "others",
      kind: k("sketchbook"),
      rights: r("theirs", { name: p.name ?? nobody }),
      board: null,
    });
  for (const { board, people } of data.boards)
    for (const p of people)
      out.push({
        canvas: p.canvas,
        label: `${board.title} · ${p.name ?? nobody}`,
        section: "others",
        kind: k("person"),
        rights: r("theirs", { name: p.name ?? nobody }),
        board,
      });
  return out;
}

/** Setting up or changing a board: its title, its kind, and for a presentation who may add to it. */
function BoardForm({
  token,
  space,
  members,
  board,
  close,
  done,
}: {
  token: string;
  space: CreativeSpace;
  members: CreativeMember[];
  board: CreativeBoardInfo | null;
  close: () => void;
  done: (boardId: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [title, setTitle] = useState(board?.title ?? ""),
    [kind, setKind] = useState<CreativeBoardKind>(board?.kind ?? "person");
  const [everyone, setEveryone] = useState(board?.everyoneAdds ?? false),
    [writers, setWriters] = useState<string[]>(board?.writerIds ?? []);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const people = members.filter((m) => m.status === "active" && m.role === "student");
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      done(await action());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const client = api.creative(token);
  const save = () =>
    run(async () =>
      board
        ? (await client.changeBoard(space.id, board.id, {
            title,
            ...(kind === "presentation" ? { everyoneAdds: everyone, writerIds: writers } : {}),
          }),
          board.id)
        : (await client.addBoard(space.id, { title, kind, everyoneAdds: everyone, writerIds: writers })).board.id,
    );
  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("creative.canvasPreview.boardTitle")}>
          <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("creative.canvasPreview.boardKind")}>
          <Select value={kind} disabled={!!board} onChange={(e) => setKind(e.target.value as CreativeBoardKind)}>
            {(["person", "class", "presentation"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`creative.canvasPreview.boardKinds.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {kind === "presentation" && (
        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">{t("creative.canvasPreview.whoAdds")}</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
            {t("creative.canvasPreview.everyoneAdds")}
          </label>
          {!everyone && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {people.map((m) => (
                <label key={m.id} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={writers.includes(m.id)}
                    onChange={(e) => setWriters((w) => (e.target.checked ? [...w, m.id] : w.filter((x) => x !== m.id)))}
                  />
                  {m.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy}>
          {t(board ? "creative.canvasPreview.saveBoard" : "creative.canvasPreview.createBoard")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>
          {t("creative.canvasPreview.cancel")}
        </Button>
        {board && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (await askConfirm(t("creative.canvasPreview.removeConfirm")))
                void run(async () => {
                  await client.changeBoard(space.id, board.id, { archived: true });
                  return board.id;
                });
            }}
          >
            {t("creative.canvasPreview.removeBoard")}
          </Button>
        )}
      </div>
    </form>
  );
}
