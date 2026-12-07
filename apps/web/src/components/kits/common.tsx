/** What the topic kits' parts share: the tones of jobs and versions, money, a section and a list. */
import { Card } from "@/components/ui";
import type { KitJobView, KitVersionView } from "@academy/contracts";
import type { ReactNode } from "react";
import type { Tone } from "../kit-views";

export const JOB_TONE: Record<KitJobView["status"], Tone> = {
  queued: "slate",
  running: "brand",
  waiting: "amber",
  done: "green",
  failed: "amber",
  cancelled: "slate",
};
export const VERSION_TONE: Record<KitVersionView["status"], Tone> = {
  draft: "slate",
  approved: "green",
  blocked: "amber",
};
export const active = (j: KitJobView) => j.status === "queued" || j.status === "running";
export const euro = (n: number) => `${n.toFixed(2)} €`;

export function Section({
  title,
  children,
  aside,
  id,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
  id?: string;
}) {
  return (
    <Card className="scroll-mt-20 space-y-4" id={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </Card>
  );
}

export function List({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}
