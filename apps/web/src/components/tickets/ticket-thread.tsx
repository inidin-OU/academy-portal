"use client";

/** The messages of one ticket in order, notes marked, each with its files to download. */
import type { TicketFile, TicketMessage, TicketPerson } from "@academy/contracts";
import { Badge, buttonClass } from "@/components/ui";
import { megabytes } from "@/components/help/ticket-file-picker";
import { useI18n } from "@/lib/i18n";
import { SIDE_STYLE, sideLabel } from "./common";

/** What the thread shows and how a file is fetched; `person` names an author the way the whole page does. */
export interface TicketThreadProps {
  messages: TicketMessage[];
  person: (p: TicketPerson | null) => string;
  download: (f: TicketFile) => void;
}

/** The thread: author, side and time of each message, internal notes framed apart, files as download buttons. */
export function TicketThread({ messages, person, download }: TicketThreadProps) {
  const { t, dateTime } = useI18n();
  return (
    <ol className="space-y-3" data-testid="ticket-thread">
      {messages.map((m) => (
        <li
          key={m.id}
          className={`space-y-2 rounded-xl border p-4 ${m.internal ? "border-dashed border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30" : SIDE_STYLE[m.side]}`}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{person(m.author)}</span>
            <span>{sideLabel(t, m.side)}</span>
            {m.internal && <Badge tone="amber">{t("tickets.internalNote")}</Badge>}
            <span className="ml-auto">{dateTime(m.createdAt)}</span>
          </div>
          <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
          {m.files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {m.files.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className={buttonClass("secondary", "px-2.5 py-1 text-xs")}
                    onClick={() => download(f)}
                  >
                    📎 {f.filename} · {t("tickets.megabytes", { value: megabytes(f.sizeBytes) })}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
