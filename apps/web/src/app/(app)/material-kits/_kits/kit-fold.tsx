"use client";

/** One kit in the list: its lines, its cost, where it is used, and editing or archiving it. */

import { type Kit, type KitInput, type KitPlaces } from "@academy/contracts";
import { Badge, Button } from "@/components/ui";
import { MaterialThumb } from "@/components/material-shop";
import { money } from "@/components/creative/money";
import { api } from "@/lib/api";
import { type I18n } from "@/lib/i18n";
import { Fold } from "@/components/fold";
import { type KitEditing } from "./common";
import { KitPlacesOf } from "./kit-places";

/** A kit as a fold of the list. The page keeps the state; this part calls back to change it. */
export function KitFold({
  k,
  t,
  locale,
  places,
  busy,
  token,
  reload,
  run,
  edit,
}: {
  k: Kit;
  t: I18n["t"];
  locale: I18n["locale"];
  places: KitPlaces;
  busy: boolean;
  token: string;
  reload: () => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  edit: (editing: KitEditing) => void;
}) {
  return (
    <Fold
      id={`kit-${k.id}`}
      title={k.title}
      meta={[
        t("creative.kits.version", { n: k.current.number }),
        t(`creative.kits.delivery.${k.current.delivery}`),
        t("creative.kits.itemCount", { count: k.current.items.length }),
        k.current.totalCents !== null &&
          t(k.current.delivery === "self" ? "creative.kits.selfCost" : "creative.kits.costPerPerson", {
            amount: money(k.current.totalCents, k.current.currency, locale),
          }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={k.archived ? <Badge>{t("creative.archived")}</Badge> : undefined}
    >
      <ul className="space-y-1 text-sm">
        {k.current.items.map((i, n) => (
          <li key={n} className="flex items-center gap-2">
            <MaterialThumb picture={i.picture} size="h-7 w-7" />
            <span>
              {i.quantity} {i.unit} {i.name}
              {i.unitPriceCents !== null ? ` · ${money(i.unitPriceCents, k.current.currency, locale)}` : ""}
            </span>
          </li>
        ))}
      </ul>
      {k.current.totalCents !== null && (
        <p className="text-sm font-medium">
          {t(k.current.delivery === "self" ? "creative.kits.selfCost" : "creative.kits.costPerPerson", {
            amount: money(k.current.totalCents, k.current.currency, locale),
          })}
        </p>
      )}
      <KitPlacesOf
        kit={k}
        places={places}
        busy={busy}
        token={token}
        reload={reload}
        place={(attach, where) =>
          run(() => (attach ? api.kits(token).attach(k.id, where) : api.kits(token).detach(k.id, where)))
        }
      />
      <div className="flex flex-wrap gap-2">
        {!k.archived && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              edit({
                id: k.id,
                value: {
                  title: k.title,
                  delivery: k.current.delivery,
                  items: k.current.items,
                  instructions: k.current.instructions,
                  shippingCents: k.current.shippingCents,
                  currency: k.current.currency as KitInput["currency"],
                },
              })
            }
          >
            {t("creative.kits.edit")}
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void run(() => api.kits(token).archive(k.id, !k.archived))}
        >
          {t(k.archived ? "creative.reopen" : "creative.archive")}
        </Button>
      </div>
    </Fold>
  );
}
