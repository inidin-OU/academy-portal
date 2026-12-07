/** A card with a title and an optional hint above its content, for the account page's parts. */
import type { ReactNode } from "react";
import { Card } from "@/components/ui";

/** A titled card; the hint is a muted line under the title. */
export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}
