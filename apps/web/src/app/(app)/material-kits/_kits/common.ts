/** What the kits page and its editor share: a blank kit, the kit being edited, and prices typed as text. */

import { type KitInput, type KitItem } from "@academy/contracts";

/** A kit being put together: a new one (no id) or the next version of an existing one. */
export type KitEditing = { id: string | null; value: KitInput };

/** An empty line of a kit: one of nothing yet. */
export const blankItem = (): KitItem => ({
  name: "",
  quantity: 1,
  unit: "",
  unitPriceCents: null,
  note: "",
  link: null,
  picture: null,
});
/** A new kit: a package with one empty line, in euros. */
export const blank = (): KitInput => ({
  title: "",
  delivery: "package",
  items: [blankItem()],
  instructions: "",
  shippingCents: null,
  currency: "eur",
});
/** A typed amount ("4,50" or "4.50") in cents; empty means no price. */
export const cents = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(",", ".")) * 100));
/** Cents as the text of a price field; no price is an empty field. */
export const amount = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
