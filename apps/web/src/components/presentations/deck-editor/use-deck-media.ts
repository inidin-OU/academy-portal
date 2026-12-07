// Pictures, sounds and films on slides: uploads (into the deck or the Studio), recordings and links,
// whiteboards and diagrams as pictures, asking after Studio recordings, and the warning when leaving.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { CanvasDeck, DeckItem, DeckVideo, LibraryItem } from "@academy/contracts";
import { api } from "@/lib/api";
import type { VideoEmbed } from "@/lib/embed";
import type { I18n } from "@/lib/i18n";
import { whiteboardPicture, type BoardSource } from "../boards";
import { fillSlot, placedBox, round, type Centre } from "./deck-ops";
import type { SaveState } from "./use-deck-document";

/** Sounds up to this size stay files of the deck; films, and larger sounds, go into the Studio and play as streams. */
const DECK_SOUND_BYTES = 50 * 1024 * 1024;
const POLL_MS = 8000;

/** A picture of a whiteboard or diagram being taken: for a new item, or for `item` (taken again). */
export type Snap = { source: BoardSource; ref: string; item?: string };
type Media = { kind: "audio" | "video"; file?: string; asset?: string; embed?: VideoEmbed; ai?: boolean };
type Point = { x: number; y: number };
/** A film chosen to upload: the dialog asks about a transcript, then shows how far it is (`asset` once it began). */
type Upload = { file: File; slot: string | null; asset?: string };

export interface DeckMediaOptions {
  presentationId: string;
  initialVideos: Record<string, DeckVideo>;
  session: { token: string } | null;
  t: I18n["t"];
  locale: I18n["locale"];
  errorText: (e: unknown) => string;
  deck: CanvasDeck;
  deckRef: RefObject<CanvasDeck>;
  saveState: SaveState;
  change: (next: CanvasDeck, before?: CanvasDeck) => void;
  setSaveError: (error: string | null) => void;
  /** Adds an item onto the slide it lands on (or onto a new slide). */
  insert: (item: DeckItem, base?: CanvasDeck) => CanvasDeck;
  centre: () => Centre;
  setSelected: (id: string | null) => void;
}

/** What the functions below use: the options and the hook's own state. */
type M = DeckMediaOptions & {
  aiUpload: boolean;
  upload: Upload | null;
  setUpload: React.Dispatch<React.SetStateAction<Upload | null>>;
  setVideos: React.Dispatch<React.SetStateAction<Record<string, DeckVideo>>>;
  setBusy: (busy: string | null) => void;
  setSnap: (snap: Snap | null) => void;
  setPicker: (picker: BoardSource | null) => void;
  setStudio: (studio: boolean) => void;
  setLinking: (linking: boolean) => void;
  uploading: RefObject<Set<string>>;
  imageInput: RefObject<HTMLInputElement | null>;
  mediaInput: RefObject<HTMLInputElement | null>;
  /** The placeholder the file chosen next goes into. */
  slotTarget: RefObject<string | null>;
};

/** Where a new item goes when it has no place of its own: the middle of the view, at a share of its width. */
const placed = (m: M, share: number, ratio: number, at?: Point) => placedBox(m.centre(), share, ratio, at);

const ratioOf = async (blob: Blob) => {
  const bitmap = await createImageBitmap(blob);
  const ratio = bitmap.height / bitmap.width || 1;
  bitmap.close();
  return ratio;
};

/** Puts a new item in place of a placeholder: same place, slide and clicks. */
function intoSlot(m: M, slotId: string, make: (box: Omit<DeckItem, "type">) => DeckItem) {
  const filled = fillSlot(m.deckRef.current, slotId, make);
  if (!filled) return;
  m.change(filled.deck);
  m.setSelected(filled.item.id);
}

