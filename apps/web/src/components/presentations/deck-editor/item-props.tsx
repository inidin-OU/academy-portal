// The properties panel's fields for each kind of item on a slide: text, table, picture, presenter,
// placeholder, sound or film, board and shape.
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, richLines, type DeckItem } from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import { tableLines } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { tableColumns } from "../deck-item";
import type { DeckActions } from "./deck-actions";
import { ColourField, SMALL, Stepper } from "./toolbar-parts";
import type { DeckMedia, Snap } from "./use-deck-media";

type Of<T extends DeckItem["type"]> = Extract<DeckItem, { type: T }>;
type Update = (id: string, patch: Partial<DeckItem>) => void;

function TextProps({
  target,
  editing,
  startEditing,
  update,
}: {
  target: Of<"text">;
  editing: string | null;
  startEditing: (id: string) => void;
  update: Update;
}) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-xs text-slate-500">{t("studio.presentations.props.textHint")}</p>
      {editing !== target.id && (
        <Button variant="secondary" className={SMALL} onClick={() => startEditing(target.id)}>
          {t("studio.presentations.props.editText")}
        </Button>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("studio.presentations.props.fontSize")}>
          <Input
            type="number"
            min={4}
            max={2000}
            value={Math.round(target.fontSize)}
            onChange={(e) =>
              update(target.id, {
                fontSize: Math.max(4, Math.min(2000, Number(e.target.value) || 4)),
              })
            }
          />
        </Field>
        <Field label={t("studio.presentations.props.align")}>
          <Select
            value={target.align}
            onChange={(e) => update(target.id, { align: e.target.value as "left" | "center" | "right" })}
          >
            <option value="left">{t("studio.presentations.props.left")}</option>
            <option value="center">{t("studio.presentations.props.center")}</option>
            <option value="right">{t("studio.presentations.props.right")}</option>
          </Select>
        </Field>
      </div>
      <ColourField
        label={t("studio.presentations.props.color")}
        value={target.color}
        onChange={(v) => v && update(target.id, { color: v })}
      />
      {target.parent && target.doc && richLines(target.doc) > 1 && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-brand-600"
            checked={target.build === "lines"}
            onChange={(e) =>
              update(target.id, {
                build: e.target.checked ? "lines" : undefined,
                disappear: undefined,
              })
            }
          />
          <span>
            {t("studio.presentations.props.byLine")}
            <span className="block text-xs text-slate-500">
              {t("studio.presentations.props.byLineHint", { count: richLines(target.doc) })}
            </span>
          </span>
        </label>
      )}
    </>
  );
}

function TableProps({
  target,
  editing,
  startEditing,
  update,
  sizeTable,
}: {
  target: Of<"table">;
  editing: string | null;
  startEditing: (id: string) => void;
  update: Update;
  sizeTable: DeckActions["sizeTable"];
}) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-xs text-slate-500">{t("studio.presentations.table.hint")}</p>
      {editing !== target.id && (
        <Button variant="secondary" className={SMALL} onClick={() => startEditing(target.id)}>
          {t("studio.presentations.table.edit")}
        </Button>
      )}
      <div className="space-y-1.5">
        <Stepper
          label={t("studio.presentations.table.rows")}
          value={target.rows.length}
          max={MAX_TABLE_ROWS}
          onChange={(n) => sizeTable(target, n, tableColumns(target).length)}
        />
        <Stepper
          label={t("studio.presentations.table.columns")}
          value={tableColumns(target).length}
          max={MAX_TABLE_COLUMNS}
          onChange={(n) => sizeTable(target, target.rows.length, n)}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={target.header}
          onChange={(e) => update(target.id, { header: e.target.checked })}
        />
        {t("studio.presentations.table.header")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={target.stripes}
          onChange={(e) => update(target.id, { stripes: e.target.checked })}
        />
        {t("studio.presentations.table.stripes")}
      </label>
      <Field label={t("studio.presentations.props.fontSize")}>
        <Input
          type="number"
          min={4}
          max={2000}
          value={Math.round(target.fontSize)}
          onChange={(e) =>
            update(target.id, {
              fontSize: Math.max(4, Math.min(2000, Number(e.target.value) || 4)),
            })
          }
        />
      </Field>
      <ColourField
        label={t("studio.presentations.props.color")}
        value={target.color}
        onChange={(v) => v && update(target.id, { color: v })}
      />
      <ColourField
        label={t("studio.presentations.table.accent")}
        value={target.accent}
        onChange={(v) => v && update(target.id, { accent: v })}
      />
      {target.parent && tableLines(target) > 1 && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-brand-600"
            checked={target.build === "lines"}
            onChange={(e) =>
              update(target.id, {
                build: e.target.checked ? "lines" : undefined,
                disappear: undefined,
              })
            }
          />
          <span>
            {t("studio.presentations.table.byRow")}
            <span className="block text-xs text-slate-500">
              {t("studio.presentations.table.byRowHint", { count: tableLines(target) })}
            </span>
          </span>
        </label>
      )}
    </>
  );
}

