import { X509Certificate } from "node:crypto";

/** The common name of a certificate's subject or issuer, else the whole name. */
const commonName = (name: string): string => /(?:^|\n)CN=([^\n]+)/.exec(name)?.[1] ?? name.replace(/\n/g, ", ");

const PEM_CERT = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

const anchorCerts = new Map<string, X509Certificate[]>();
/** The trust anchors (PEM) as certificates, read once per list. */
function anchorCertificates(pem: string): X509Certificate[] {
  let certs = anchorCerts.get(pem);
  if (!certs) {
    certs = (pem.match(PEM_CERT) ?? []).flatMap((c) => {
      try {
        return [new X509Certificate(c)];
      } catch {
        return [];
      }
    });
    anchorCerts.set(pem, certs);
  }
  return certs;
}

/**
 * Where a signing chain doesn't reach the trust list: its last certificate is neither a trust
 * anchor nor issued by one. The usual case is a chain of the signing certificate alone, without the
 * certification authority's intermediate that issued it; a verifier can't link it to the root then.
 * Null where the chain reaches an anchor (the reason lies elsewhere), ends in a root of its own, or
 * can't be read.
 */
export function chainGap(certs: Buffer[], anchorsPem: string): string | null {
  let chain: X509Certificate[];
  try {
    chain = certs.map((c) => new X509Certificate(c));
  } catch {
    return null;
  }
  const last = chain.at(-1);
  if (!last) return null;
  const reaches = anchorCertificates(anchorsPem).some(
    (a) => a.fingerprint256 === last.fingerprint256 || (last.checkIssued(a) && last.verify(a.publicKey)),
  );
  // A root of its own that isn't on the list (a test chain, another list's): nothing is missing.
  if (reaches || (last.checkIssued(last) && last.verify(last.publicKey))) return null;
  const issuer = commonName(last.issuer);
  return chain.length === 1
    ? `the chain holds only the signing certificate; the certificate of "${issuer}" that issued it is missing, so a verifier can't link it to the C2PA trust list. Put the chain in again: the signing certificate first, then "${issuer}" (and any further intermediates, without the root)`
    : `the chain ends with "${commonName(last.subject)}", which isn't on the C2PA trust list nor issued by an authority on it; the certificate of "${issuer}" is missing. Put the chain in again with it (without the root)`;
}
