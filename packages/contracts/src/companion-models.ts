/**
 * The learning app's model catalog (ADR 0378): the local models the app may run, as a signed list.
 *
 * `GET /v1/companion/models/catalog` answers `{ catalog: "<JWS>" }`, a JWS in compact form (RFC 7515)
 * with the protected header `{ alg: "ES256", kid, typ: "model-catalog+jws" }` and the payload
 * `ModelCatalogPayload` as JSON. The app checks the signature with a public key it ships with
 * (`GET /v1/companion/models/catalog-keys` lists them), the type, the origin and the expiry, and
 * every file it downloads against the `sha256` of the signed list.
 */

export const MODEL_CATALOG_JWS_TYPE = "model-catalog+jws";
/** How long a signed catalog is valid: an old one cannot be replayed later than this. */
export const MODEL_CATALOG_VALID_SECONDS = 24 * 60 * 60;

export interface ModelCatalogFile {
  name: string;
  sizeBytes: number;
  /** Lower-case hex. */
  sha256: string;
  /** On the API's own origin: `<origin>/v1/companion/models/<id>/files/<name>`, with Range. */
  url: string;
}

export interface ModelCatalogEntry {
  id: string;
  displayName: string;
  family: string;
  format: "gguf" | "litertlm";
  provider: string;
  license: { spdx: string; url: string };
  modelCard: string | null;
  minRamMb: number;
  files: ModelCatalogFile[];
  // What the model is (ADR 0392), each only when the console filled it in.
  /** The maker's version, e.g. "25.12". */
  version?: string;
  /** Parameters of the language model as its model card states them. */
  parameterCount?: number;
  /** How the listed file is quantised, e.g. "Q4_K_M". */
  quantization?: string;
  /** The longest context in tokens. */
  contextTokens?: number;
  /** BCP 47 codes of the languages the model card names. */
  languages?: string[];
  /** What the listed file can do. */
  capabilities?: ModelCapability[];
  /** In a sentence or two, what it is good for. */
  summary?: { de?: string; en?: string };
  /** When the maker released it (YYYY-MM-DD). */
  releasedOn?: string;
}

export const MODEL_CAPABILITIES = ["chat", "instructions", "tools", "json", "vision", "reasoning"] as const;
export type ModelCapability = (typeof MODEL_CAPABILITIES)[number];

export interface ModelCatalogPayload {
  /** Grows with every change of the list; the app never goes back to a lower one. */
  catalogVersion: number;
  /** The API's origin the catalog belongs to (`PUBLIC_API_URL`). */
  origin: string;
  issuedAt: string;
  expiresAt: string;
  models: ModelCatalogEntry[];
}

export interface ModelCatalogResponse {
  catalog: string;
}

/** The public keys the catalog is signed with (JWK, P-256), the active one first. */
export interface ModelCatalogKeysResponse {
  keys: { kty: "EC"; crv: "P-256"; x: string; y: string; kid: string; alg: "ES256"; use: "sig" }[];
}
