/** Maps n8n action parameters and credentials to the academy integration API. */
import {
  NodeApiError,
  NodeConnectionTypes,
  type IDataObject,
  type IExecuteFunctions,
  type INodeExecutionData,
  type INodeType,
  type INodeTypeDescription,
  type JsonObject,
} from "n8n-workflow";
import { collect, type Page } from "../../lib/academy.js";
import { academyRequest } from "../../lib/request.js";
import { type Param, OPERATIONS, RESOURCES, operations } from "./operations.js";
import { fields } from "./fields.js";

/** The same key for a retried step of the same execution, so the academy does it once (Z3). */
const idempotencyKey = (ctx: IExecuteFunctions, item: number) =>
  `n8n-${ctx.getExecutionId?.() ?? "manual"}-${ctx.getNode().name}-${item}`.replace(/[^\x21-\x7e]/g, "_").slice(0, 255);

/** Maps each n8n input item to an authenticated academy action and pairs the resulting output items. */
export class Academy implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Academy",
    name: "academy",
    icon: "file:academy.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description:
      "Onboard and offboard people, assign courses, programmes and required trainings, and have courses written in the Academy",
    defaults: { name: "Academy" },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "academyApi", required: true }],
    properties: [
      {
        displayName: "Resource",
        name: "resource",
        type: "options",
        noDataExpression: true,
        default: "person",
        options: RESOURCES,
      },
      ...operations,
      ...fields,
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const out: INodeExecutionData[] = [];
    for (let i = 0; i < items.length; i++) {
      try {
        const resource = this.getNodeParameter("resource", i) as string;
        const operation = this.getNodeParameter("operation", i) as string;
        const op = OPERATIONS.find((o) => o.resource === resource && o.value === operation);
        if (!op) throw new Error(`unknown operation ${resource}: ${operation}`);
        const p: Param = (name, fallback) => this.getNodeParameter(name, i, fallback);
        let result: IDataObject | IDataObject[];
        if (op.list) {
          const returnAll = p("returnAll") as boolean;
          const limit = returnAll ? 0 : (p("limit") as number);
          const query = op.list(p);
          result = (await collect(
            (qs) =>
              academyRequest(this, "GET", op.path(p), { qs: { ...query, ...qs } }) as Promise<unknown> as Promise<Page>,
            returnAll,
            limit,
          )) as IDataObject[];
        } else {
          const headers = op.method === "GET" ? undefined : { "idempotency-key": idempotencyKey(this, i) };
          result = await academyRequest(this, op.method, op.path(p), { body: op.body?.(p), headers });
        }
        for (const json of Array.isArray(result) ? result : [result]) out.push({ json, pairedItem: { item: i } });
      } catch (error) {
        if (this.continueOnFail()) {
          out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
          continue;
        }
        throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
      }
    }
    return [out];
  }
}
