// The Creative Space board's sync with the API: sends drawn changes, takes others' and keeps the pictures.
import {
  boardAssetOf,
  boardCanonical,
  emptyCreativeBoard,
  mergeCreativeElements,
  type CreativeBoardChange,
  type CreativeBoardFile,
  type CreativeBoardElement,
  type CreativeBoardScene,
  type CreativeBoardState,
} from "@academy/contracts";
import { api, ApiRequestError } from "./api";
/** What the board shows: the server's state with the scene as the canvas reads it. */
export interface BoardView extends Omit<CreativeBoardState, "scene"> {
  scene: CreativeBoardScene;
  ready: boolean;
  pending: boolean;
  status: "connecting" | "live" | "offline" | "blocked" | "invalid";
  /** Why the last change was not saved (an error code), while the board itself stays usable. */
  problem: string | null;
}
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const BOARD_IMAGES = ["image/png", "image/jpeg", "image/webp"];
/** A data URL as a blob, without fetch (which a content policy may refuse for data URLs). */
function blobOf(dataURL: string): Blob {
  const [head, body] = dataURL.split(",", 2),
    type = /^data:([^;,]+)/.exec(head ?? "")?.[1] ?? "application/octet-stream";
  const bin = atob(body ?? ""),
    bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
/** Pictures the board does not keep (GIF, SVG, BMP …) become PNG; very large ones are scaled to 8192 px. */
async function boardPicture(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob),
    scale = Math.min(
      1,
      8192 / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(16_000_000 / (bitmap.width * bitmap.height)),
    );
  if (BOARD_IMAGES.includes(blob.type) && scale === 1) {
    bitmap.close();
    return blob;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("convert"))), "image/png"),
  );
}
const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
/**
 * Acknowledgements remove only the exact sent element: a newer in-flight stroke stays pending.
 * With assets (the canvas, ADR 0093), new pictures become protected files of the draft and the
 * scene refers to them; pictures referenced that way are fetched once and shown from memory.
 */
