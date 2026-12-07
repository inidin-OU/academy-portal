/** Public directory failures carry a support reference tying them to the operator's log. */
import { randomUUID } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";
import { GraphError } from "../../auth/graph.js";
import { HttpError } from "../../errors.js";

const internalReason = "The directory operation could not be completed.";
const cycleReason = "The reporting line would be circular or too deep.";
const managerWarning =
  "manager references could not be resolved to active organisation people; sync their groups and retry";

function providerReasons(service: string, forbidden: string) {
  const fallback = `${service} could not complete the request. Check the directory connection.`;
  const byStatus = new Map<number, string>([
    [401, `${service} rejected the sign-in (401). Check the directory credentials.`],
    [403, forbidden],
    [404, `${service} could not find the requested directory resource (404).`],
    [429, `${service} has temporarily limited requests (429). Retry later.`],
  ]);
  return { byStatus, fallback };
}

const google = providerReasons(
  "Google Directory",
  "Google refused access (403). Check domain-wide delegation for admin.directory.group.readonly and admin.directory.group.member.readonly.",
);
const microsoft = providerReasons(
  "Microsoft Graph",
  "Microsoft Graph refused access (403). Grant GroupMember.Read.All and User.Read.All application permissions with admin consent.",
);
const publicReasons = new Set([
  internalReason,
  cycleReason,
  google.fallback,
  microsoft.fallback,
  ...google.byStatus.values(),
  ...microsoft.byStatus.values(),
]);

/** A successful sync can still report unresolved people using only the controlled count. */
export const unresolvedManagerWarning = (count: number): string => `${count} ${managerWarning}`;

/** Older team rows can contain raw diagnostics. Only display messages that Academy itself could have issued. */
export function storedDirectoryMessage(message: string | null): string | null {
  if (message === null) return null;
  const count = Number.parseInt(message, 10);
  if (Number.isSafeInteger(count) && count > 0 && message === unresolvedManagerWarning(count)) return message;
  const [, reason, reference] = /^(.*?) Reference: ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(message) ?? [];
  if (reason && reference && publicReasons.has(reason)) return `${reason} Reference: ${reference}`;
  return "An earlier directory synchronization failed. Run it again for a support reference.";
}

function publicReason(provider: string | undefined, err: unknown): string {
  if (err instanceof HttpError && err.code === "manager_cycle") return cycleReason;
  if (!(err instanceof GraphError)) return internalReason;
  const reasons = provider === "google" ? google : microsoft;
  return reasons.byStatus.get(err.status) ?? reasons.fallback;
}

/** Keep raw provider, database and key service diagnostics in the operator's log. */
export function directoryFailure(
  log: Pick<FastifyBaseLogger, "warn">,
  connection: { id: string; provider: string } | null,
  err: unknown,
): string {
  const reference = randomUUID();
  log.warn({ err, reference, connection: connection?.id }, "directory operation failed");
  return `${publicReason(connection?.provider, err)} Reference: ${reference}`;
}
