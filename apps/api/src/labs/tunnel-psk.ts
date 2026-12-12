/**
 * The lab tunnel's preshared keys (ADR 0609): one random 256-bit key per node, mixed into WireGuard's handshake so
 * a recorded tunnel stays closed to a quantum computer. The key is sealed with the platform's master key, bound to
 * the node's WireGuard public key; the node gets it in its join's answer over TLS, the hub's sync from here.
 */
import { randomBytes } from "node:crypto";
import { open, seal } from "../crypto/kms.js";

/** What the sealed key is bound to: its node's WireGuard public key. */
const aad = (publicKey: string) => `lab-wg-psk:${publicKey}`;

/** A new preshared key as WireGuard writes it: base64 of 32 random bytes. */
export function newTunnelPsk(): string {
  return randomBytes(32).toString("base64");
}

/** Seals a node's preshared key with the master key, for its row in lab_nodes. */
export function sealTunnelPsk(masterKey: Buffer, psk: string, publicKey: string): Buffer {
  return seal(masterKey, Buffer.from(psk, "base64"), aad(publicKey));
}

/** Opens a node's preshared key; throws when it was sealed for another public key or with another master key. */
export function openTunnelPsk(masterKey: Buffer, sealed: Buffer, publicKey: string): string {
  return open(masterKey, sealed, aad(publicKey)).toString("base64");
}