/** Uploads a picture: into a placeholder, or onto the canvas centred on `at` (world) or the middle of the view. */
async function addImage(m: M, file: File | undefined, at?: Point, slot?: string | null) {
  const { session } = m;
  if (!file || !session || !/^image\/(jpeg|png|webp)$/.test(file.type)) return;
  try {
    m.setBusy(m.t("studio.presentations.editor.uploading", { percent: 0 }));
    // Said in the palette before choosing, or read from the file's own Content Credentials (ADR 0317): the picture keeps the mark.
    const { image, ai } = await api.uploadPresentationImage(session.token, m.presentationId, file, m.aiUpload);
    const made = ai ? { ai: true } : {};
    if (slot) return intoSlot(m, slot, (box) => ({ ...box, type: "image", image, cover: true, ...made }) as DeckItem);
    const item: DeckItem = { ...placed(m, 0.5, await ratioOf(file), at), type: "image", image, ...made };
    m.change(m.insert(item));
    m.setSelected(item.id);
  } catch (e) {
    m.setSaveError(m.errorText(e));
  } finally {
    m.setBusy(null);
  }
}

/** A sound or film on the slide: into a placeholder (same place, slide and clicks) or onto the middle of the view. */
function putMedia(m: M, media: Media, slot?: string | null) {
  const base = { type: "media" as const, ...media, autoplay: true, loop: false };
  if (slot) {
    return intoSlot(m, slot, (box) => {
      if (media.kind === "video") return { ...box, ...base } as DeckItem;
      // A sound is a round button in the middle of its placeholder.
      const s = Math.min(box.w, box.h) * 0.4;
      return {
        ...box,
        ...base,
        x: round(box.x + (box.w - s) / 2),
        y: round(box.y + (box.h - s) / 2),
        w: round(s),
        h: round(s),
      } as DeckItem;
    });
  }
  const item: DeckItem = {
    ...placed(m, media.kind === "video" ? 0.5 : 0.08, media.kind === "video" ? 9 / 16 : 1),
    ...base,
  };
  m.change(m.insert(item));
  m.setSelected(item.id);
}

/**
 * A sound or film chosen to upload. Small sounds stay files of the deck; films (and sounds over
 * 50 MB) go into the Studio, which prepares them as streams: first the upload dialog asks whether
 * they get a transcript.
 */
async function addMedia(m: M, file: File | undefined, slot?: string | null) {
  const { session } = m;
  if (!file || !session) return;
  if (!(file.type.startsWith("audio/") && file.size <= DECK_SOUND_BYTES))
    return m.setUpload({ file, slot: slot ?? null });
  const progress = (f: number) =>
    m.setBusy(m.t("studio.presentations.editor.uploading", { percent: Math.round(f * 100) }));
  try {
    progress(0);
    const {
      file: name,
      kind,
      ai,
    } = await api.uploadPresentationMedia(session.token, m.presentationId, file, progress, m.aiUpload);
    putMedia(m, { kind, file: name, ...(ai ? { ai: true } : {}) }, slot);
  } catch (e) {
    m.setSaveError(m.errorText(e));
  } finally {
    m.setBusy(null);
  }
}

/**
 * Sends the chosen film into the Studio. Its place on the slide comes at once and shows the upload,
 * then the Studio's preparation; closing the dialog stops nothing (leaving the page asks first).
 */
async function startUpload(m: M, transcribe: boolean) {
  const { session, setVideos } = m;
  const u = m.upload;
  if (!u || !session) return;
  let id: string | null = null;
  const set = (patch: Partial<DeckVideo>) => id && setVideos((v) => ({ ...v, [id!]: { ...v[id!]!, ...patch } }));
  try {
    const title = u.file.name.replace(/\.[^.]+$/, "").slice(0, 200) || u.file.name;
    const sound = u.file.type.startsWith("audio/");
    const { video, uploadUrl } = await api.createVideo(session.token, {
      filename: u.file.name,
      contentType: u.file.type || "video/mp4",
      sizeBytes: u.file.size,
      language: m.locale,
      title,
      transcribe,
    });
    id = video.id;
    m.uploading.current.add(video.id);
    setVideos((v) => ({
      ...v,
      [video.id]: { title, status: "uploading", progress: 0, step: null, playbackUrl: null, posterUrl: null },
    }));
    m.setUpload((x) => (x?.file === u.file ? { ...x, asset: video.id } : x));
    putMedia(m, { kind: sound ? "audio" : "video", asset: video.id }, u.slot);
    let shown = 0;
    await api.uploadVideoSource(session.token, uploadUrl, u.file, (f) => {
      const percent = Math.round(f * 100);
      if (percent !== shown) set({ progress: (shown = percent) });
    });
    set({ status: "queued", progress: 0, step: "probe" });
  } catch (e) {
    set({ status: "failed", progress: null });
    m.setSaveError(m.errorText(e));
  } finally {
    if (id) m.uploading.current.delete(id);
  }
}

