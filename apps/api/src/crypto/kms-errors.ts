/** The key service's errors, with no imports: errors.ts maps them to answers, so they stay a leaf. */

/** Thrown when a key exists but cannot be used right now (e.g. the tenant's key service is unreachable or refused). */
export class KeyUnavailableError extends Error {}
/** Thrown when data was encrypted under a key that has been destroyed (crypto-shredded). */
export class KeyDestroyedError extends Error {}
