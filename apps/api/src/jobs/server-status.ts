// This process's own checks for the console: its service check and its TLS handshakes' key exchange (ADR 0468, 0628).
import { hostname } from "node:os";
import { reportServices, SERVICE_CHECK_EVERY_MS } from "../ops/server-status.js";
import { startHandshakeFlush } from "../ops/tls-handshakes.js";
import type { JobContext } from "./context.js";

/** This process's own service check: first after 30 seconds, then every SERVICE_CHECK_EVERY_MS. */
export function startServiceCheck({ services, log, config }: JobContext) {
  // The server status is the admin console's (its ADR 0001): it reads every server's host probe. This
  // process only checks what its own API needs and nobody else sees, its malware scanner, every five
  // minutes, and reports it to the console (ADR 0468), whose alarm decides on the alert and the ticket (not while testing).
  const sample = () =>
    void (config.env === "test" ? Promise.resolve() : reportServices({ sql: services.sql, log }, hostname())).catch(
      (err) => log.error({ err }, "service check failed"),
    );
  const sampleFirst = setTimeout(sample, 30_000);
  const sampleTimer = setInterval(sample, SERVICE_CHECK_EVERY_MS);
  sampleFirst.unref();
  sampleTimer.unref();
  // Its outgoing handshakes' key exchange, for the console's post-quantum overview (ADR 0628).
  const handshakeTimer = startHandshakeFlush(services.sql, log);
  return { sampleFirst, sampleTimer, handshakeTimer };
}
