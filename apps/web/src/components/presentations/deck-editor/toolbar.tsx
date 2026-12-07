// The editor's toolbar: new slides and designs, content to add, arranging, Undo, the save state and the
// view; and the line under it (the text toolbar while a text is edited, else a tip).
import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { CanvasDeck, DeckItem, SlideDesign } from "@academy/contracts";
import { AiUploadCheck } from "@/components/ai-upload";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { PASTELS, layouts } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { DesignPreview, useDesignName } from "../design-preview";
import { RichToolbar } from "../rich-editor";
import type { DeckActions } from "./deck-actions";
import { GROUP, Icon, LayoutThumb, Menu, SMALL, Tool } from "./toolbar-parts";
import type { DeckDocument } from "./use-deck-document";
import type { DeckMedia } from "./use-deck-media";

const MEDIA_TYPES = "audio/*,video/*";

export type ToolbarMenu = "slides" | "shapes" | "design" | null;

/** The designs the deck can be put under (the Academy's, and the organisation's own). */
export function useSlideDesigns(session: { token: string } | null) {
  const [designs, setDesigns] = useState<SlideDesign[]>([]);
  useEffect(() => {
    if (!session) return;
    api.slideDesigns(session.token).then(
      (c) => setDesigns(c.designs),
      () => setDesigns([]),
    );
  }, [session]);
  return designs;
}

interface MenuState {
  menu: ToolbarMenu;
  setMenu: (menu: ToolbarMenu) => void;
}

