"use client";

import type { LabIoTest } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input, Textarea } from "./ui";

/** The hidden input/output tests of a lab: what the program gets on standard input and must print. */
export function IoTestsEditor({ value, onChange }: { value: LabIoTest[]; onChange: (tests: LabIoTest[]) => void }) {
  const { t } = useI18n();
  const set = (i: number, patch: Partial<LabIoTest>) =>
    onChange(value.map((test, j) => (j === i ? { ...test, ...patch } : test)));
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t("author.item.ioTests")}</legend>
      <p className="text-xs text-slate-500">{t("author.item.ioTestsHint")}</p>
      {value.map((test, i) => (
        <div key={i} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label={t("author.item.ioTestName")}>
                <Input value={test.name} maxLength={200} onChange={(e) => set(i, { name: e.target.value })} />
              </Field>
            </div>
            <Button type="button" variant="secondary" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              {t("author.item.ioTestRemove")}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={t("author.item.ioTestInput")}>
              <Textarea
                rows={3}
                value={test.stdin}
                onChange={(e) => set(i, { stdin: e.target.value })}
                className="font-mono"
                spellCheck={false}
              />
            </Field>
            <Field label={t("author.item.ioTestExpected")}>
              <Textarea
                rows={3}
                value={test.expected}
                onChange={(e) => set(i, { expected: e.target.value })}
                className="font-mono"
                spellCheck={false}
              />
            </Field>
          </div>
        </div>
      ))}
      {value.length < 20 && (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onChange([
              ...value,
              { name: t("author.item.ioTestDefaultName", { n: value.length + 1 }), stdin: "", expected: "" },
            ])
          }
        >
          {t("author.item.ioTestAdd")}
        </Button>
      )}
    </fieldset>
  );
}
