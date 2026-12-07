import type { ToolSpec } from "./tools.js";
import { teachTools1 } from "./catalogue/teach-1.js";
import { teachTools2 } from "./catalogue/teach-2.js";
import { teachTools3 } from "./catalogue/teach-3.js";
import { teachTools4 } from "./catalogue/teach-4.js";
import { teachTools5 } from "./catalogue/teach-5.js";

/** The teach tools, kept in parts in catalogue/teach-*.ts, in the catalogue's order. */
export const teachTools: ToolSpec[] = [...teachTools1, ...teachTools2, ...teachTools3, ...teachTools4, ...teachTools5];
