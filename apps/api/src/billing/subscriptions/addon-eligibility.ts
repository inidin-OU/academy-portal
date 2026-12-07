/** Compatibility of an organisation's add-ons with its current and planned subscription terms. */
import {
  addonEndsBy,
  addonFitsPlans,
  type OrganisationAddon,
  type PendingPlanChange,
  type PricingPlanKey,
} from "@academy/contracts";
import { ADDON_NAMES } from "../addons.js";
import { PlanRefusal, type AddonItemRow, type ReconcileOpts } from "./shared.js";

/** Checks a new order against both plans while the subscription row is locked. */
export function requireAddonPlan(addon: OrganisationAddon, current: PricingPlanKey, next?: PendingPlanChange | null) {
  if (!addonFitsPlans(addon.plans, current))
    throw new PlanRefusal("addon_unavailable", "this add-on can't be had with the organisation's plan");
  if (next && !addonFitsPlans(addon.plans, current, next.plan))
    throw new PlanRefusal(
      "addon_blocks_plan",
      `${ADDON_NAMES[addon.key]} is unavailable on the plan scheduled for ${next.from}`,
    );
}

/** Separates the items that continue, that already end in time, and that require explicit consent. */
export function changeAddons(
  rows: AddonItemRow[],
  catalogue: OrganisationAddon[],
  change: NonNullable<ReconcileOpts["change"]>,
  when: { at: Date; periodEnd: Date; scheduled: boolean },
) {
  const kept: AddonItemRow[] = [],
    ending: AddonItemRow[] = [],
    expired: AddonItemRow[] = [];
  const confirmed = new Set(change.cancelAddons ?? []);
  for (const row of rows) {
    const addon = catalogue.find((a) => a.key === row.addon);
    if (addonEndsBy(row.status, row.endsAt, when.at)) {
      confirmed.delete(row.id);
      expired.push(row);
      continue;
    }
    if (addon && addonFitsPlans(addon.plans, change.plan)) {
      kept.push(row);
      continue;
    }
    const end = row.endsAt ?? when.periodEnd;
    if (!when.scheduled || end > when.at || !confirmed.delete(row.id))
      throw new PlanRefusal(
        "addon_blocks_plan",
        `${ADDON_NAMES[row.addon]} runs until ${end.toISOString()}. Cancel it first or schedule the change for that date.`,
      );
    ending.push(row);
  }
  if (confirmed.size)
    throw new PlanRefusal(
      "addon_selection_changed",
      "the add-ons have changed; check the list before confirming the plan",
    );
  return { kept, ending, expired };
}
