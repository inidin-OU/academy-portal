/** A catalog with the same shape as English, every leaf a string. */
export type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;
/** Dotted keys of a nested catalog: "nav.home", "auth.login.title", … */
export type Paths<T> = { [K in keyof T & string]: T[K] extends string ? K : Join<K, Paths<T[K]>> }[keyof T & string];

/** A translation still in progress: missing texts fall back to English. Switched to Widen once complete. */
export type Draft<T> = { [K in keyof T]?: T[K] extends string ? string : Draft<T[K]> };
