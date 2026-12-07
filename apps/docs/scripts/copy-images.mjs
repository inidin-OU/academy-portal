// Copies the help screenshots (apps/web/public/help, made by apps/web/scripts/help-screenshots.mjs)
// into this site's public folder, so a page's /help/<name>.jpg is the same path as in the portal;
// and the portal's favicon, so the site has the Academy's icon in the browser's tab.
import { copyFileSync, cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const from = resolve(here, "../../web/public/help");
const to = resolve(here, "../public/help");
mkdirSync(to, { recursive: true });
// A public checkout has no operator screenshots. Copy images only when supplied by its operator.
if (existsSync(from)) cpSync(from, to, { recursive: true, filter: (p) => !/\.(?:md|txt)$/.test(p) });
copyFileSync(resolve(here, "../../web/src/app/favicon.ico"), resolve(here, "../public/favicon.ico"));
