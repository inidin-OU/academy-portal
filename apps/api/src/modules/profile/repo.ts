import type { PublicProfileSettings, Role, RoleHolder } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { avatarUrl } from "../../auth/session.js";
import { can } from "../../auth/plugin.js";

/** Trainers and administrators may appear on the organisation's public pages. */
export const canList = (who: RoleHolder) => can(who, "teach");

export async function publicProfileOf(tx: Tx, userId: string): Promise<PublicProfileSettings> {
  const [row] = await tx<
    {
      roles: Role[];
      avatarKey: string | null;
      avatarPublic: boolean;
      listed: boolean | null;
      headline: string | null;
      bio: string | null;
    }[]
  >`
    select u.roles, u.avatar_key, u.avatar_public, t.listed, t.headline, t.bio
    from users u left join trainer_profiles t on t.user_id = u.id
    where u.id = ${userId}
  `;
  if (!row) throw new Error(`user ${userId} not found`);
  return {
    avatarUrl: avatarUrl(row.avatarKey),
    avatarPublic: row.avatarPublic,
    canList: canList(row),
    listed: (row.listed ?? false) && canList(row),
    headline: row.headline ?? "",
    bio: row.bio ?? "",
  };
}
