/**
 * A material kit's saved versions as the class room and the courses read them, and the packing list
 * built from one; shared by the project kit, its export and the organisation's kits.
 */
import type { KitItem, KitVersion } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";

export type VersionRow = Omit<KitVersion, "createdAt"> & { createdAt: Date };
// Lines saved before shops and pictures (ADR 0199) have neither.
export const versionJson = (v: VersionRow): KitVersion => ({
  ...v,
  items: v.items.map((i) => ({ ...i, link: i.link ?? null, picture: i.picture ?? null })),
  createdAt: v.createdAt.toISOString(),
});
export const VERSION = (tx: Tx) =>
  tx`v.id, v.kit_id, v.number, k.title, v.delivery, v.items, v.instructions, v.shipping_cents, v.currency, v.total_cents, v.created_at`;

export async function loadKitVersion(tx: Tx, versionId: string): Promise<KitVersion | null> {
  const [v] = await tx<
    VersionRow[]
  >`select ${VERSION(tx)} from material_kit_versions v join material_kits k on k.id = v.kit_id where v.id = ${versionId}`;
  return v ? versionJson(v) : null;
}

/** Things participants get themselves have no packages to send, track or address (ADR 0199). */
export const selfSourced = () =>
  new HttpError(409, "kit_self_sourced", "participants get the things on this list themselves: there are no packages");

/** Everything for the whole class: each line's quantity per person times the participants. */
export function packingList(items: KitItem[], people: number) {
  return items.map((i) => ({ name: i.name, unit: i.unit, quantity: Math.round(i.quantity * people * 1000) / 1000 }));
}
