"use client";

/** A board's files: where they live, uploading one, its kind and tile size, and loading it. */
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { api, ApiRequestError } from "@/lib/api";

/** Where a tile lives, for tools that keep files of the board (ADR 0097). */
/** Where tiles fetch their files: a canvas, or a saved version of it (`versionId`, files of the version only). */
export interface ToolPlace {
  token: string;
  spaceId: string;
  artifactId: string;
  versionId?: string;
}
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** `ai`: a model made the file; the tile shows the mark like the assistant's work (ADR 0320). */
export interface BoardFile {
  assetId: string;
  name: string;
  mime: string;
  bytes: number;
  ai?: "made";
}

/** Keeps a file as a protected file of the board; tries again when the board moved on meanwhile. */
export async function uploadBoardFile(place: ToolPlace, file: File, ai?: boolean): Promise<BoardFile> {
  for (let attempt = 0; ; attempt++) {
    const revision = (await api.creative(place.token).artifact(place.spaceId, place.artifactId)).artifact.revision;
    try {
      const d = await api.creative(place.token).uploadAsset(place.spaceId, place.artifactId, revision, file, ai);
      const asset = [...d.assets].reverse().find((a) => a.filename === file.name);
      if (!asset) throw new Error("upload not found");
      return {
        assetId: asset.id,
        name: asset.filename,
        mime: asset.mime,
        bytes: asset.bytes,
        ...(asset.aiGenerated ? { ai: "made" as const } : {}),
      };
    } catch (e) {
      if (attempt >= 3 || !(e instanceof ApiRequestError && e.code === "creative_conflict")) throw e;
    }
  }
}

/** Says why a file could not be kept: too large, the canvas or room is full, or what the server answered. */
export function uploadProblem(e: unknown, name: string, t: ReturnType<typeof useI18n>["t"]) {
  if (e instanceof ApiRequestError) {
    if (e.status === 413 || e.code === "creative_upload_size") return t("creative.canvasPreview.tooLarge", { name });
    if (e.code === "creative_storage_limit") return t("creative.canvasPreview.storageFull", { name });
    return `${t("creative.canvasPreview.fileFailed")} (${e.code})`;
  }
  // No answer the page may read: the connection broke off, or a server in front refused the file.
  if (e instanceof TypeError) return t("creative.canvasPreview.uploadRefused", { name });
  return t("creative.canvasPreview.fileFailed");
}

export type FileKind = "image" | "pdf" | "video" | "audio" | "text" | "word" | "excel" | "odtext" | "odsheet" | "other";
export const KINDS: [FileKind, string[]][] = [
  ["image", ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp"]],
  ["pdf", ["pdf"]],
  ["video", ["mp4", "webm", "mov", "m4v", "ogv"]],
  ["audio", ["mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "opus"]],
  ["word", ["docx"]],
  ["excel", ["xlsx"]],
  ["odtext", ["odt"]],
  ["odsheet", ["ods"]],
  ["text", ["txt", "md", "csv", "tsv", "json", "xml", "yaml", "yml", "log"]],
];
/** Files other than pictures and PDFs are kept without a media type; the name says how to show them. */
export const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  bmp: "image/bmp",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
};
export const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
export const fileKindOf = (name: string): FileKind =>
  KINDS.find(([, ext]) => ext.includes(extOf(name)))?.[0] ?? "other";
/** Pictures the canvas shows as picture tiles; other images stay files. */
export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** A tile's first size for a file of this kind, before anyone resizes it. */
export function fileTileSize(name: string): [number, number] {
  const sizes: Partial<Record<FileKind, [number, number]>> = {
    pdf: [420, 560],
    video: [480, 300],
    audio: [360, 150],
    word: [420, 560],
    excel: [560, 360],
    odtext: [420, 560],
    odsheet: [560, 360],
    text: [420, 360],
  };
  return sizes[fileKindOf(name)] ?? [320, 240];
}

/** A file of the board, fetched once and handed out with the media type its name implies. */
export function useBoardFile(place: ToolPlace | undefined, assetId: string | null, name: string) {
  const [file, setFile] = useState<{ blob: Blob; url: string } | null>(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true,
      made: string | null = null;
    setFile(null);
    setFailed(false);
    const c = place && api.creative(place.token);
    if (place && c && assetId)
      void (
        place.versionId
          ? c.reviewAsset(place.spaceId, place.versionId, assetId)
          : c.downloadAsset(place.spaceId, place.artifactId, assetId)
      ).then(
        (b) => {
          const type = TYPES[extOf(name)],
            blob = type ? new Blob([b], { type }) : b;
          made = URL.createObjectURL(blob);
          if (live) setFile({ blob, url: made });
          else URL.revokeObjectURL(made);
        },
        () => {
          if (live) setFailed(true);
        },
      );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [place, assetId, name]);
  return { file, failed };
}

/** The size a tile gives its content, without the canvas's zoom. */
export function useBox() {
  const box = useRef<HTMLDivElement>(null),
    [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [box, size] as const;
}
