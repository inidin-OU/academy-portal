/** What the store's parts share. */
export const iso = (d: Date | null) => (d ? d.toISOString() : null);
