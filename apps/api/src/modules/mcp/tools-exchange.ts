import type { ToolSpec } from "./tools.js";
import { exchangeTools1 } from "./catalogue/exchange-1.js";
import { exchangeTools2 } from "./catalogue/exchange-2.js";
import { exchangeTools3 } from "./catalogue/exchange-3.js";

/** The exchange tools, kept in parts in catalogue/exchange-*.ts, in the catalogue's order. */
export const exchangeTools: ToolSpec[] = [...exchangeTools1, ...exchangeTools2, ...exchangeTools3];
