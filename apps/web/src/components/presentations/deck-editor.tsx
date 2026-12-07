"use client";

// The canvas editor of presentations. It puts together the parts in ./deck-editor/: the deck and its
// saving, the camera, the selection and open slide, media, the pointer and keys, toolbar, canvas, panel.
import { useState } from "react";
import type { CanvasDeck, DeckVideo } from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { PASTELS, framesOf } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Canvas } from "./deck-editor/canvas";
import { deckActions } from "./deck-editor/deck-actions";
import { DeckDialogs } from "./deck-editor/deck-dialogs";
import { shownSlideId, titleOf } from "./deck-editor/deck-ops";
import { SidePanel } from "./deck-editor/side-panel";
import { EditHint, Toolbar, useSlideDesigns, type ToolbarMenu } from "./deck-editor/toolbar";
import { useCanvasPointer } from "./deck-editor/use-canvas-pointer";
import { useDeckCamera } from "./deck-editor/use-deck-camera";
import { useDeckDocument } from "./deck-editor/use-deck-document";
import { useDeckMedia } from "./deck-editor/use-deck-media";
import { usePresenting } from "./deck-editor/use-presenting";
import { useSlideFocus } from "./deck-editor/use-slide-focus";

/**
 * The canvas editor: drag empty space to move around, wheel or two fingers to zoom; select an
 * item to move, resize (corner handle) or turn it (top handle). Frames are the stops of the
 * presentation (its slides); what lies on a slide belongs to it and moves with it, and its clicks
 * say when it appears and disappears. Changes save on their own.
 */
export function DeckEditor({
  presentationId,
  initial,
  imageBase,
  videos: initialVideos = {},
}: {
  presentationId: string;
  initial: CanvasDeck;
  imageBase: string;
  videos?: Record<string, DeckVideo>;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const doc = useDeckDocument({ presentationId, initial, session, errorText });
  const { deck, deckRef, change } = doc;
  const cam = useDeckCamera(deck);
  const { camera, setCamera, size } = cam;
  const { editing, finishEditing } = doc;
  const slide = useSlideFocus({ deck, deckRef, camera, setCamera, size, editing, finishEditing });
  const { selected, setSelected, focus } = slide;
  /** "text": the next drag on the canvas draws a text box. */
  const [placing, setPlacing] = useState<"text" | null>(null);
  const [menu, setMenu] = useState<ToolbarMenu>(null);
  const [newFill, setNewFill] = useState<string>(PASTELS[0]);
  const [panel, setPanel] = useState(true);
  /** What the side panel shows: the selection's properties and the path, or the slide assistant. */
  const [side, setSide] = useState<"props" | "assistant">("props");
  const [presenterDialog, setPresenterDialog] = useState(false);

  const sel = deck.items.find((i) => i.id === selected) ?? null;
  const actions = deckActions({ ...doc, ...cam, ...slide, sel, newFill, t, setMenu, setPresenterDialog });
  const { insert } = actions;
  const media = useDeckMedia({
    ...doc,
    ...cam,
    insert,
    setSelected,
    presentationId,
    initialVideos,
    session,
    t,
    locale,
    errorText,
  });
  const designs = useSlideDesigns(session);
  const startEditing = (id: string) => {
    doc.beginEditing(id);
    setSelected(id);
    setPlacing(null);
  };
  const pointer = useCanvasPointer({
    ...doc,
    ...cam,
    ...slide,
    ...actions,
    ...media,
    sel,
    startEditing,
    placing,
    setPlacing,
  });
  const { presenting, present, stopPresenting } = usePresenting(doc.saveState, doc.save);

  const frames = framesOf(deck);
  const frameTitle = (id: string) => titleOf(frames, id, (n) => t("studio.presentations.path.untitled", { n }));
  /** The slide shown in the editor (open, or that of the selection), by its number on the path. */
  const currentSlide = (() => {
    const id = shownSlideId(deck, focus, sel);
    const at = id ? deck.path.indexOf(id) : -1;
    return at >= 0 ? at + 1 : null;
  })();
  /** What the side panel shows: the selection, or the open slide when nothing on it is chosen. */
  const target = sel ?? (focus ? (deck.items.find((i) => i.id === focus) ?? null) : null);

  return (
    <div
      ref={cam.root}
      className={`flex min-h-[32rem] flex-col gap-2 ${cam.full ? "h-screen bg-white p-3 dark:bg-slate-950" : "h-[calc(100dvh-11rem)] xl:h-auto xl:min-h-0 xl:flex-1"}`}
    >
      <Toolbar
        doc={doc}
        actions={actions}
        media={media}
        designs={designs}
        newFill={newFill}
        setNewFill={setNewFill}
        menu={menu}
        setMenu={setMenu}
        placing={placing}
        setPlacing={setPlacing}
        sel={sel}
        panel={panel}
        setPanel={setPanel}
        full={cam.full}
        toggleFull={cam.toggleFull}
        present={present}
      />
      {doc.saveError && <p className="text-xs text-red-600">{doc.saveError}</p>}
      <EditHint richEditor={doc.richEditor} finishEditing={finishEditing} placing={placing} focus={focus} />

      <div className={`grid min-h-0 flex-1 gap-3 ${panel ? "lg:grid-cols-[minmax(0,1fr)_320px]" : ""}`}>
        <Canvas
          deck={deck}
          imageBase={imageBase}
          videos={media.videos}
          cam={cam}
          pointer={pointer}
          edit={doc}
          sel={sel}
          focus={focus}
          placing={placing}
          close={slide.close}
          frameTitle={frameTitle}
        />
        {panel && (
          <SidePanel
            presentationId={presentationId}
            imageBase={imageBase}
            deck={deck}
            change={change}
            update={doc.update}
            undo={doc.undo}
            editing={editing}
            startEditing={startEditing}
            side={side}
            setSide={setSide}
            target={target}
            selected={selected}
            setSelected={setSelected}
            show={slide.show}
            currentSlide={currentSlide}
            actions={actions}
            media={media}
            setPresenterDialog={setPresenterDialog}
            frameTitle={frameTitle}
          />
        )}
      </div>

      <DeckDialogs
        presentationId={presentationId}
        imageBase={imageBase}
        deck={deck}
        errorText={errorText}
        setSaveError={doc.setSaveError}
        presenting={presenting}
        stopPresenting={stopPresenting}
        presenterDialog={presenterDialog}
        setPresenterDialog={setPresenterDialog}
        actions={actions}
        media={media}
      />
    </div>
  );
}
