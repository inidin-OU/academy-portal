import { z } from "zod";

// In the browser zod checks once whether it may compile its parsers with `Function`; the web app's
// Content Security Policy forbids that, so the check only produced violation reports. On the server
// nothing changes.
if (typeof window !== "undefined") z.config({ jitless: true });
