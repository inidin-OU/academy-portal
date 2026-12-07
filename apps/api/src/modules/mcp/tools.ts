import { learnTools } from "./tools-learn.js";
import { teachTools } from "./tools-teach.js";
import { creativeTools } from "./tools-creative.js";
import { exchangeTools } from "./tools-exchange.js";
import { manageTools } from "./tools-manage.js";
import { fileTools } from "./tools-files.js";
import { agentRuleTools } from "./tools-agents.js";
import { labAiTools } from "./tools-lab-ai.js";
import { kitTools } from "./tools-kits.js";
import { branchTools } from "./tools-branches.js";
import { courseLifecycleTools } from "./tools-course-lifecycle.js";
import type { Permission } from "@academy/contracts";
import type { z } from "zod";
import { coreTools1 } from "./catalogue/core-1.js";
import { coreTools2 } from "./catalogue/core-2.js";
import { coreTools3 } from "./catalogue/core-3.js";
import { coreTools4 } from "./catalogue/core-4.js";
import { coreTools5 } from "./catalogue/core-5.js";
import { coreTools6 } from "./catalogue/core-6.js";
import { coreToolsTail } from "./catalogue/core-tail.js";

/**
 * The MCP tool catalogue. Every tool is one call to an existing REST route, made as the
 * token's owner: permissions, tenant isolation, validation and the audit trail are exactly
 * those of the portal. `{name}` in a path is filled from the input field of that name;
 * `query` fields go into the query string; everything else is the JSON body.
 */
export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  /** What the caller needs to use it (tools they may not use are not listed). */
  permission: Permission | readonly Permission[];
  input: z.ZodObject;
  query?: string[];
  /**
   * The body is a file: this input field carries it as Base64 (up to about 4 MB through MCP), sent as
   * raw bytes with a fixed content type or the one in `contentTypeField` (default "contentType").
   * `sizeHeader` names a request header the server fills with the decoded file's byte count, for
   * routes that reserve the announced size before reading the body.
   */
  fileBody?: { field: string; contentType?: string; contentTypeField?: string; sizeHeader?: string };
  /** Input fields sent as request headers (header name → input field), e.g. a file's name. */
  headers?: Record<string, string>;
  /** The body is this one input field, sent as-is (e.g. raw caption text). */
  rawBody?: { field: string; contentType: string };
  /** Fixed body fields (e.g. a confirmation phrase the route requires). */
  fixedBody?: Record<string, unknown>;
  /** Irreversible: the caller must pass confirm: true. */
  dangerous?: boolean;
  /** Answered locally, not by a route. */
  local?: () => unknown;
}

const tools: ToolSpec[] = [
  ...coreTools1,
  ...coreTools2,
  ...coreTools3,
  ...coreTools4,
  ...coreTools5,
  ...coreTools6,
  ...coreToolsTail,
];
tools.push(
  ...learnTools,
  ...teachTools,
  ...kitTools,
  ...creativeTools,
  ...exchangeTools,
  ...branchTools,
  ...courseLifecycleTools,
);
tools.push(...manageTools, ...agentRuleTools, ...fileTools, ...labAiTools);

export const TOOLS: ReadonlyMap<string, ToolSpec> = new Map(tools.map((t) => [t.name, t]));
