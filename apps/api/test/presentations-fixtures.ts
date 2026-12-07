// The presentation tests' shared fixtures: a canvas deck (a mind map), a PDF and a picture, and requests as a
// user. presentations*.test.ts are one topic in two files (each builds its own app).
import type { AuthResponse, CanvasDeck } from "@academy/contracts";
import { bearer, type TestContext } from "./helpers.js";

/** A minimal PDF file. */
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
/** A PNG file's signature and some bytes. */
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);

/** A mind map deck: a centre with branches, the base of most canvas tests. */
export const mindmap: CanvasDeck = {
  version: 1,
  background: "#ffffff",
  items: [
    {
      id: "center",
      type: "frame",
      x: 0,
      y: 0,
      w: 1600,
      h: 900,
      rotation: 0,
      title: "Erste Hilfe",
      notes: "Begrüßung und Überblick",
      fill: null,
      shape: "circle",
    },
    {
      id: "a",
      type: "frame",
      x: 2000,
      y: -600,
      w: 800,
      h: 450,
      rotation: 12,
      title: "Notruf absetzen",
      notes: "",
      fill: "#ccfbf1",
      shape: "rect",
    },
    {
      id: "t1",
      type: "text",
      x: 2050,
      y: -550,
      w: 700,
      h: 200,
      rotation: 0,
      text: "Wer, wo, was, wie viele?",
      fontSize: 48,
      color: "#0f172a",
      align: "left",
    },
  ],
  path: ["center", "a", "center"],
};

/** Requests as a user on a test file's app (JSON, or raw bytes with their type): `ctx` gives the app once made. */
export function presentationFixtures(ctx: () => TestContext) {
  const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    ctx().app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
  const raw = (u: AuthResponse, method: "PUT" | "POST", url: string, body: Buffer, type: string) =>
    ctx().app.inject({ method, url, headers: { ...bearer(u.token), "content-type": type }, payload: body });
  return { call, raw };
}
