import type { CreativeArtifact, CreativeAsset } from "@academy/contracts";
import type { api } from "@/lib/api";

type Client = ReturnType<typeof api.creative>;
const MAX_BYTES = 2 * 1024 * 1024;
const id = () => crypto.randomUUID().replace(/-/g, "");
const nonce = () => Math.floor(Math.random() * 2_147_483_647);

/**
 * Puts a picture of a draft on a new board of the same project, so several people can sketch and
 * write over it together. Returns the new board's id. The original picture stays where it was.
 */
export async function imageToBoard(
  client: Client,
  spaceId: string,
  source: CreativeArtifact,
  asset: CreativeAsset,
  title: string,
): Promise<string> {
  const blob = await client.downloadAsset(spaceId, source.id, asset.id);
  if (blob.size > MAX_BYTES) throw new Error("2 MiB");
  const dataURL = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([blob], { type: asset.mime }));
  });
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale),
    height = Math.round(bitmap.height * scale);
  bitmap.close();
  const board = await client.createArtifact(spaceId, {
    title: title.slice(0, 200),
    kind: "whiteboard",
    projectId: source.projectId,
  });
  const fileId = id(),
    now = Date.now();
  await client.updateBoard(spaceId, board.artifact.id, {
    elements: [
      {
        id: id(),
        type: "image",
        x: 0,
        y: 0,
        width,
        height,
        angle: 0,
        strokeColor: "transparent",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        strokeStyle: "solid",
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        index: "a0",
        roundness: null,
        seed: nonce(),
        version: 1,
        versionNonce: nonce(),
        isDeleted: false,
        boundElements: null,
        updated: now,
        link: null,
        locked: false,
        status: "saved",
        fileId,
        scale: [1, 1],
        crop: null,
      },
    ],
    files: {
      [fileId]: {
        id: fileId,
        mimeType: asset.mime as "image/png" | "image/jpeg" | "image/webp",
        dataURL,
        created: now,
      },
    },
  });
  return board.artifact.id;
}
