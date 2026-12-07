import type { ToolSpec } from "./tools.js";
import { filesTools1 } from "./catalogue/files-1.js";
import { filesTools2 } from "./catalogue/files-2.js";

/** The files tools, kept in parts in catalogue/files-*.ts, in the catalogue's order. */
export const fileTools: ToolSpec[] = [...filesTools1, ...filesTools2];
