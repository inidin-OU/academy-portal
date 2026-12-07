// Runs first before each test file, in its worker (vitest.config.ts): Node counts in the platform zone, as the
// API does after its start (ADR 0535), whatever the machine says: a TZ from Git Bash doesn't reach Node on
// Windows, and CI's machines count in UTC. TEST_TZ puts Node in another zone (the zone shaker: the same tests
// must come out the same), TEST_DB_TIME_ZONE the database sessions (db/client.ts).
import { platformTimeZone, setProcessZone } from "../src/time/platform-zone.js";

setProcessZone(process.env.TEST_TZ?.trim() || platformTimeZone());
