/** Default dimensions of diagram shapes used by layout and starter documents. */
import type { DiagramShape } from "@academy/contracts";

/** Size of a new node of each shape. */
export const SIZE: Record<DiagramShape, [number, number]> = {
  round: [170, 52],
  rect: [170, 52],
  pill: [170, 48],
  ellipse: [170, 70],
  diamond: [190, 100],
  sticky: [180, 110],
  text: [160, 36],
  milestone: [150, 70],
  zone: [300, 220],
  ring: [300, 300],
  band: [560, 90],
  line: [600, 30],
};
