// How the API stops on SIGTERM (systemd's stop, update.sh's switch). It stops taking requests at
// once (new ones on an open connection get 503), lets running ones finish, then closes Redis and the
// database. Requests still open after SHUTDOWN_GRACE_MS (a stream, a long poll) are cut; whatever is
// still running after SHUTDOWN_BOUND_MS ends with the process. The units' TimeoutStopSec= is a little
// longer than the bound (deploy/academy-api.service), so systemd's SIGKILL never comes first.

/** Running requests may finish within this time. */
export const SHUTDOWN_GRACE_MS = 15_000;
/** After this the process exits, whatever still runs. */
export const SHUTDOWN_BOUND_MS = 25_000;
