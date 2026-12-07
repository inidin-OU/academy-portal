// The runtime helpers of the web API client (lib/api.ts and lib/api/*): requests, downloads, uploads.
import type { ApiError } from "@academy/contracts";
import { API_URL, ApiRequestError, setApiUrl } from "./api-base";
import { sessionHeaders } from "./session-slot";

/** The cell an organisation lives in (data residency), as a 421 answer names it. */
export interface CellInfo {
  id: string;
  region: string;
  apiUrl: string;
}

/** A JSON request of the integration pages: `method` (GET unless told) with an optional body. */
export const integrationRequest = <T>(path: string, token: string, method = "GET", body?: unknown) =>
  request<T>(path, { token, method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/**
 * Sent when the API turns a session's token away (it was signed out, or the person's roles grew since:
 * migrations/0214_roles_changed_at.sql); the sign-in (lib/auth.tsx) then drops that session.
 */
export const SESSION_ENDED = "academy:session-ended";

/** Sent when a course waits for a free learner's statement of being 18 or older (ADR 0304): the age question (components/age.tsx) opens. */
export const AGE_REQUIRED = "academy:age-required";

/**
 * A request that fails at once never reached the server: the browser sent it on a connection it had
 * kept open after a pause, which the server had already closed. Browsers repeat such GETs by
 * themselves but not POSTs, so the first "Send" after a pause failed with "server unreachable". It is
 * sent once more; one that fails later (or was cancelled) is not, as it may have arrived.
 */
export async function fetchOnceMore(input: string, init: RequestInit): Promise<Response> {
  const started = Date.now();
  try {
    return await fetch(input, init);
  } catch (err) {
    if (init.signal?.aborted || !(err instanceof TypeError) || Date.now() - started > 3000) throw err;
    return fetch(input, init);
  }
}

/**
 * A JSON request to the API with the session's token; a refused one throws ApiRequestError (after telling
 * the page, see tellPage), a 421 switches to the organisation's cell once and asks again.
 */
export async function request<T>(
  path: string,
  init: RequestInit & { token?: string | null; retried?: boolean; retryNetwork?: boolean } = {},
): Promise<T> {
  const { token, retried, retryNetwork = true, ...rest } = init;
  const send = retryNetwork ? fetchOnceMore : fetch;
  // The session's token is a cookie the browser adds (ADR 0371); the bearer is its handle.
  const res = await send(`${API_URL}${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      ...(rest.body ? { "content-type": "application/json" } : {}),
      ...sessionHeaders(token),
      ...rest.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as (ApiError & { cell?: CellInfo }) | null;
    // 421: the organisation lives in another cell (data residency); switch to it once and retry.
    if (res.status === 421 && body?.cell?.apiUrl && !retried) {
      setApiUrl(body.cell.apiUrl);
      return request<T>(path, { ...init, retried: true });
    }
    tellPage(res.status, body, token);
    throw new ApiRequestError(res.status, body?.error ?? "error", body?.message ?? res.statusText, body);
  }
  if (res.status === 204 || res.status === 202) return (await res.json().catch(() => undefined)) as T;
  return res.json() as Promise<T>;
}

/** What a refused request means for the whole page: maintenance, a session that ended, or the age question. */
function tellPage(status: number, body: ApiError | null, token: string | null | undefined) {
  // A maintenance lock (ADR 0284): every page shows the maintenance page until it ends.
  if (
    status === 503 &&
    body?.error === "maintenance" &&
    typeof window !== "undefined" &&
    !window.location.pathname.startsWith("/maintenance")
  ) {
    window.location.assign("/maintenance");
  }
  if (status === 401 && token && body?.error === "unauthenticated" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SESSION_ENDED, { detail: token }));
  }
  if (status === 403 && body?.error === "adult_confirmation_required" && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AGE_REQUIRED));
  }
}

/** Fetches an authenticated JSON download (export) as a Blob. */
export async function download(path: string, token: string, payload?: unknown): Promise<Blob> {
  const res = await fetchOnceMore(`${API_URL}${path}`, {
    method: payload === undefined ? "GET" : "POST",
    credentials: "include",
    headers: { ...sessionHeaders(token), ...(payload === undefined ? {} : { "content-type": "application/json" }) },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(res.status, body?.error ?? "error", body?.message ?? res.statusText);
  }
  return res.blob();
}

/** The file name of a course export (ADR 0159). */
export const ownedExportName = (format: string) =>
  format === "cards.tsv" ? "anki.txt" : format.replace("script.pdf", "course.pdf");

/** Saves a Blob as a file in the browser. */
/** Downloads a file the API makes and saves it under `filename`. */
export async function apiDownload(token: string, path: string, filename: string) {
  saveBlob(await download(path, token), filename);
}

/** Saves a Blob as a file named `filename` through a short-lived link. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A JSON POST of `body`. */
export const post = <T>(path: string, body: unknown, token?: string | null) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body), token });
/** A JSON PUT of `body`. */
export const put = <T>(path: string, body: unknown, token: string) =>
  request<T>(path, { method: "PUT", body: JSON.stringify(body), token });

/** Absolute URL for API-relative paths such as signed media URLs. */
export const apiUrl = (path: string) => `${API_URL}${path}`;

/** XHR rather than fetch: fetch cannot report upload progress. */
/** What a raw upload says about a file a model made (ADR 0317): the header, only where it is so. */
export const aiMade = (ai?: boolean): Record<string, string> => (ai ? { "x-ai-generated": "1" } : {});

/** How a raw upload goes: its progress callback, method (PUT unless told) and extra headers. */
export interface UploadOptions {
  onProgress?: (fraction: number) => void;
  method?: "PUT" | "POST";
  headers?: Record<string, string>;
}

/** Uploads a file as the raw request body, reporting progress; resolves with the JSON answer. */
export function uploadWithProgress<T>(
  path: string,
  token: string,
  file: Blob,
  { onProgress, method = "PUT", headers = {} }: UploadOptions = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_URL}${path}`);
    xhr.withCredentials = true;
    for (const [name, value] of Object.entries(sessionHeaders(token))) xhr.setRequestHeader(name, value);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiRequestError(xhr.status, body?.error ?? "error", body?.message ?? xhr.statusText));
    };
    xhr.onerror = () => reject(new ApiRequestError(0, "network", "upload failed: network error"));
    xhr.send(file);
  });
}

/** A query string from the set fields, or "". */
export const qs = (q: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  return s ? `?${s}` : "";
};

/** Where the topic kits' calls go (ADR 0245): an organisation's course studio. */
export const kitBase = () => "/v1/admin/kits";
