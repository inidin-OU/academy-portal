// The deck being edited: its changes, Undo and Redo, a text edited in place (one step of Undo), and saving
// a while after the last change (the warning when leaving is in use-deck-media.ts, with the uploads).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import type { CanvasDeck, DeckItem, RichNode } from "@academy/contracts";
import { api } from "@/lib/api";
import { adopt, onePresenterPlace } from "@/lib/deck";
import { updateItem, withCell, withText } from "./deck-ops";

const SAVE_AFTER_MS = 1500;

export type SaveState = "saved" | "dirty" | "saving" | "error";

export interface DeckDocumentOptions {
  presentationId: string;
  initial: CanvasDeck;
  session: { token: string } | null;
  errorText: (e: unknown) => string;
}

export interface DeckDocument {
  deck: CanvasDeck;
  /** The deck as it is now, also between a change and the next render. */
  deckRef: RefObject<CanvasDeck>;
  history: { past: CanvasDeck[]; future: CanvasDeck[] };
  saveState: SaveState;
  saveError: string | null;
  setSaveError: (error: string | null) => void;
  save: () => Promise<void>;
  /** Applies a change; `before` is the state to return to with Undo (defaults to the current one). */
  change: (next: CanvasDeck, before?: CanvasDeck) => void;
  /** Shows a deck while it is being changed (typing, dragging), without a step of Undo or saving. */
  preview: (next: CanvasDeck) => void;
  update: (id: string, patch: Partial<DeckItem>) => void;
  undo: () => void;
  redo: () => void;
  /** The text item being edited in place. */
  editing: string | null;
  richEditor: Editor | null;
  setRichEditor: (editor: Editor | null) => void;
  /** Starts editing `id` in place: the deck as it is now is the step Undo returns to. */
  beginEditing: (id: string) => void;
  finishEditing: () => void;
  editCell: (id: string, row: number, col: number, text: string) => void;
  editText: (id: string, doc: RichNode) => void;
}

export function useDeckDocument({ presentationId, initial, session, errorText }: DeckDocumentOptions): DeckDocument {
  // Decks from before slides knew their content get it from where things lie.
  const [deck, setDeck] = useState<CanvasDeck>(() => adopt(initial));
  const [history, setHistory] = useState<{ past: CanvasDeck[]; future: CanvasDeck[] }>({ past: [], future: [] });
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The text item being edited in place, and the deck as it was before (for one Undo step). */
  const [editing, setEditing] = useState<string | null>(null);
  const editBefore = useRef<CanvasDeck | null>(null);
  const [richEditor, setRichEditor] = useState<Editor | null>(null);
  const deckRef = useRef(deck);
  deckRef.current = deck;
  const version = useRef(0);

  // ── Saving: a while after the last change, and once more when leaving ──
  const save = useCallback(async () => {
    if (!session) return;
    const v = version.current;
    setSaveState("saving");
    try {
      await api.updatePresentation(session.token, presentationId, { deck: onePresenterPlace(deckRef.current) });
      if (version.current === v) setSaveState("saved");
      setSaveError(null);
    } catch (e) {
      setSaveState("error");
      setSaveError(errorText(e));
    }
  }, [session, presentationId, errorText]);

  useEffect(() => {
    if (saveState !== "dirty") return;
    const id = setTimeout(() => void save(), SAVE_AFTER_MS);
    return () => clearTimeout(id);
  }, [deck, saveState, save]);

  /** Applies a change; `before` is the state to return to with Undo (defaults to the current one). */
  const change = useCallback((next: CanvasDeck, before: CanvasDeck = deckRef.current) => {
    setHistory((h) => ({ past: [...h.past.slice(-99), before], future: [] }));
    setDeck(next);
    deckRef.current = next;
    version.current++;
    setSaveState("dirty");
  }, []);

  // ── Editing text in place ──
  const beginEditing = (id: string) => {
    editBefore.current = deckRef.current;
    setEditing(id);
  };
  const finishEditing = useCallback(() => {
    const before = editBefore.current;
    editBefore.current = null;
    setEditing(null);
    setRichEditor(null);
    if (before && deckRef.current !== before) change(deckRef.current, before);
  }, [change]);

  const preview = (next: CanvasDeck) => {
    setDeck(next);
    deckRef.current = next;
  };

  /** Typing in a cell of the table being edited (a row shorter than the cell's column grows to it). */
  const editCell = (id: string, row: number, col: number, text: string) =>
    preview(withCell(deckRef.current, id, row, col, text));
  const editText = (id: string, doc: RichNode) => preview(withText(deckRef.current, id, doc));

  const update = (id: string, patch: Partial<DeckItem>) => change(updateItem(deck, id, patch));

  const undo = () => {
    const prev = history.past.at(-1);
    if (!prev) return;
    setHistory({ past: history.past.slice(0, -1), future: [deck, ...history.future] });
    setDeck(prev);
    version.current++;
    setSaveState("dirty");
  };
  const redo = () => {
    const next = history.future[0];
    if (!next) return;
    setHistory({ past: [...history.past, deck], future: history.future.slice(1) });
    setDeck(next);
    version.current++;
    setSaveState("dirty");
  };

  return {
    deck,
    deckRef,
    history,
    saveState,
    saveError,
    setSaveError,
    save,
    change,
    preview,
    update,
    undo,
    redo,
    editing,
    richEditor,
    setRichEditor,
    beginEditing,
    finishEditing,
    editCell,
    editText,
  };
}
