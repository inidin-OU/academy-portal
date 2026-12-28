// Pictures inside a whiteboard's scene (ADR 0320): those made by a model keep the mark `ai: true`.
import type { WhiteboardScene } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { inspectCredentials, mediaType, type ContentCredentialsConfig } from "./provenance.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Pictures inside a whiteboard's scene (ADR 0320). They travel as data URLs in the scene's `files`,
 * not as files of their own, so nothing is signed here: a picture a model made gets `ai: true` on
 * its entry, and the board shows it. A picture counts as AI-made when whoever saves the scene says
 * so of the pictures new in it, or when its own Content Credentials do. The mark stays with the
 * picture's id for good: the editor sends the scene whole at every save and knows nothing of it.
 */

/** Pictures are read up to this size; a scene holds 25 MB at most anyway. */
const MAX_PICTURE_BYTES = 12 * 1024 * 1024;

function bytesOf(file: Record<string, unknown>): Buffer | null {
  const url = file.dataURL;
  if (typeof url !== "string" || !url.startsWith("data:")) return null;
  const comma = url.indexOf(",");
  if (comma < 0 || !url.slice(0, comma).endsWith(";base64")) return null;
  // Four characters hold three bytes: too long is told before anything is decoded.
  if ((url.length - comma) * 0.75 > MAX_PICTURE_BYTES) return null;
  try {
    return Buffer.from(url.slice(comma + 1), "base64");
  } catch {
    return null;
  }
}

/**
 * The scene as it is to be stored: marks of pictures already known are kept, pictures new to the
 * board are read. `declared`: whoever saves says the new pictures were made with AI.
 */
export async function sceneWithAiMarks(
  tx: Tx,
  config: ContentCredentialsConfig,
  whiteboardId: string,
  scene: WhiteboardScene,
  declared: boolean,
): Promise<WhiteboardScene> {
  const ids = Object.keys(scene.files);
  if (!ids.length) return scene;
  const [before] = await tx<{ known: string[]; ai: string[] }[]>`
    select array(select jsonb_object_keys(coalesce(scene -> 'files', '{}'::jsonb))) as known,
           array(select key from jsonb_each(coalesce(scene -> 'files', '{}'::jsonb)) where value ->> 'ai' = 'true') as ai
    from whiteboards where id = ${whiteboardId}
  `;
  const known = new Set(before?.known ?? []);
  const marked = new Set(before?.ai ?? []);
  const files: WhiteboardScene["files"] = {};
  for (const id of ids) {
    const file = scene.files[id]!;
    let ai = marked.has(id);
    if (!ai && !known.has(id)) {
      const bytes = declared ? null : bytesOf(file);
      const type = bytes ? mediaType(bytes) : null;
      ai =
        declared ||
        (!!bytes &&
          (type === "image/png" || type === "image/jpeg") &&
          !!(
            await inspectCredentials(config, bytes).catch(
              warnIgnored(
                "media.c2pa-inspect",
                "a file's content credentials couldn't be read: it counts as having none",
                null,
              ),
            )
          )?.ai);
    }
    // Nobody but this function sets the mark: one sent in is dropped unless the board had it.
    const { ai: _sent, ...rest } = file;
    files[id] = ai ? { ...rest, ai: true } : rest;
  }
  return { ...scene, files };
}
