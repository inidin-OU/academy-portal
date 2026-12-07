/**
 * Renders Mermaid diagrams in /mermaid/render.html, an iframe sandboxed without allow-same-origin:
 * the diagram source never runs next to the portal's session. Renders are queued one at a time; one
 * that takes too long is cut off by removing the frame, and the next render opens a fresh one.
 */
export type MermaidResult =
  { svg: string } | { error: "syntax"; message: string } | { error: "timeout" | "unavailable" | "too_large" };
/** The drawn diagram measured in the frame (ADR 0112); untrusted until checked by the caller. */
export type MermaidShapes = { items: unknown[] } | Exclude<MermaidResult, { svg: string }>;

const MAX_SVG = 5 * 1024 * 1024;
let frame: HTMLIFrameElement | null = null;
let ready: Promise<HTMLIFrameElement> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

function close() {
  frame?.remove();
  frame = null;
  ready = null;
}

function open(): Promise<HTMLIFrameElement> {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    f.sandbox.add("allow-scripts");
    f.src = "/mermaid/render.html";
    f.title = "diagram renderer";
    f.tabIndex = -1;
    f.setAttribute("aria-hidden", "true");
    // Laid out but out of sight: Mermaid measures text, which a display:none frame cannot.
    f.style.cssText = "position:fixed;left:-10000px;top:0;width:1200px;height:900px;border:0;visibility:hidden";
    const timer = setTimeout(() => {
      removeEventListener("message", onMessage);
      reject(new Error("timeout"));
    }, 20_000);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || !(e.data && e.data.ready === true)) return;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      resolve(f);
    };
    addEventListener("message", onMessage);
    document.body.appendChild(f);
    frame = f;
  });
  return ready;
}

async function render(source: string, timeoutMs: number, shapes = false): Promise<MermaidResult | MermaidShapes> {
  let f: HTMLIFrameElement;
  try {
    f = await open();
  } catch {
    close();
    return { error: "unavailable" };
  }
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      removeEventListener("message", onMessage);
      close();
      resolve({ error: "timeout" });
    }, timeoutMs);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || !e.data || e.data.id !== id) return;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      const { svg, items, error } = e.data as { svg?: unknown; items?: unknown; error?: unknown };
      if (shapes && Array.isArray(items)) resolve(items.length > 4000 ? { error: "too_large" } : { items });
      else if (typeof svg === "string") resolve(svg.length > MAX_SVG ? { error: "too_large" } : { svg });
      else resolve({ error: "syntax", message: String(error ?? "").slice(0, 600) });
    };
    addEventListener("message", onMessage);
    f.contentWindow?.postMessage(shapes ? { id, source, shapes: true } : { id, source }, "*");
  });
}

export function renderMermaid(source: string, timeoutMs = 8000): Promise<MermaidResult> {
  return queued(() => render(source, timeoutMs) as Promise<MermaidResult>);
}
/** The diagram as plain geometry, to rebuild it as canvas shapes (ADR 0112). */
export function measureMermaid(source: string, timeoutMs = 15000): Promise<MermaidShapes> {
  return queued(() => render(source, timeoutMs, true) as Promise<MermaidShapes>);
}
function queued<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