function AvatarProps({
  target,
  update,
  setPresenterDialog,
  presenterEverywhere,
}: {
  target: Of<"avatar">;
  update: Update;
  setPresenterDialog: (open: boolean) => void;
  presenterEverywhere: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-xs text-slate-500">{t("studio.presentations.presenter.placeHint")}</p>
      <Field label={t("studio.presentations.props.shape")}>
        <Select
          value={target.shape}
          onChange={(e) => update(target.id, { shape: e.target.value as "circle" | "rounded" })}
        >
          <option value="circle">{t("studio.presentations.props.circle")}</option>
          <option value="rounded">{t("studio.presentations.presenter.rounded")}</option>
        </Select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className={SMALL} onClick={() => setPresenterDialog(true)}>
          {t("studio.presentations.presenter.change")}
        </Button>
        <Button variant="ghost" className={SMALL} onClick={presenterEverywhere}>
          {t("studio.presentations.presenter.everywhere")}
        </Button>
      </div>
    </>
  );
}

function MediaProps({ target, update }: { target: Of<"media">; update: Update }) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-xs text-slate-500">{t(`studio.presentations.media.hint.${target.kind}`)}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={target.autoplay}
          onChange={(e) => update(target.id, { autoplay: e.target.checked })}
        />
        {t("studio.presentations.media.autoplay")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={target.loop}
          onChange={(e) => update(target.id, { loop: e.target.checked })}
        />
        {t("studio.presentations.media.loop")}
      </label>
    </>
  );
}

function BoardProps({
  target,
  busy,
  setEditBoard,
  takeBoard,
}: {
  target: Of<"board">;
  busy: string | null;
  setEditBoard: (board: { ref: string; item: string }) => void;
  takeBoard: (s: Snap) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <p className="text-xs text-slate-500">
        {t(`studio.presentations.boards.hint.${target.source}`, { title: target.title })}
      </p>
      <div className="flex flex-wrap gap-2">
        {target.source === "whiteboard" ? (
          <Button
            variant="secondary"
            className={SMALL}
            onClick={() => setEditBoard({ ref: target.ref, item: target.id })}
          >
            {t("studio.presentations.boards.editWhiteboard")}
          </Button>
        ) : (
          <a
            href={`/diagrams/${target.ref}`}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
          >
            {t("studio.presentations.boards.openDiagram")}
          </a>
        )}
        <Button
          variant="secondary"
          className={SMALL}
          disabled={busy !== null}
          onClick={() => takeBoard({ source: target.source, ref: target.ref, item: target.id })}
        >
          {t("studio.presentations.boards.refresh")}
        </Button>
      </div>
    </>
  );
}

function ShapeProps({ target, update }: { target: Of<"shape">; update: Update }) {
  const { t } = useI18n();
  return (
    <>
      <ColourField
        label={t("studio.presentations.props.stroke")}
        value={target.stroke}
        onChange={(v) => v && update(target.id, { stroke: v })}
      />
      {target.shape !== "line" ? (
        <ColourField
          label={t("studio.presentations.props.fill")}
          value={target.fill}
          noneLabel={t("studio.presentations.props.noFill")}
          onChange={(v) => update(target.id, { fill: v })}
        />
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={target.flip}
            onChange={(e) => update(target.id, { flip: e.target.checked })}
          />
          {t("studio.presentations.props.flip")}
        </label>
      )}
    </>
  );
}

export interface ItemPropsProps {
  target: DeckItem;
  editing: string | null;
  startEditing: (id: string) => void;
  update: Update;
  actions: Pick<DeckActions, "sizeTable" | "presenterEverywhere">;
  media: Pick<DeckMedia, "chooseFor" | "setEditBoard" | "takeBoard" | "busy">;
  setPresenterDialog: (open: boolean) => void;
}

/** The fields of the selected item's own kind (a slide's are in FrameProps). */
export function ItemProps({
  target,
  editing,
  startEditing,
  update,
  actions,
  media,
  setPresenterDialog,
}: ItemPropsProps) {
  const { t } = useI18n();
  return (
    <>
      {target.type === "text" && (
        <TextProps target={target} editing={editing} startEditing={startEditing} update={update} />
      )}
      {target.type === "table" && (
        <TableProps
          target={target}
          editing={editing}
          startEditing={startEditing}
          update={update}
          sizeTable={actions.sizeTable}
        />
      )}
      {target.type === "image" && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={!!target.cover}
            onChange={(e) => update(target.id, { cover: e.target.checked || undefined })}
          />
          {t("studio.presentations.props.cover")}
        </label>
      )}
      {target.type === "avatar" && (
        <AvatarProps
          target={target}
          update={update}
          setPresenterDialog={setPresenterDialog}
          presenterEverywhere={actions.presenterEverywhere}
        />
      )}
      {target.type === "slot" && (
        <>
          <p className="text-xs text-slate-500">{t("studio.presentations.slot.hint")}</p>
          <Button variant="secondary" className={SMALL} onClick={() => media.chooseFor(target.id, target.accept)}>
            {t(target.accept === "image" ? "studio.presentations.slot.image" : "studio.presentations.slot.media")}
          </Button>
        </>
      )}
      {target.type === "media" && <MediaProps target={target} update={update} />}
      {target.type === "board" && (
        <BoardProps target={target} busy={media.busy} setEditBoard={media.setEditBoard} takeBoard={media.takeBoard} />
      )}
      {target.type === "shape" && <ShapeProps target={target} update={update} />}
    </>
  );
}
