import type { ToolSpec } from "./tools.js";
import { manageTools1 } from "./catalogue/manage-1.js";
import { manageTools2 } from "./catalogue/manage-2.js";
import { manageTools3 } from "./catalogue/manage-3.js";
import { manageTools4 } from "./catalogue/manage-4.js";
import { manageTools5 } from "./catalogue/manage-5.js";

/** The manage tools, kept in parts in catalogue/manage-*.ts, in the catalogue's order. */
export const manageTools: ToolSpec[] = [
  ...manageTools1,
  ...manageTools2,
  ...manageTools3,
  ...manageTools4,
  ...manageTools5,
];
