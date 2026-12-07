/**
 * The settings of Content Credentials (C2PA): the signer's certificate and key, where the key is kept (a file,
 * a transit KMS or OVHcloud's KMS), and their start checks. The last part of `Config`.
 */

/** The Content Credentials' settings, as config.ts has parsed them. */
interface C2paEnv {
  C2PA_SIGNING_CERT?: string;
  C2PA_SIGNING_KEY?: string;
  C2PA_SIGNING_ALG: "es256" | "es384" | "es512" | "ps256" | "ps384" | "ps512" | "ed25519";
  C2PA_TSA_URL?: string;
  C2PA_TSA_HEADER?: string;
  C2PA_COMPRESS_MANIFESTS: "on" | "off";
  C2PA_MODE: "production" | "test" | "off";
  C2PA_TRUST_ANCHORS?: string;
  C2PA_KEY_SOURCE?: "file" | "transit" | "okms";
  C2PA_OKMS_ENDPOINT?: string;
  C2PA_OKMS_ID?: string;
  C2PA_OKMS_KEY_ID?: string;
  C2PA_OKMS_CLIENT_CERT?: string;
  C2PA_OKMS_CLIENT_KEY?: string;
  C2PA_OKMS_TOKEN_FILE?: string;
  C2PA_TRANSIT_ADDR?: string;
  C2PA_TRANSIT_TOKEN_FILE?: string;
  C2PA_TRANSIT_KEY: string;
  C2PA_TRANSIT_MOUNT: string;
  C2PA_SIGNER_SOCKET?: string;
}

/** Production names where the key is; a key in a KMS comes with its address and a way to sign in. */
export function checkContentCredentials(parsed: C2paEnv) {
  if (parsed.C2PA_MODE === "production" && !parsed.C2PA_KEY_SOURCE)
    throw new Error(
      "C2PA_MODE=production needs C2PA_KEY_SOURCE said outright: transit (the key stays in a KMS) or file",
    );
  if (parsed.C2PA_KEY_SOURCE === "transit" && !(parsed.C2PA_TRANSIT_ADDR && parsed.C2PA_TRANSIT_TOKEN_FILE))
    throw new Error("C2PA_KEY_SOURCE=transit needs C2PA_TRANSIT_ADDR and C2PA_TRANSIT_TOKEN_FILE");
  if (parsed.C2PA_KEY_SOURCE === "okms") {
    if (!(parsed.C2PA_OKMS_ENDPOINT && parsed.C2PA_OKMS_ID && parsed.C2PA_OKMS_KEY_ID && parsed.C2PA_SIGNING_CERT))
      throw new Error(
        "C2PA_KEY_SOURCE=okms needs C2PA_OKMS_ENDPOINT, C2PA_OKMS_ID, C2PA_OKMS_KEY_ID and C2PA_SIGNING_CERT (the certificate chain)",
      );
    if (!parsed.C2PA_OKMS_TOKEN_FILE && !(parsed.C2PA_OKMS_CLIENT_CERT && parsed.C2PA_OKMS_CLIENT_KEY))
      throw new Error(
        "C2PA_KEY_SOURCE=okms needs C2PA_OKMS_CLIENT_CERT with C2PA_OKMS_CLIENT_KEY, or C2PA_OKMS_TOKEN_FILE",
      );
  }
}

/** `config.contentCredentials`: how AI-made media are signed. */
export function contentCredentialSettings(parsed: C2paEnv) {
  return {
    cert: parsed.C2PA_SIGNING_CERT ?? null,
    key: parsed.C2PA_SIGNING_KEY ?? null,
    alg: parsed.C2PA_SIGNING_ALG,
    tsaUrl: parsed.C2PA_TSA_URL ?? null,
    socket: parsed.C2PA_SIGNER_SOCKET ?? null,
    tsaHeaders: parsed.C2PA_TSA_HEADER
      ? [
          [
            parsed.C2PA_TSA_HEADER.slice(0, parsed.C2PA_TSA_HEADER.indexOf(":")).trim(),
            parsed.C2PA_TSA_HEADER.slice(parsed.C2PA_TSA_HEADER.indexOf(":") + 1).trim(),
          ] as [string, string],
        ]
      : [],
    compress: parsed.C2PA_COMPRESS_MANIFESTS === "on",
    /** Signed files taken in as ingredients (ADR 0385): only from the admin console's settings. */
    ingestSigned: false,
    trustAnchors: parsed.C2PA_TRUST_ANCHORS ?? null,
    mode: parsed.C2PA_MODE,
    /** The key in OVHcloud KMS (C2PA_KEY_SOURCE=okms). */
    okms:
      parsed.C2PA_KEY_SOURCE === "okms"
        ? {
            endpoint: parsed.C2PA_OKMS_ENDPOINT!,
            okmsId: parsed.C2PA_OKMS_ID!,
            keyId: parsed.C2PA_OKMS_KEY_ID!,
            chainFile: parsed.C2PA_SIGNING_CERT!,
            clientCert: parsed.C2PA_OKMS_CLIENT_CERT ?? null,
            clientKey: parsed.C2PA_OKMS_CLIENT_KEY ?? null,
            tokenFile: parsed.C2PA_OKMS_TOKEN_FILE ?? null,
          }
        : null,
    /** The key in a KMS (C2PA_KEY_SOURCE=transit); null: a key file of this server. */
    transit:
      parsed.C2PA_KEY_SOURCE === "transit"
        ? {
            addr: parsed.C2PA_TRANSIT_ADDR!,
            tokenFile: parsed.C2PA_TRANSIT_TOKEN_FILE!,
            key: parsed.C2PA_TRANSIT_KEY,
            mount: parsed.C2PA_TRANSIT_MOUNT,
          }
        : null,
  };
}
