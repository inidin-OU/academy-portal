"use client";

import { useRef, useState } from "react";
import { TICKET_FILE_MAX_BYTES } from "@academy/contracts";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export const megabytes = (bytes: number) => Math.max(0.1, Math.round((bytes / 1024 / 1024) * 10) / 10);

/** Picks files to attach (up to 10 MB each), shown by name with a way to drop each. */
export function FilePicker({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [tooLarge, setTooLarge] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          const big = picked.find((f) => f.size > TICKET_FILE_MAX_BYTES);
          setTooLarge(big ? t("tickets.fileTooLarge", { name: big.name }) : null);
          onChange([...files, ...picked.filter((f) => f.size <= TICKET_FILE_MAX_BYTES)].slice(0, 10));
          e.target.value = "";
        }}
      />
      <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => input.current?.click()}>
        {t("tickets.attach")}
      </Button>
      {tooLarge && <p className="text-sm text-amber-700 dark:text-amber-300">{tooLarge}</p>}
      {files.length > 0 && (
        <ul className="space-y-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2">
              <span className="min-w-0 truncate">{f.name}</span>
              <span className="text-xs text-slate-500">{t("tickets.megabytes", { value: megabytes(f.size) })}</span>
              <button
                type="button"
                className="text-xs font-semibold text-teal-600 hover:underline"
                onClick={() => onChange(files.filter((_, n) => n !== i))}
              >
                {t("tickets.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
