"use client";

/** The panel's title bar with the choice of conversation; the language partner's panel goes without it. */
import type { MentorConversation } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/** The title and, once there are conversations, a choice between them and a new one (empty value). */
export function ConversationHeader({
  conversations,
  conversationId,
  onChoose,
}: {
  conversations: MentorConversation[];
  conversationId: string | null;
  /** The chosen conversation's id, or "" for a new conversation. */
  onChoose: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
      <h2 className="text-sm font-semibold">{t("mentor.panelTitle")}</h2>
      <div className="flex min-w-0 items-center gap-2">
        {conversations.length > 0 && (
          <select
            aria-label={t("mentor.conversation")}
            value={conversationId ?? ""}
            onChange={(e) => onChoose(e.target.value)}
            className="min-w-0 max-w-44 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">{t("mentor.newConversation")}</option>
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
