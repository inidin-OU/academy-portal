// The files shared in a live session, each with a download link signed with the media key.
import type { LiveFile } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import type { Config } from "../../config.js";
import { signMediaToken } from "../../media/tokens.js";

/** How long a file's download link works (people reload the session to get fresh ones). */
const FILE_LINK_SECONDS = 12 * 3600;

/** The session's files, each with a download link that works for a while. */
export async function sessionFiles(tx: Tx, config: Config, sessionId: string, tenantId: string): Promise<LiveFile[]> {
  const rows = await tx<
    {
      id: string;
      name: string;
      sizeBytes: string;
      userId: string | null;
      userName: string | null;
      createdAt: Date;
      aiGenerated: boolean;
    }[]
  >`
    select f.id, f.name, f.size_bytes, u.id as user_id, u.name as user_name, f.created_at, f.ai_generated
    from live_session_files f left join users u on u.id = f.uploaded_by
    where f.session_id = ${sessionId}
    order by f.created_at
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    sizeBytes: Number(r.sizeBytes),
    uploadedBy: r.userId ? { userId: r.userId, name: r.userName! } : null,
    createdAt: r.createdAt.toISOString(),
    url: `/v1/live-files/${signMediaToken(config.keys.media, r.id, tenantId, FILE_LINK_SECONDS, "live_file")}`,
    ...(r.aiGenerated ? { aiGenerated: true } : {}),
  }));
}
