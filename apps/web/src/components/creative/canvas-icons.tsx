/**
 * Icons of the canvas's tools, drawn like the room's own (24×24 strokes in currentColor, the live
 * room's line width), so the palette on the left and the bar on the right look alike (ADR 0117).
 */
const PATHS = {
  template: "M4 4h16v6H4ZM4 14h6v6H4ZM14 14h6v6h-6Z",
  sheet: "M8 8h8v8H8ZM4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4",
  note: "M5 4h14a1 1 0 0 1 1 1v9l-6 6H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 20v-5a1 1 0 0 1 1-1h5",
  text: "M5 7V5h14v2M12 5v14M9 19h6",
  image:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10.5 9.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0ZM21 15l-5-5L5 20",
  table: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM3 10h18M3 14.5h18M9 5v14M15 5v14",
  mermaid: "M4 4h6v5H4ZM14 15h6v5h-6ZM7 9v3h10v3",
  diagram:
    "M14.5 5.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0ZM8.5 18.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0ZM20.5 18.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0ZM10.8 7.7 7.2 16.3M13.2 7.7l3.6 8.6M8.5 18.5h7",
  code: "m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14",
  swatch:
    "M12 3a9 9 0 1 0 0 18c.9 0 1.5-.6 1.5-1.4 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.4 1.5-1.4H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8ZM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01",
  font: "M4 19 9.5 5h1L16 19M6.3 14h7.4M17 19v-4.5a2 2 0 0 1 4 0V19M17 16.5h4",
  file: "M20.5 11.5l-8.3 8.3a5 5 0 0 1-7-7l8.3-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.3a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6",
  picture:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10.5 9.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0ZM21 15l-5-5L5 20",
} as const;
export type CanvasIconName = keyof typeof PATHS;

export function CanvasIcon({ name, className = "size-5" }: { name: CanvasIconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