// ── Whiteboards and diagrams on slides ──
/** Takes the picture of a board (a whiteboard here, a diagram through DiagramPicture) and puts it on the slide. */
async function boardPictureTaken(m: M, s: Snap, picture: { blob: Blob; title: string }) {
  const { session } = m;
  if (!session) return;
  try {
    const png = new File([picture.blob], "board.png", { type: "image/png" });
    const { image } = await api.uploadPresentationImage(session.token, m.presentationId, png);
    const now = m.deckRef.current;
    if (s.item) {
      m.change({
        ...now,
        items: now.items.map((i) =>
          i.id === s.item && i.type === "board" ? { ...i, image, title: picture.title.slice(0, 200) } : i,
        ),
      });
    } else {
      const item: DeckItem = {
        ...placed(m, 0.6, await ratioOf(png)),
        type: "board",
        source: s.source,
        ref: s.ref,
        title: picture.title.slice(0, 200),
        image,
      };
      m.change(m.insert(item, now));
      m.setSelected(item.id);
    }
  } catch (e) {
    m.setSaveError(m.errorText(e));
  } finally {
    m.setBusy(null);
    m.setSnap(null);
  }
}

function takeBoard(m: M, s: Snap) {
  const { session } = m;
  if (!session) return;
  m.setPicker(null);
  m.setBusy(m.t("studio.presentations.boards.taking"));
  if (s.source === "diagram") return m.setSnap(s);
  whiteboardPicture(session.token, s.ref).then(
    (picture) => void boardPictureTaken(m, s, picture),
    (e) => {
      m.setBusy(null);
      m.setSaveError(
        e instanceof Error && e.message === "empty_board" ? m.t("studio.presentations.boards.empty") : m.errorText(e),
      );
    },
  );
}

/** What the editor calls: each with this render's state, as the editor's own functions had it. */
function mediaActions(m: M) {
  /** Takes the file chosen next into the placeholder it was chosen for (if any). */
  const takeSlot = () => {
    const slot = m.slotTarget.current;
    m.slotTarget.current = null;
    return slot;
  };
  return {
    addImage: (file: File | undefined, at?: Point, slot?: string | null) => addImage(m, file, at, slot),
    addMedia: (file: File | undefined, slot?: string | null) => addMedia(m, file, slot),
    startUpload: (transcribe: boolean) => startUpload(m, transcribe),
    boardPictureTaken: (s: Snap, picture: { blob: Blob; title: string }) => boardPictureTaken(m, s, picture),
    takeBoard: (s: Snap) => takeBoard(m, s),
    /** A video on YouTube or Vimeo on the slide (or into the placeholder the picker was opened for). */
    addEmbed: (embed: VideoEmbed) => {
      m.setLinking(false);
      putMedia(m, { kind: "video", embed }, takeSlot());
    },
    /** A recording of the Studio on the slide (or into the placeholder the picker was opened for). */
    pickRecording: (v: LibraryItem) => {
      m.setStudio(false);
      m.setVideos((all) => ({
        ...all,
        [v.id]: {
          title: v.title,
          status: v.status,
          progress: null,
          step: null,
          playbackUrl: v.playbackUrl,
          posterUrl: v.thumbnailUrl,
        },
      }));
      putMedia(m, { kind: v.kind === "audio" ? "audio" : "video", asset: v.id }, takeSlot());
    },
    /** Opens the file dialog for a placeholder (for sounds and films first the Studio's recordings). */
    chooseFor: (slotId: string, accept: "image" | "media") => {
      m.slotTarget.current = slotId;
      if (accept === "image") m.imageInput.current?.click();
      else m.setStudio(true);
    },
    /** The toolbar's buttons: a picture or a sound or film onto the slide in view, not into a placeholder. */
    pickImage: () => {
      m.slotTarget.current = null;
      m.imageInput.current?.click();
    },
    pickMedia: () => {
      m.slotTarget.current = null;
      m.setStudio(true);
    },
    /** A file chosen in the hidden file fields: into the placeholder they were opened for (if any). */
    imageChosen: (file: File | undefined) => void addImage(m, file, undefined, takeSlot()),
    mediaChosen: (file: File | undefined) => void addMedia(m, file, takeSlot()),
    /** From the Studio's picker: a new upload, or a link. */
    uploadFromStudio: () => {
      m.setStudio(false);
      m.mediaInput.current?.click();
    },
    linkFromStudio: () => {
      m.setStudio(false);
      m.setLinking(true);
    },
    closeStudio: () => {
      m.setStudio(false);
      m.slotTarget.current = null;
    },
    closeLink: () => {
      m.setLinking(false);
      m.slotTarget.current = null;
    },
  };
}

