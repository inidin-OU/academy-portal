// Imported first by the API's entry (main.ts): the platform zone (PLATFORM_TIME_ZONE) becomes Node's zone before
// any other module is evaluated and reads a time (portal ADR 0535). An unknown zone stops the start here. The console
// keeps an exact copy of this file (the copy guard, portal ADR 0568).
import { platformTimeZone, setProcessZone } from "./platform-zone.js";

setProcessZone(platformTimeZone());
