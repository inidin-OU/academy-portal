import { Icon, type IconName } from "@/components/live-room/shell";

/** Icons the workspace needs beyond the live room's set (24×24 strokes, currentColor). */
const OWN = {
  tasks: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  flag: "M4 22V4M4 4h13l-2 4 2 4H4",
  check: "M20 6 9 17l-5-5",
  course: "M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2ZM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8Z",
  up: "m18 15-6-6-6 6",
  down: "m6 9 6 6 6-6",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
} as const;

export type WorkspaceIconName = IconName | keyof typeof OWN;

export function WorkspaceIcon({ name, className = "size-5" }: { name: WorkspaceIconName; className?: string }) {
  if (!(name in OWN)) return <Icon name={name as IconName} className={className} />;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d={OWN[name as keyof typeof OWN]} />
    </svg>
  );
}
