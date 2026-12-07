/** Amounts and buyer details shared by marketplace sales and their corrective documents. */
/** The tax in a gross price at a rate. */
export const taxIn = (grossCents: number, rateBps: number) =>
  rateBps <= 0 ? 0 : Math.round((grossCents * rateBps) / (10000 + rateBps));

/** The buyer details recorded on the sale and retained on its corrections. */
export interface Buyer {
  name: string | null;
  email: string | null;
  address: string | null;
  country: string | null;
  vatId: string | null;
}