export class CreativeBoardProvider {
  private local = new Map<string, string>();
  private uploading = new Set<string>();
  private fetching = new Set<string>();
  /** Pictures that could not be kept; their elements are not sent. */
  readonly dropped = new Set<string>();
  /** Whoever draws says: the pictures put in from now on were made with AI (ADR 0320). */
  aiNext = false;
  private confirmed = emptyCreativeBoard();
  private pending = new Map<string, CreativeBoardElement>();
  private files: CreativeBoardChange["files"] = {};
  private sending = false;
  private polling = false;
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private current: BoardView = {
    scene: this.confirmed,
    revision: 0,
    title: "",
    editable: false,
    conflicts: [],
    ready: false,
    pending: false,
    status: "connecting",
    problem: null,
  };
  constructor(
    private token: string,
    readonly spaceId: string,
    readonly artifactId: string,
    private changed: (s: BoardView) => void,
    private assets = false,
  ) {
    window.addEventListener("online", this.online);
    void this.poll();
  }
  /** Pictures for the canvas: embedded ones as they are, referenced ones once fetched. */
  private shown(files: Record<string, CreativeBoardFile>) {
    const out: CreativeBoardChange["files"] = {};
    for (const [id, f] of Object.entries(files)) {
      const asset = boardAssetOf(f);
      if (!asset) {
        out[id] = f;
        continue;
      }
      const data = this.local.get(id);
      if (data) out[id] = { id, mimeType: f.mimeType, dataURL: data, created: f.created };
      else this.fetch(id, asset);
    }
    for (const [id, data] of this.local)
      if (!out[id] && this.uploading.has(id))
        out[id] = { id, mimeType: data.slice(5, data.indexOf(";")) as "image/png", dataURL: data, created: Date.now() };
    return out;
  }
  private fetch(id: string, asset: string) {
    if (this.fetching.has(id) || this.destroyed) return;
    this.fetching.add(id);
    void api
      .creative(this.token)
      .downloadAsset(this.spaceId, this.artifactId, asset)
      .then(toDataUrl)
      .then(
        (data) => {
          this.local.set(id, data);
          this.emit();
        },
        () => {},
      )
      .finally(() => this.fetching.delete(id));
  }
  private emit() {
    this.current = {
      ...this.current,
      scene: {
        ...this.confirmed,
        elements: mergeCreativeElements(this.confirmed.elements, [...this.pending.values()]),
        files: this.shown({ ...this.confirmed.files, ...this.files }),
      },
      pending: this.pending.size > 0 || Object.keys(this.files).length > 0 || this.uploading.size > 0,
    };
    if (!this.destroyed) this.changed(this.current);
  }
  get scene() {
    return this.current.scene;
  }
  /** The protected file a picture of the scene refers to, if it is one (ADR 0101). */
  assetOf(fileId: string): string | null {
    const f = this.confirmed.files[fileId];
    return f ? boardAssetOf(f) : null;
  }
  setToken(token: string) {
    if (token !== this.token) {
      this.token = token;
      this.current.status = "offline";
      void this.poll();
      this.schedule(0);
    }
  }
  private online = () => {
    if (!["blocked", "invalid"].includes(this.current.status)) {
      void this.poll();
      this.schedule(0);
    }
  };
  change(elements: CreativeBoardElement[], files: CreativeBoardChange["files"]) {
    if (!this.current.ready || !this.current.editable || ["blocked", "invalid"].includes(this.current.status)) return;
    for (const e of elements)
      if (!(e.type === "image" && typeof e.fileId === "string" && this.dropped.has(e.fileId)))
        this.pending.set(e.id, e);
    for (const [id, file] of Object.entries(files)) {
      if (this.confirmed.files[id] || this.files[id] || this.uploading.has(id)) continue;
      if (this.assets && "dataURL" in file) {
        this.local.set(id, file.dataURL);
        void this.upload(id, file);
      } else this.files[id] = file;
    }
    this.current.problem = null;
    this.emit();
    this.schedule(250);
  }
  private accept(s: CreativeBoardState) {
    if (s.revision < this.current.revision) return;
    if (s.scene) this.confirmed = s.scene;
    Object.assign(this.current, {
      revision: s.revision,
      title: s.title,
      editable: s.editable,
      ready: true,
      status: "live",
    });
    if (s.conflicts.length) this.current.conflicts = [...new Set([...this.current.conflicts, ...s.conflicts])];
  }
  private failed(e: unknown, token: string) {
    if (token !== this.token) return;
    if (e instanceof ApiRequestError && [401, 403, 404].includes(e.status)) {
      this.current.status = "blocked";
      this.current.editable = false;
    } else if (e instanceof ApiRequestError && [400, 409, 413].includes(e.status)) {
      this.current.status = "invalid";
      this.current.editable = false;
      this.current.problem = e.code;
    } else this.current.status = "offline";
  }
  private async poll() {
    if (this.polling || this.destroyed) return;
    clearTimeout(this.timer);
    this.polling = true;
    const token = this.token;
    try {
      const s = await api
        .creative(token)
        .board(
          this.spaceId,
          this.artifactId,
          this.current.ready ? this.current.revision : undefined,
          AbortSignal.timeout(30000),
        );
      if (!this.destroyed && token === this.token && !["blocked", "invalid"].includes(this.current.status)) {
        this.accept(s);
        this.emit();
        this.schedule(0);
      }
    } catch (e) {
      if (!this.destroyed) {
        this.failed(e, token);
        this.emit();
      }
    } finally {
      this.polling = false;
      if (!this.destroyed && !["blocked", "invalid"].includes(this.current.status))
        this.timer = setTimeout(() => void this.poll(), this.current.status === "offline" ? 3000 : 1000);
    }
  }
  private schedule(delay: number) {
    clearTimeout(this.flushTimer);
    if (!this.destroyed) this.flushTimer = setTimeout(() => void this.flush(), delay);
  }
  /** Whether nothing may or needs to be sent now: gone, busy, not ready, read-only, refused, or nothing waiting. */
  private holdBack() {
    return (
      this.destroyed ||
      this.sending ||
      !this.current.ready ||
      !this.current.editable ||
      ["blocked", "invalid"].includes(this.current.status) ||
      (!this.pending.size && !Object.keys(this.files).length)
    );
  }
  private async flush() {
    if (this.holdBack()) return;
    // A picture element waits for its file. Excalidraw reports the element first, for a dropped picture
    // even without a file id until it has read (and, if large, scaled) the picture; the file comes later.
    const known = (f: string) => !!this.confirmed.files[f] || !!this.files[f];
    const waiting = (e: CreativeBoardElement) =>
      e.type === "image" &&
      !e.isDeleted &&
      (typeof e.fileId !== "string" || this.uploading.has(e.fileId) || !known(e.fileId) || this.dropped.has(e.fileId));
    const elements = [...this.pending.values()].filter((e) => !waiting(e));
    if (!elements.length && !Object.keys(this.files).length) {
      if (this.pending.size) this.schedule(500);
      return;
    }
    const body = { elements, files: { ...this.files } },
      token = this.token;
    this.sending = true;
    try {
      const s = await api.creative(token).updateBoard(this.spaceId, this.artifactId, body, AbortSignal.timeout(30000));
      if (this.destroyed) return;
      for (const e of body.elements)
        if (boardCanonical(this.pending.get(e.id)) === boardCanonical(e)) this.pending.delete(e.id);
      for (const [id, file] of Object.entries(body.files)) if (this.files[id] === file) delete this.files[id];
      this.accept(s);
    } catch (e) {
      if (!this.destroyed) this.failed(e, token);
    } finally {
      this.sending = false;
      this.emit();
      if (!this.destroyed && this.current.pending && !["blocked", "invalid"].includes(this.current.status))
        this.schedule(this.current.status === "offline" ? 3000 : 250);
    }
  }
  /** A new picture becomes a protected file of the draft; the upload names the revision it builds on. */
  private async upload(id: string, file: CreativeBoardFile & { dataURL: string }) {
    this.uploading.add(id);
    this.emit();
    try {
      const blob = await boardPicture(blobOf(file.dataURL)),
        mimeType = blob.type as CreativeBoardFile["mimeType"],
        name = id + "." + (EXT[mimeType] ?? "png");
      let revision = this.current.revision;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const d = await api
            .creative(this.token)
            .uploadAsset(
              this.spaceId,
              this.artifactId,
              revision,
              new File([blob], name, { type: mimeType }),
              this.aiNext,
            );
          const asset = [...d.assets].reverse().find((a) => a.filename === name);
          if (asset) this.files[id] = { id, mimeType, assetId: asset.id, created: file.created };
          break;
        } catch (e) {
          if (!(e instanceof ApiRequestError && e.status === 409 && e.code === "creative_conflict")) throw e;
          revision = (await api.creative(this.token).artifact(this.spaceId, this.artifactId)).artifact.revision;
        }
      }
    } catch (e) {
      // One picture that cannot be kept does not stop the board: it leaves, and the reason is shown.
      if (!this.destroyed) {
        this.local.delete(id);
        for (const [key, el] of this.pending) if (el.type === "image" && el.fileId === id) this.pending.delete(key);
        this.current.problem = e instanceof ApiRequestError ? e.code : "creative_board_picture";
        this.dropped.add(id);
      }
    } finally {
      this.uploading.delete(id);
      this.emit();
      this.schedule(0);
    }
  }
  dismissConflicts() {
    this.current.conflicts = [];
    this.emit();
  }
  destroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    clearTimeout(this.flushTimer);
    window.removeEventListener("online", this.online);
    this.pending.clear();
    this.files = {};
    this.local.clear();
    this.confirmed = emptyCreativeBoard();
  }
}
