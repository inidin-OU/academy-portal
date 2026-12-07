"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { Fold } from "@/components/fold";

/**
 * The frame of one payments panel (a provider, the statement, the seller data). On its own it is a
 * card with a heading; inside `FoldedPanels` (Sales → Payments → Marketplace: no
 * waterfall pages) it is a fold that shows its name, its state and one key value, and opens on a
 * click. `id` lets a link open it (`#payments/marketplace/stripe`).
 */
const Folded = createContext(false);

export function FoldedPanels({ children }: { children: ReactNode }) {
  return (
    <Folded.Provider value>
      {/* `data-folded`: the sub-tabs say "nothing here" when every panel in it shows nothing. */}
      <div data-folded className="space-y-2">
        {children}
      </div>
    </Folded.Provider>
  );
}

export function PanelFrame({
  title,
  state,
  meta,
  id,
  testId,
  defaultOpen,
  className = "space-y-3",
  children,
}: {
  title: ReactNode;
  /** The badge that says where it stands (connected, ready …). */
  state?: ReactNode;
  /** One line under the name in the folded view: a key value. */
  meta?: ReactNode;
  id?: string;
  testId?: string;
  /** Open at first (a provider's pages sent the person back here, say). */
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const folded = useContext(Folded);
  if (folded)
    return (
      <Fold id={id} title={title} meta={meta} aside={state} testId={testId} defaultOpen={defaultOpen}>
        <div className={className}>{children}</div>
      </Fold>
    );
  return (
    <Card className={className} data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{title}</h2>
        {state}
      </div>
      {children}
    </Card>
  );
}
