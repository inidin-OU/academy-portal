/** Error codes of the data API and the channel, as `{ error, message }` bodies and channel results. */
export const connectorErrors = [
  "unauthorized",
  "connector_revoked",
  "connector_outdated",
  "connector_type_mismatch",
  "manifest_invalid",
  "settings_invalid",
  "source_not_found",
  "content_type_unsupported",
  "file_type_unsupported",
  "files_not_allowed",
  "too_large",
  "rate_limited",
  "not_supported",
  "path_outside_root",
  "source_unreachable",
  "source_denied",
  "internal",
] as const;
export type ConnectorErrorCode = (typeof connectorErrors)[number];

/** An error a connector can return over the channel; the portal shows its code, not the message. */
export class ConnectorError extends Error {
  constructor(
    readonly code: ConnectorErrorCode,
    message: string,
  ) {
    super(message);
  }
}
