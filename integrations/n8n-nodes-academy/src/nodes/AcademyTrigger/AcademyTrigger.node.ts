/** Registers n8n webhook subscriptions and validates delivered academy events. */
import {
  NodeConnectionTypes,
  type IDataObject,
  type IHookFunctions,
  type INodeType,
  type INodeTypeDescription,
  type IWebhookFunctions,
  type IWebhookResponseData,
} from "n8n-workflow";
import { EVENTS, eventName, verifySignature } from "../../lib/academy.js";
import { academyRequest } from "../../lib/request.js";

const sameUrl = (a: string, b: string) => {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
};

/**
 * Subscribes itself to the academy's events when the workflow is activated and removes the
 * subscription when it is deactivated, as a REST hook (/v1/integration-api/subscriptions, Z3).
 * Every delivery's signature is checked.
 */
export class AcademyTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Academy Trigger",
    name: "academyTrigger",
    icon: "file:academy.svg",
    group: ["trigger"],
    version: 1,
    subtitle: '={{$parameter["events"].join(", ")}}',
    description: "Starts the workflow when something happens in the Academy",
    defaults: { name: "Academy Trigger" },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: "academyApi", required: true }],
    webhooks: [{ name: "default", httpMethod: "POST", responseMode: "onReceived", path: "webhook" }],
    properties: [
      {
        displayName: "Events",
        name: "events",
        type: "multiOptions",
        required: true,
        default: [],
        description: "The academy only reaches n8n over HTTPS at a public address",
        options: [...EVENTS].sort().map((value) => ({ name: eventName(value), value })),
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData("node");
        if (!data.webhookId) return false;
        const { items } = (await academyRequest(this, "GET", "/v1/integration-api/subscriptions")) as {
          items?: { id: string; url: string }[];
        };
        const url = this.getNodeWebhookUrl("default") ?? "";
        if (items?.some((w) => w.id === data.webhookId && sameUrl(w.url, url))) return true;
        delete data.webhookId;
        delete data.secret;
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const events = this.getNodeParameter("events") as string[];
        const body: IDataObject = {
          url: this.getNodeWebhookUrl("default"),
          events,
          description: `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id}`.slice(0, 200),
        };
        const { id, secret } = (await academyRequest(this, "POST", "/v1/integration-api/subscriptions", { body })) as {
          id?: string;
          secret?: string;
        };
        if (!id || !secret) return false;
        const data = this.getWorkflowStaticData("node");
        data.webhookId = id;
        data.secret = secret;
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData("node");
        if (data.webhookId) {
          try {
            await academyRequest(
              this,
              "DELETE",
              `/v1/integration-api/subscriptions/${encodeURIComponent(String(data.webhookId))}`,
            );
          } catch (error) {
            // Already gone in the academy: nothing left to remove.
            if ((error as { httpCode?: string }).httpCode !== "404") return false;
          }
        }
        delete data.webhookId;
        delete data.secret;
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const req = this.getRequestObject();
    const secret = String(this.getWorkflowStaticData("node").secret ?? "");
    const raw = (req as unknown as { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!verifySignature(secret, req.headers, raw)) {
      this.getResponseObject().status(401).send("invalid signature").end();
      return { noWebhookResponse: true };
    }
    return { workflowData: [[{ json: this.getBodyData() }]] };
  }
}
