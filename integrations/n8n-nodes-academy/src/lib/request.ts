/** Sends authenticated requests from the n8n action and trigger nodes. */
import type { IDataObject, IExecuteFunctions, IHookFunctions, IHttpRequestMethods } from "n8n-workflow";

/** One call to the academy's API with the node's credential; n8n fetches a fresh token when it is refused. */
export async function academyRequest(
  ctx: IExecuteFunctions | IHookFunctions,
  method: IHttpRequestMethods,
  path: string,
  { body, qs, headers }: { body?: IDataObject | undefined; qs?: IDataObject; headers?: IDataObject | undefined } = {},
): Promise<IDataObject> {
  const credentials = await ctx.getCredentials("academyApi");
  const base = String(credentials.baseUrl ?? "").replace(/\/+$/, "");
  return ctx.helpers.httpRequestWithAuthentication.call(ctx, "academyApi", {
    method,
    url: base + path,
    json: true,
    ...(body ? { body } : {}),
    ...(qs ? { qs } : {}),
    ...(headers ? { headers } : {}),
  }) as Promise<IDataObject>;
}
