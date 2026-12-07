import type {
  AddonEffect,
  OrganisationAddon,
  OrganisationAddonKey,
  OrganisationAddonKind,
  PricingPlanKey,
  PublicAddon,
} from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";

/**
 * Add-ons for organisations (ADR 0412): the catalogue the admin console keeps. Prices and effects
 * are only ever read from here, never from a request.
 */
interface AddonRow {
  key: OrganisationAddonKey;
  kind: OrganisationAddonKind;
  position: number;
  monthlyCents: number | null;
  yearlyCents: number | null;
  onceCents: number | null;
  currency: string;
  effect: AddonEffect;
  plans: PricingPlanKey[];
  maxQuantity: number;
  costCents: number;
  published: boolean;
  updatedAt: Date;
}

const asAddon = (r: AddonRow): OrganisationAddon => ({
  key: r.key,
  kind: r.kind,
  currency: r.currency,
  monthlyCents: r.monthlyCents,
  yearlyCents: r.yearlyCents,
  onceCents: r.onceCents,
  effect: r.effect,
  plans: r.plans,
  maxQuantity: r.maxQuantity,
  costCents: r.costCents,
  published: r.published,
  updatedAt: r.updatedAt.toISOString(),
});

export const publicAddon = (a: OrganisationAddon): PublicAddon => ({
  key: a.key,
  kind: a.kind,
  currency: a.currency,
  monthlyCents: a.monthlyCents,
  yearlyCents: a.yearlyCents,
  onceCents: a.onceCents,
  plans: a.plans,
  effect: a.effect,
  maxQuantity: a.maxQuantity,
});

export async function addonCatalogue(sql: Sql | Tx): Promise<OrganisationAddon[]> {
  return (await sql<AddonRow[]>`select * from organisation_addons order by position, key`).map(asAddon);
}

/** How Stripe and the platform's team name each add-on (invoices, tickets). */
export const ADDON_NAMES: Record<OrganisationAddonKey, string> = {
  lab_node: "Academy lab node",
  storage_100gb: "Academy +100 GB storage",
  factory_runs_25: "Academy +25 course factory runs",
  onboarding_team: "Academy onboarding (Team)",
  onboarding_business: "Academy onboarding (Business)",
  onboarding_enterprise: "Academy onboarding (Enterprise)",
  consulting_hour: "Academy consulting, training, data migration",
  subject_review_hour: "Academy subject review",
};

/** Every published add-on with the plans it is for: what the plan dialog offers with each plan. */
export async function publishedAddons(sql: Sql | Tx): Promise<PublicAddon[]> {
  return (await addonCatalogue(sql)).filter((a) => a.published).map(publicAddon);
}

/** The published add-ons an organisation on this plan can get. */
export async function addonsFor(sql: Sql | Tx, plan: PricingPlanKey): Promise<PublicAddon[]> {
  return (await addonCatalogue(sql)).filter((a) => a.published && a.plans.includes(plan)).map(publicAddon);
}
