/**
 * The rotation of the private network's certificates as a node sees it (ADR 0617, post-quantum stage 2): the lab CAs
 * a node trusts for the door, and its own dispatch certificate. Both go over the one channel already authenticated
 * both ways: the node's call through the door (TLS 1.3, the lab CA it trusts now) with its own token. So a rotation,
 * and a change of key type (ML-DSA in stage 3), needs no person and no new pairing.
 */
import type { Sql } from "../db/client.js";
import { checkDispatchCert, readLabCa, type LabDoor } from "./joins.js";
import type { LabNodeRow } from "./nodes.js";

/** How long the certificate before stays trusted after a node handed in its next one. */
export const PREVIOUS_CERT_HOURS = 24;

/**
 * The lab CAs to hand a node now: read again from the file (the rotation's timer writes it), the one read at the
 * start when the file can't be read just now.
 */
export function doorCa(door: LabDoor): string {
  if (!door.caFile) return door.ca;
  try {
    return readLabCa(door.caFile);
  } catch {
    return door.ca;
  }
}

/**
 * A node's next dispatch certificate: checked as at its join (one certificate for its address, a strong key, valid
 * for a day at least), then pinned; the one before stays trusted for PREVIOUS_CERT_HOURS while the node switches.
 * The same certificate again changes nothing. Only a node in the private network has one (throws JoinError else).
 */
export async function rotateDispatchCert(sql: Sql, node: LabNodeRow, pem: string): Promise<"pinned" | "same"> {
  if (!node.dispatchCert || !node.tunnelIp)
    throw new Error("only a node in the private network has a dispatch certificate");
  const cert = checkDispatchCert(pem, node.tunnelIp);
  if (cert === node.dispatchCert) return "same";
  await sql`
    update lab_nodes set dispatch_cert_previous = dispatch_cert,
      dispatch_cert_previous_until = now() + make_interval(hours => ${PREVIOUS_CERT_HOURS}), dispatch_cert = ${cert}
    where id = ${node.id} and status <> 'removed' and dispatch_cert is not null`;
  return "pinned";
}
