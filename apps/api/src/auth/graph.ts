// Microsoft Graph and Google: their endpoints, the app-only token and a reader of Graph lists page by page.
import { unreadBody } from "../logging/ignored.js";
/** Where Microsoft's sign-in and Graph live (overridden in tests and for national clouds). */
export interface GraphEndpoints {
  loginUrl: string;
  graphUrl: string;
}

export const defaultGraphEndpoints: GraphEndpoints = {
  loginUrl: "https://login.microsoftonline.com",
  graphUrl: "https://graph.microsoft.com",
};

/** Where Google's token endpoint and Directory API live (overridden in tests). */
export interface GoogleEndpoints {
  tokenUrl: string;
  directoryUrl: string;
}

export const defaultGoogleEndpoints: GoogleEndpoints = {
  tokenUrl: "https://oauth2.googleapis.com/token",
  directoryUrl: "https://admin.googleapis.com/admin/directory/v1",
};

/** An app-only token for Microsoft Graph (client credentials of an Entra app registration). */
export async function clientCredentialsToken(
  ends: GraphEndpoints,
  app: { tenantId: string; clientId: string; clientSecret: string; scope?: string },
  fetcher: typeof fetch = fetch,
): Promise<{ value: string; expiresAt: number }> {
  const graph = ends.graphUrl.replace(/\/$/, "");
  const res = await fetcher(
    `${ends.loginUrl.replace(/\/$/, "")}/${encodeURIComponent(app.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: app.clientId,
        client_secret: app.clientSecret,
        scope: app.scope ?? `${graph}/.default`,
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const body = (await res.json().catch(unreadBody("auth.graph", {}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !body.access_token)
    throw new GraphError(
      res.status,
      `Microsoft sign-in failed (${res.status}): ${body.error_description?.split("\r\n")[0] ?? "no token"}`,
    );
  return { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
}

export class GraphError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Reads from Microsoft Graph as an app, following `@odata.nextLink` pages. */
export class GraphReader {
  constructor(
    private readonly ends: GraphEndpoints,
    private readonly token: string,
  ) {}

  async all<T>(path: string, headers: Record<string, string> = {}, max = 50_000): Promise<T[]> {
    const out: T[] = [];
    let url: string | undefined = `${this.ends.graphUrl.replace(/\/$/, "")}${path}`;
    while (url && out.length < max) {
      const res = await fetch(url, {
        headers: { authorization: `Bearer ${this.token}`, accept: "application/json", ...headers },
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json().catch(unreadBody("auth.graph", {}))) as {
        value?: T[];
        "@odata.nextLink"?: string;
        error?: { code?: string; message?: string };
      };
      if (!res.ok)
        throw new GraphError(
          res.status,
          `Microsoft Graph ${res.status}${body.error?.code ? ` ${body.error.code}` : ""}: ${body.error?.message ?? ""}`,
        );
      out.push(...(body.value ?? []));
      url = body["@odata.nextLink"];
    }
    return out;
  }
}
