// pdf.js ships its worker without types; it is only handed back to pdf.js (see lib/pdf.ts).
declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
  export const WorkerMessageHandler: unknown;
}
