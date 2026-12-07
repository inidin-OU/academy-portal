import type { ToolSpec } from "./tools.js";
import { creativeTools1 } from "./catalogue/creative-1.js";
import { creativeTools2 } from "./catalogue/creative-2.js";
import { creativeTools3 } from "./catalogue/creative-3.js";

/** The creative tools, kept in parts in catalogue/creative-*.ts, in the catalogue's order. */
export const creativeTools: ToolSpec[] = [...creativeTools1, ...creativeTools2, ...creativeTools3];
