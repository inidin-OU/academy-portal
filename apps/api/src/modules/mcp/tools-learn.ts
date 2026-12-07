import type { ToolSpec } from "./tools.js";
import { learnTools1 } from "./catalogue/learn-1.js";
import { learnTools2 } from "./catalogue/learn-2.js";
import { learnTools3 } from "./catalogue/learn-3.js";
import { learnTools4 } from "./catalogue/learn-4.js";

/** The learn tools, kept in parts in catalogue/learn-*.ts, in the catalogue's order. */
export const learnTools: ToolSpec[] = [...learnTools1, ...learnTools2, ...learnTools3, ...learnTools4];
