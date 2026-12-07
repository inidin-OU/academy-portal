"use client";
import { useEffect, useState } from "react";
import type { CreativeSpace } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
type Source = Awaited<ReturnType<ReturnType<typeof api.creative>["classSource"]>>;
export function CreativeClassSource({
  token,
  space,
  onSynced,
}: {
  token: string;
  space: CreativeSpace;
  onSynced: () => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText();
  const [data, setData] = useState<Source | null>(null),
    [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [result, setResult] = useState<number | null>(null),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .classSource(space.id)
      .then(
        (r) => {
          if (active) {
            setData(r);
            setSelected(r.source?.classId ?? r.classes[0]?.id ?? "");
          }
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, refresh, errorText]);
  const sync = async (classId: string | null) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.creative(token).syncClass(space.id, classId);
      setResult(r.invited);
      setRefresh((n) => n + 1);
      onSynced();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("creative.classes.title")}</h2>
      <p className="text-sm text-slate-500">{t("creative.classes.hint")}</p>
      <ErrorText error={error} />
      {data?.source ? (
        <p className="text-sm font-medium">{data.source.name}</p>
      ) : (
        <Field label={t("creative.classes.source")}>
          <Select
            value={selected}
            disabled={busy || !data?.classes.length}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">{t("creative.classes.choose")}</option>
            {data?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!data?.classes.length && !data?.source && (
        <p className="text-sm text-slate-500">{t("creative.classes.empty")}</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          disabled={busy || !selected || space.status !== "active" || !data?.classes.some((c) => c.id === selected)}
          onClick={() => void sync(selected)}
        >
          {t("creative.classes.sync")}
        </Button>
        {data?.source && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (await askConfirm(t("creative.classes.unlinkConfirm"))) void sync(null);
            }}
          >
            {t("creative.classes.unlink")}
          </Button>
        )}
      </div>
      {result !== null && (
        <p role="status" className="text-sm">
          {result} · {t("creative.classes.invited")}
        </p>
      )}
    </Card>
  );
}