export type DeckMedia = ReturnType<typeof useDeckMedia>;

export function useDeckMedia(options: DeckMediaOptions) {
  const { presentationId, session, deck, saveState } = options;
  const [picker, setPicker] = useState<BoardSource | null>(null);
  const [snap, setSnap] = useState<Snap | null>(null);
  const [editBoard, setEditBoard] = useState<{ ref: string; item: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [studio, setStudio] = useState(false);
  /** A film chosen to upload: the dialog asks about a transcript, then shows how far it is (`asset` once it began). */
  const [upload, setUpload] = useState<Upload | null>(null);
  const [linking, setLinking] = useState(false);
  /** Recordings whose upload runs from this page: their progress is known here, not on the server. */
  const uploading = useRef(new Set<string>());
  const [videos, setVideos] = useState<Record<string, DeckVideo>>(options.initialVideos);
  const imageInput = useRef<HTMLInputElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  /** The placeholder the file chosen next goes into. */
  const slotTarget = useRef<string | null>(null);

  // Studio recordings on slides are prepared after their upload: ask again until each can play or
  // has failed. A recording that can play keeps its links: each answer signs new ones, and a new
  // link would restart the stream of a film that is playing.
  const waiting = deck.items.some(
    (i) => i.type === "media" && i.asset && !["ready", "failed"].includes(videos[i.asset]?.status ?? ""),
  );
  useEffect(() => {
    if (!waiting || !session) return;
    const id = setInterval(() => {
      api.presentation(session.token, presentationId).then(
        (r) =>
          setVideos((v) => {
            const next = { ...v, ...r.presentation.videos };
            for (const id of uploading.current) if (v[id]) next[id] = v[id];
            for (const [id, old] of Object.entries(v)) if (old.status === "ready" && old.playbackUrl) next[id] = old;
            return next;
          }),
        () => {},
      );
    }, POLL_MS);
    return () => clearInterval(id);
  }, [waiting, session, presentationId]);

  // Leaving the page with changes not saved yet, or a recording still uploading, asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving" || uploading.current.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  /** Said before a picture or sound is chosen: a model made it (ADR 0317). */
  const [aiUpload, setAiUpload] = useState(false);

  const own = { aiUpload, upload, setUpload, setVideos, setBusy, setSnap, setPicker, setStudio, setLinking };
  const m: M = { ...options, ...own, uploading, imageInput, mediaInput, slotTarget };
  const shown = { videos, busy, upload, studio, linking, picker, snap, editBoard, aiUpload };
  const setters = { setUpload, setPicker, setSnap, setEditBoard, setAiUpload, setBusy };
  return { ...shown, ...setters, imageInput, mediaInput, ...mediaActions(m) };
}