/** The menus for a new slide (layout and colour) and for the deck's design. */
function SlideMenus({
  deck,
  designs,
  newFill,
  setNewFill,
  menu,
  setMenu,
  actions,
}: MenuState & {
  deck: CanvasDeck;
  designs: SlideDesign[];
  newFill: string;
  setNewFill: (fill: string) => void;
  actions: Pick<DeckActions, "addSlide" | "chooseDesign">;
}) {
  const { t } = useI18n();
  const designName = useDesignName();
  return (
    <>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menu === "slides"}
          onClick={() => setMenu(menu === "slides" ? null : "slides")}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-sky-500/20 hover:brightness-105"
        >
          <Icon name="plus" />
          {t("studio.presentations.layouts.new")}
        </button>
        <Menu open={menu === "slides"} onClose={() => setMenu(null)} className="w-[min(92vw,40rem)]">
          <div className={`mb-3 flex flex-wrap items-center gap-2 ${deck.design ? "hidden" : ""}`}>
            <span className="text-xs font-semibold text-slate-500">{t("studio.presentations.layouts.colour")}</span>
            {PASTELS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                aria-pressed={newFill === c}
                onClick={() => setNewFill(c)}
                className={`size-6 rounded-full border border-slate-300 dark:border-slate-600 ${newFill === c ? "ring-2 ring-sky-500 ring-offset-2 dark:ring-offset-slate-900" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
          <div className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3 md:grid-cols-4">
            {layouts.map((l) => (
              <button
                key={l}
                type="button"
                role="menuitem"
                onClick={() => actions.addSlide(l)}
                className="group space-y-1.5 rounded-xl p-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-800"
              >
                <LayoutThumb layout={l} fill={newFill} design={deck.design} />
                <span className="block text-xs font-medium text-slate-700 group-hover:text-sky-700 dark:text-slate-300">
                  {t(`studio.presentations.layouts.${l}`)}
                </span>
              </button>
            ))}
          </div>
        </Menu>
      </div>

      {designs.length > 0 && (
        <div className="relative">
          <Button
            variant="secondary"
            className="px-3 py-2 text-xs"
            aria-haspopup="menu"
            aria-expanded={menu === "design"}
            onClick={() => setMenu(menu === "design" ? null : "design")}
          >
            {t("studio.presentations.designs.editor")}
            {deck.design && <span className="font-normal text-slate-500">· {designName(deck.design)}</span>}
          </Button>
          <Menu open={menu === "design"} onClose={() => setMenu(null)} className="w-[min(92vw,34rem)]">
            <p className="mb-3 text-xs text-slate-500">{t("studio.presentations.designs.applyHint")}</p>
            <div className="grid grid-cols-2 gap-3">
              {designs.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  role="menuitem"
                  onClick={() => actions.chooseDesign(d)}
                  className={`space-y-1.5 rounded-xl p-1.5 text-left hover:bg-sky-50 dark:hover:bg-slate-800 ${deck.design?.id === d.id ? "ring-2 ring-teal-500" : ""}`}
                >
                  <DesignPreview design={d} title={designName(d)} />
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{designName(d)}</span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                onClick={() => actions.chooseDesign(null)}
                className="rounded-xl border border-dashed border-slate-300 p-3 text-left text-xs font-medium text-slate-600 hover:bg-sky-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t("studio.presentations.designs.none")}
              </button>
            </div>
          </Menu>
        </div>
      )}
    </>
  );
}

/** What to add to the slide: text, table, picture, sound or film, shapes, diagram, whiteboard, presenter; and the hidden file fields. */
function AddTools({
  placing,
  setPlacing,
  menu,
  setMenu,
  actions,
  media,
}: MenuState & {
  placing: "text" | null;
  setPlacing: (placing: "text" | null) => void;
  actions: Pick<DeckActions, "addTable" | "add" | "addPresenter">;
  media: Pick<
    DeckMedia,
    | "pickImage"
    | "pickMedia"
    | "setPicker"
    | "aiUpload"
    | "setAiUpload"
    | "imageInput"
    | "mediaInput"
    | "imageChosen"
    | "mediaChosen"
  >;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className={GROUP}>
        <Tool
          icon="text"
          label={t("studio.presentations.editor.text")}
          pressed={placing === "text"}
          onClick={() => setPlacing(placing ? null : "text")}
        />
        <Tool icon="table" label={t("studio.presentations.editor.table")} onClick={actions.addTable} />
        <Tool icon="image" label={t("studio.presentations.editor.image")} onClick={media.pickImage} />
        <Tool icon="media" label={t("studio.presentations.editor.media")} onClick={media.pickMedia} />
        <div className="relative">
          <Tool
            icon="shapes"
            label={t("studio.presentations.editor.shapes")}
            pressed={menu === "shapes"}
            onClick={() => setMenu(menu === "shapes" ? null : "shapes")}
          />
          <Menu open={menu === "shapes"} onClose={() => setMenu(null)} className="flex w-44 flex-col gap-1 p-2">
            {(["rect", "ellipse", "line", "frame"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="menuitem"
                onClick={() => actions.add(k)}
                className="rounded-lg px-3 py-2 text-left text-sm hover:bg-sky-50 dark:hover:bg-slate-800"
              >
                {t(`studio.presentations.editor.${k}`)}
              </button>
            ))}
          </Menu>
        </div>
        <Tool
          icon="diagram"
          label={t("studio.presentations.editor.diagram")}
          onClick={() => media.setPicker("diagram")}
        />
        <Tool
          icon="whiteboard"
          label={t("studio.presentations.editor.whiteboard")}
          onClick={() => media.setPicker("whiteboard")}
        />
        <Tool icon="avatar" label={t("studio.presentations.editor.avatar")} onClick={actions.addPresenter} />
      </div>
      <AiUploadCheck checked={media.aiUpload} onChange={media.setAiUpload} className="max-w-[11rem] px-1" />
      <input
        ref={media.imageInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          media.imageChosen(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={media.mediaInput}
        type="file"
        accept={MEDIA_TYPES}
        className="hidden"
        onChange={(e) => {
          media.mediaChosen(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
}

export interface ToolbarProps extends MenuState {
  doc: Pick<DeckDocument, "deck" | "history" | "undo" | "redo" | "saveState">;
  actions: Pick<
    DeckActions,
    "addSlide" | "chooseDesign" | "addTable" | "add" | "addPresenter" | "duplicate" | "layer" | "remove"
  >;
  media: ToolbarMediaProps;
  designs: SlideDesign[];
  newFill: string;
  setNewFill: (fill: string) => void;
  placing: "text" | null;
  setPlacing: (placing: "text" | null) => void;
  sel: DeckItem | null;
  panel: boolean;
  setPanel: (panel: boolean) => void;
  full: boolean;
  toggleFull: () => void;
  present: () => void;
}
type ToolbarMediaProps = Parameters<typeof AddTools>[0]["media"] & Pick<DeckMedia, "busy">;

/** Toolbar: slides and content, arranging, view. */
export function Toolbar(props: ToolbarProps) {
  const { doc, actions, sel, panel, full, menu, setMenu } = props;
  const { t } = useI18n();
  const { deck, history, saveState } = doc;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SlideMenus
        deck={deck}
        designs={props.designs}
        newFill={props.newFill}
        setNewFill={props.setNewFill}
        menu={menu}
        setMenu={setMenu}
        actions={actions}
      />
      <AddTools
        placing={props.placing}
        setPlacing={props.setPlacing}
        menu={menu}
        setMenu={setMenu}
        actions={actions}
        media={props.media}
      />

      <div className={GROUP}>
        <Tool
          short
          icon="copy"
          label={t("studio.presentations.editor.duplicate")}
          onClick={actions.duplicate}
          disabled={!sel}
        />
        <Tool
          short
          icon="up"
          label={t("studio.presentations.editor.forward")}
          onClick={() => actions.layer(1)}
          disabled={!sel}
        />
        <Tool
          short
          icon="down"
          label={t("studio.presentations.editor.backward")}
          onClick={() => actions.layer(-1)}
          disabled={!sel}
        />
        <Tool
          short
          danger
          icon="trash"
          label={t("studio.presentations.editor.remove")}
          onClick={actions.remove}
          disabled={!sel}
        />
        <Tool short icon="undo" label={t("studio.editor.undo")} onClick={doc.undo} disabled={!history.past.length} />
        <Tool short icon="redo" label={t("studio.editor.redo")} onClick={doc.redo} disabled={!history.future.length} />
      </div>

      <span className="flex-1" />
      <span className="text-xs text-slate-500" role="status">
        {props.media.busy ??
          (saveState === "saved"
            ? t("studio.presentations.editor.saved")
            : saveState === "error"
              ? t("studio.presentations.editor.saveFailed")
              : t("studio.presentations.editor.saving"))}
      </span>
      <div className={GROUP}>
        <Tool
          short
          icon="panel"
          label={t(panel ? "studio.presentations.editor.hidePanel" : "studio.presentations.editor.showPanel")}
          pressed={panel}
          onClick={() => props.setPanel(!panel)}
        />
        <Tool
          short
          icon={full ? "shrink" : "expand"}
          label={t(full ? "studio.presentations.editor.exitFullscreen" : "studio.presentations.editor.fullscreen")}
          onClick={props.toggleFull}
        />
      </div>
      <Button
        className={`${SMALL} inline-flex items-center gap-1.5`}
        onClick={props.present}
        disabled={!deck.path.length}
      >
        <Icon name="play" className="size-3.5" />
        {t("studio.presentations.editor.present")}
      </Button>
    </div>
  );
}

/** Under the toolbar: the text toolbar while a text is edited, else what a drag or click does now. */
export function EditHint({
  richEditor,
  finishEditing,
  placing,
  focus,
}: {
  richEditor: Editor | null;
  finishEditing: () => void;
  placing: "text" | null;
  focus: string | null;
}) {
  const { t } = useI18n();
  return richEditor ? (
    <div className="flex flex-wrap items-center gap-2">
      <RichToolbar editor={richEditor} />
      <Button variant="secondary" className={SMALL} onClick={finishEditing}>
        {t("studio.presentations.rich.done")}
      </Button>
    </div>
  ) : (
    <p className="text-xs text-slate-500">
      {placing === "text"
        ? t("studio.presentations.editor.drawText")
        : t(focus ? "studio.presentations.focus.tip" : "studio.presentations.editor.tip")}
    </p>
  );
}
