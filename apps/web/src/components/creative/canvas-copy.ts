import { generateNKeysBetween } from "fractional-indexing";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { CreativeBoardElement } from "@academy/contracts";

/**
 * Copying parts of one canvas onto another of the same room (ADR 0103): the copies get new ids
 * (and the references between them), come to lie above what is there, and their files refer to
 * the copies the server made on the other canvas.
 */
type Element = Record<string, unknown> & {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
  isDeleted?: boolean;
  index?: string | null;
};

/** What is selected, with what belongs to it: the labels of shapes and what lies on a selected sheet. */
export function selectionOf(api: ExcalidrawImperativeAPI): Element[] {
  const all = api.getSceneElements() as unknown as Element[],
    selected = api.getAppState().selectedElementIds;
  const chosen = new Set(Object.keys(selected).filter((k) => selected[k]));
  for (const e of all)
    if (e.type === "frame" && chosen.has(e.id)) for (const c of all) if (c.frameId === e.id) chosen.add(c.id);
  for (const e of all) if (typeof e.containerId === "string" && chosen.has(e.containerId)) chosen.add(e.id);
  return all.filter((e) => chosen.has(e.id));
}

/** The files the elements' tiles show. */
export const assetsOf = (elements: Element[]) => [
  ...new Set(
    elements
      .map((e) => (e.customData as { assetId?: unknown } | undefined)?.assetId)
      .filter((a): a is string => typeof a === "string"),
  ),
];

/** The highest place in a canvas's order, to put copies above it. */
export const topOf = (elements: readonly { index?: string | null }[]) =>
  elements.reduce<string | null>((top, e) => (e.index && (!top || e.index > top) ? e.index : top), null);

/** Copies of `elements` for a canvas: new ids, moved by `shift`, ordered above `top`, files renamed by `assets`. */
export function copiesOf(
  elements: Element[],
  assets: Record<string, string>,
  top: string | null,
  shift = { x: 0, y: 0 },
): CreativeBoardElement[] {
  const ids = new Map(elements.map((e) => [e.id, crypto.randomUUID().replace(/-/g, "")]));
  const keys = generateNKeysBetween(top, null, elements.length);
  const ref = (v: unknown) => (typeof v === "string" ? (ids.get(v) ?? null) : null);
  const binding = (b: unknown) =>
    b && typeof b === "object" && ids.has((b as { elementId: string }).elementId)
      ? { ...b, elementId: ids.get((b as { elementId: string }).elementId) }
      : null;
  return elements.map((e, i) => {
    const data = e.customData as Record<string, unknown> | undefined;
    const asset = typeof data?.assetId === "string" ? assets[data.assetId] : undefined;
    const copy: Record<string, unknown> = {
      ...e,
      id: ids.get(e.id),
      x: e.x + shift.x,
      y: e.y + shift.y,
      index: keys[i],
      version: 1,
      versionNonce: Math.floor(Math.random() * 2_147_483_647),
      updated: Date.now(),
      frameId: ref(e.frameId),
      boundElements: Array.isArray(e.boundElements)
        ? (e.boundElements as { id: string }[]).filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id) }))
        : null,
    };
    if ("containerId" in e) copy.containerId = ref(e.containerId);
    if ("startBinding" in e) copy.startBinding = binding(e.startBinding);
    if ("endBinding" in e) copy.endBinding = binding(e.endBinding);
    if (asset && data) copy.customData = { ...data, assetId: asset };
    return copy as unknown as CreativeBoardElement;
  });
}

/** The middle of the elements, to place pasted copies around the middle of the view. */
export function middleOf(elements: Element[]) {
  const xs = elements.flatMap((e) => [e.x, e.x + e.width]),
    ys = elements.flatMap((e) => [e.y, e.y + e.height]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
