import { setTimeout as sleep } from "node:timers/promises";

/** File types Docling reads (by extension). */
export const DOCLING_TYPES = [
  "pdf",
  "docx",
  "pptx",
  "xlsx",
  "html",
  "htm",
  "csv",
  "adoc",
  "asciidoc",
  "png",
  "jpg",
  "jpeg",
  "tif",
  "tiff",
  "bmp",
  "webp",
];
/** Text taken as it is. */
export const TEXT_TYPES = ["md", "markdown", "txt"];

export const extensionOf = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/**
 * A docling-serve next to the connector: with it, files are read where they are and only their
 * text reaches the portal (content policy `markdown_only`).
 */
export class LocalDocling {
  constructor(private readonly opts: { url: string; apiKey?: string | null; pollMs?: number }) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.opts.url.replace(/\/$/, "")}${path}`, {
      ...init,
      headers: { accept: "application/json", ...(this.opts.apiKey ? { "x-api-key": this.opts.apiKey } : {}) },
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`Docling answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  }

  async toMarkdown(file: Buffer, name: string): Promise<string> {
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(file)]), name);
    form.append("to_formats", "md");
    form.append("image_export_mode", "placeholder");
    form.append("do_ocr", "true");
    const task = await this.call<{ task_id: string; task_status: string }>("/v1/convert/file/async", {
      method: "POST",
      body: form,
    });
    let status = task.task_status;
    const deadline = Date.now() + 15 * 60_000;
    while (status === "pending" || status === "started") {
      if (Date.now() > deadline) throw new Error(`reading ${name} took too long`);
      await sleep(this.opts.pollMs ?? 1500);
      status = (await this.call<{ task_status: string }>(`/v1/status/poll/${task.task_id}`)).task_status;
    }
    if (status !== "success") throw new Error(`Docling could not read ${name}`);
    const result = await this.call<{ document?: { md_content?: string | null } }>(`/v1/result/${task.task_id}`);
    if (typeof result.document?.md_content !== "string") throw new Error(`Docling could not read ${name}`);
    return result.document.md_content;
  }
}
