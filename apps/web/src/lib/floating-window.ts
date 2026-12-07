/**
 * A small window of its own for controls that must stay reachable while people work elsewhere:
 * Document Picture-in-Picture where the browser has it (Chromium: always on top, never part of a
 * tab recording), else an ordinary popup. Either way it is a same-origin window run by this page:
 * React renders into it with a portal, so state, recording and uploads stay in the main window.
 */

export interface FloatingHost {
  kind: "pip" | "popup";
  window: Window;
  /** Where to render (createPortal). */
  container: HTMLElement;
}

interface DocumentPictureInPicture {
  requestWindow(options: { width: number; height: number; disallowReturnToOpener?: boolean }): Promise<Window>;
}

/** Copies the app's stylesheets, so the controls look the same in the new window. */
function adopt(target: Window, title: string): HTMLElement {
  const doc = target.document;
  doc.title = title;
  for (const node of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel="stylesheet"], style',
  )) {
    const copy = node.cloneNode(true) as HTMLLinkElement | HTMLStyleElement;
    if (copy instanceof HTMLLinkElement) copy.href = (node as HTMLLinkElement).href;
    doc.head.appendChild(copy);
  }
  doc.documentElement.className = document.documentElement.className;
  doc.body.className = document.body.className;
  doc.body.style.margin = "0";
  doc.body.replaceChildren();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  return container;
}

/** Must be called from a click (both kinds of window need a user gesture). Null when neither opens. */
export async function openFloatingWindow(
  size: { width: number; height: number },
  title: string,
): Promise<FloatingHost | null> {
  const pip = (globalThis as { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture;
  if (pip) {
    try {
      const w = await pip.requestWindow({ ...size, disallowReturnToOpener: true });
      return { kind: "pip", window: w, container: adopt(w, title) };
    } catch {
      // Refused (no gesture, already open elsewhere): try a popup.
    }
  }
  const w = window.open("", "academy-recorder", `popup,width=${size.width},height=${size.height}`);
  if (!w) return null;
  return { kind: "popup", window: w, container: adopt(w, title) };
}
