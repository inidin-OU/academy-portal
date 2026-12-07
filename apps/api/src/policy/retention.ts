import type { Sql } from "../db/client.js";
import { MINOR_CHAT_DAYS } from "./learner.js";

/**
 * The hourly sweep (ADR 0217): minors' private conversations with the companion go once nothing was
 * said in them for 90 days; their messages, notes and bot links go with them.
 */
export async function purgeMinorConversations(sql: Sql): Promise<number> {
  const gone = await sql`
    delete from mentor_conversations c
    using user_age_groups g
    where g.user_id = c.user_id and g.minor
      and c.created_at < now() - make_interval(days => ${MINOR_CHAT_DAYS})
      and not exists (
        select 1 from mentor_messages m where m.conversation_id = c.id and m.created_at > now() - make_interval(days => ${MINOR_CHAT_DAYS})
      )
  `;
  return gone.count;
}
