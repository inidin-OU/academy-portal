import type {
  IAuthenticateGeneric,
  ICredentialDataDecryptedObject,
  ICredentialTestRequest,
  ICredentialType,
  IDataObject,
  IHttpRequestHelper,
  INodeProperties,
} from "n8n-workflow";
import { basic } from "../lib/academy.js";

/**
 * A machine client of the organisation (Administration → Integrations → Machine access).
 * n8n swaps its ID and secret for a 15-minute token and fetches a new one when it expires.
 * The API's address is required and has no default: every
 * installation of the open-source Academy has its own, none is presumed.
 */
export class AcademyApi implements ICredentialType {
  name = "academyApi";
  displayName = "Academy API";
  icon = "file:academy.svg" as const;
  documentationUrl = "https://www.npmjs.com/package/n8n-nodes-academy";
  properties: INodeProperties[] = [
    {
      displayName: "API Address",
      name: "baseUrl",
      type: "string",
      default: "",
      required: true,
      placeholder: "https://api.academy.example.com",
      description:
        "The address of your academy's API, without a path (its interactive documentation is at /v1/api-docs there)",
    },
    { displayName: "Client ID", name: "clientId", type: "string", default: "", required: true },
    {
      displayName: "Client Secret",
      name: "clientSecret",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
    },
    { displayName: "Access Token", name: "accessToken", type: "hidden", typeOptions: { expirable: true }, default: "" },
  ];

  async preAuthentication(this: IHttpRequestHelper, credentials: ICredentialDataDecryptedObject): Promise<IDataObject> {
    const base = String(credentials.baseUrl ?? "").replace(/\/+$/, "");
    const response = await this.helpers.httpRequest({
      method: "POST",
      url: `${base}/v1/integration-oauth/token`,
      body: "grant_type=client_credentials",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: basic(String(credentials.clientId), String(credentials.clientSecret)),
      },
    });
    const token = (typeof response === "string" ? JSON.parse(response) : response) as { access_token?: string };
    if (!token.access_token) throw new Error("The academy issued no access token");
    return { accessToken: token.access_token };
  }

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: { headers: { Authorization: "=Bearer {{$credentials.accessToken}}" } },
  };

  // Issuing the token proves the ID and secret; the request itself only needs the address.
  test: ICredentialTestRequest = {
    request: { baseURL: "={{$credentials.baseUrl.replace(/\\/+$/, '')}}", url: "/healthz" },
  };
}
