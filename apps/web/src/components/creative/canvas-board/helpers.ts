/** The board's palette, icons and the base of every element it makes. */
import dynamic from "next/dynamic";
import { type CreativeTool } from "@academy/contracts";
import { type CanvasIconName } from "../canvas-icons";

export const Canvas = dynamic(() => import("../board-canvas"), { ssr: false });
export type Item = "note" | "text" | "sheet" | "image" | "template" | CreativeTool;
export const PALETTE: Item[] = [
  "template",
  "sheet",
  "note",
  "text",
  "image",
  "table",
  "mermaid",
  "diagram",
  "code",
  "swatch",
  "font",
  "file",
];
/** Each tool's icon, drawn like the room's bar on the right. */
export const ICON: Record<Item, CanvasIconName> = {
  template: "template",
  sheet: "sheet",
  note: "note",
  text: "text",
  image: "image",
  table: "table",
  mermaid: "mermaid",
  code: "code",
  swatch: "swatch",
  font: "font",
  file: "file",
  picture: "picture",
  diagram: "diagram",
};
export const DRAG = "application/x-academy-tool";
export const TEXT_BUTTON =
  "rounded-md border border-[#ececf4] bg-white px-3 py-1 text-xs shadow dark:border-[#2e2d39] dark:bg-[#232329]";
export const id = () => crypto.randomUUID().replace(/-/g, "");
export const nonce = () => Math.floor(Math.random() * 2_147_483_647);
/** The base of every element we make; Excalidraw fills in its order on the next scene update. */
export const base = (x: number, y: number, width: number, height: number) => ({
  id: id(),
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  index: null,
  roundness: null,
  seed: nonce(),
  version: 1,
  versionNonce: nonce(),
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
});
