"use client";

import { API_URL, ApiRequestError } from "./api-base";
import { sessionHeaders } from "./session-slot";

/**
 * Offline write queue (HLD §11). Progress and answers made without a
 * connection are kept in IndexedDB and replayed in order once the browser is
 * back online. Every write carries an Idempotency-Key, so a request that did
 * reach the server before the connection dropped is not applied twice.
 */

export interface QueuedWrite {
  key: string;
  method: "POST" | "PUT";
  path: string;
  body: unknown;
  /** What the learner did, for the "waiting to sync" list. */
  label: string;
  queuedAt: number;
}

const DB_NAME = "academy-offline";
const STORE = "writes";
const listeners = new Set<() => void>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const notify = () => listeners.forEach((l) => l());

export async function pendingWrites(): Promise<QueuedWrite[]> {
  const all = await withStore<QueuedWrite[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedWrite[]>);
  return all.sort((a, b) => a.queuedAt - b.queuedAt);
}

export function onQueueChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const isNetworkError = (e: unknown) =>
  e instanceof TypeError || (e instanceof ApiRequestError && e.status === 0);

async function send(token: string, w: Pick<QueuedWrite, "key" | "method" | "path" | "body">): Promise<Response> {
  return fetch(`${API_URL}${w.path}`, {
    method: w.method,
    credentials: "include",
    headers: { "content-type": "application/json", ...sessionHeaders(token), "idempotency-key": w.key },
    body: JSON.stringify(w.body),
  });
}

export type SendResult<T> = { queued: false; data: T } | { queued: true };

/** Sends a write now, or queues it when there is no connection. Server errors still throw. */
export async function sendOrQueue<T>(
  token: string,
  write: Omit<QueuedWrite, "key" | "queuedAt">,
): Promise<SendResult<T>> {
  const queued: QueuedWrite = { ...write, key: crypto.randomUUID(), queuedAt: Date.now() };
  if (typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const res = await send(token, queued);
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new ApiRequestError(res.status, body?.error ?? "error", body?.message ?? res.statusText);
      return { queued: false, data: body as T };
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  await withStore("readwrite", (s) => s.put(queued));
  notify();
  return { queued: true };
}

let flushing: Promise<number> | null = null;

/**
 * Replays queued writes in order. Stops at the first network or server error
 * (to keep order and retry later); a client error drops the write, since
 * sending it again cannot succeed. Returns how many were delivered.
 */
export function flushQueue(token: string): Promise<number> {
  flushing ??= (async () => {
    let delivered = 0;
    try {
      for (const w of await pendingWrites()) {
        let res: Response;
        try {
          res = await send(token, w);
        } catch {
          break;
        }
        if (res.status >= 500 || res.status === 401) break;
        await withStore("readwrite", (s) => s.delete(w.key));
        if (res.ok) delivered++;
        notify();
      }
    } finally {
      flushing = null;
    }
    return delivered;
  })();
  return flushing;
}

/** Forget everything stored for offline use (on sign-out: devices can be shared). */
export async function clearOfflineData(): Promise<void> {
  await withStore("readwrite", (s) => s.clear()).catch(() => {});
  notify();
  if ("caches" in window) {
    for (const name of await caches.keys()) if (name.startsWith("academy-")) await caches.delete(name);
  }
}

/**
 * Where saved courses are kept: the service worker's caches (public/sw.js, same names). The worker
 * itself stores nothing of the person's; only what is put here on their request, and it refreshes
 * and serves those copies (ADR 0292).
 */
export const OFFLINE_CACHES = { pages: "academy-pages-v2", api: "academy-api-v2" } as const;

/** Fetches `url` and keeps a good answer for offline use (one the person may not read is left out); the answer, for reading. */
async function keep(cacheName: string, url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.ok) await (await caches.open(cacheName)).put(url, response.clone());
  return response;
}

/**
 * "Save for offline": fetches the course's pages and the API data they read and keeps a copy of
 * each, at the person's request; nothing else of theirs is kept on the device.
 */
export async function saveCourseOffline(
  token: string,
  courseId: string,
  learningObjectIds: string[],
  onProgress?: (f: number) => void,
): Promise<void> {
  const api = [
    `/v1/courses/${courseId}`,
    `/v1/courses/${courseId}/progress`,
    `/v1/courses/${courseId}/path`,
    "/v1/courses",
    "/v1/me/plan",
  ];
  const pages = ["/home", `/courses/${courseId}`, ...learningObjectIds.map((lo) => `/learn/${courseId}/${lo}`)];
  const assets = new Set<string>();
  const total = api.length + pages.length;
  let done = 0;
  const tick = () => onProgress?.(++done / (total + assets.size || 1));
  for (const path of api) {
    await keep(OFFLINE_CACHES.api, `${API_URL}${path}`, { credentials: "include", headers: sessionHeaders(token) });
    tick();
  }
  for (const page of pages) {
    const html = await (await keep(OFFLINE_CACHES.pages, page, { credentials: "same-origin" })).text();
    for (const m of html.matchAll(/["'](\/_next\/static\/[^"'?#]+)/g)) assets.add(m[1]!);
    tick();
  }
  // The scripts and styles those pages load, so they also render offline (the worker keeps build assets itself).
  for (const a of assets) {
    await fetch(a).catch(() => {});
    tick();
  }
  onProgress?.(1);
}

/** Learning objects completed offline whose writes have not synced yet (shown as done meanwhile). */
export async function pendingCompletions(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const w of await pendingWrites().catch(() => [])) {
    const m = w.path.match(/^\/v1\/learning-objects\/([^/]+)\/progress$/);
    if (m && (w.body as { completed?: boolean }).completed) ids.add(m[1]!);
  }
  return ids;
}
