/** Content Credentials' error, with no imports: errors.ts maps it to a 503, so it stays a leaf. */

/**
 * In production a file the AI made could not be given Content Credentials: the KMS or the signer
 * is away, the certificate is not trusted, or the file can not be signed. The file is not made;
 * the API answers 503 `content_credentials_unavailable` until signing works again.
 */
export class ContentCredentialsUnavailable extends Error {
  readonly statusCode = 503;
  readonly code = "content_credentials_unavailable";
  constructor(readonly reason: string) {
    super("AI media can not be made at the moment: their Content Credentials can not be signed");
  }
}
