"use client";

/** Writing: drafts kept on the device, a new topic, and the composer for a reply. */
import { EMPTY_DOC, RichEditor, type RichValue } from "@/components/community-rich";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CommunityArea, CommunityPost, CommunityTopic } from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { KINDS, useRun } from "./common";

function useDraft(key: string): [RichValue, (v: RichValue) => void, () => void, boolean] {
  const [value, setValue] = useState<RichValue>({ doc: EMPTY_DOC, files: [] });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setValue(JSON.parse(raw) as RichValue);
    } catch {
      /* private mode or an old draft */
    }
    setReady(true);
  }, [key]);
  const set = useCallback(
    (v: RichValue) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* private mode */
      }
    },
    [key],
  );
  const clear = useCallback(() => {
    setValue({ doc: EMPTY_DOC, files: [] });
    try {
      localStorage.removeItem(key);
    } catch {
      /* private mode */
    }
  }, [key]);
  return [ready ? value : { doc: EMPTY_DOC, files: [] }, set, clear, ready];
}
export const hasText = (v: RichValue) =>
  JSON.stringify(v.doc).includes('"text":"') || JSON.stringify(v.doc).includes("communityImage");
export const textOf = (v: RichValue) => ({ doc: v.doc, files: v.files.map((f) => f.id) });

/** A new topic, in the area open or (from the overview) in one picked here. */
export function NewTopic({
  token,
  areas,
  initial,
  onCancel,
  onCreated,
}: {
  token: string;
  areas: CommunityArea[];
  initial: string;
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [areaId, setAreaId] = useState(initial);
  const picked = areas.find((a) => a.id === areaId);
  const [title, setTitle] = useState(""),
    [value, setValue, clear, ready] = useDraft(`academy.community.draft.area.${areaId}`),
    [epoch, setEpoch] = useState(0);
  return (
    <div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const r = await api.community.createTopic(token, { areaId, title, ...textOf(value) });
            clear();
            setEpoch((n) => n + 1);
            onCreated(r.topic.id);
          });
        }}
      >
        <ErrorText error={error} />
        {areas.length > 1 && (
          <Field label={t("community.pickArea")}>
            <Select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              {KINDS.map((kind) => {
                const of = areas.filter((a) => a.kind === kind);
                return (
                  of.length > 0 && (
                    <optgroup key={kind} label={t(`community.groups.${kind}`)}>
                      {of.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </Select>
          </Field>
        )}
        {/* Who will read it: each area is closed to its own audience. */}
        {picked && <p className="text-xs text-slate-500">{t(`community.audience.${picked.kind}`)}</p>}
        <Field label={t("community.topicTitle")}>
          <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {ready && (
          <RichEditor
            key={`${areaId}:${epoch}`}
            token={token}
            areaId={areaId}
            value={value}
            onChange={setValue}
            placeholder={t("community.body")}
            busy={busy}
          />
        )}
        <div className="flex gap-2">
          <Button disabled={busy || !title.trim() || !hasText(value)}>{t("community.create")}</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("community.cancel")}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** The answer box: under the post it answers, or at the end for an answer to the topic. */
export function Composer({
  token,
  area,
  topicId,
  replyTo,
  onSent,
  onCancel,
}: {
  token: string;
  area: CommunityArea;
  topicId: string;
  replyTo: CommunityPost | null;
  onSent: (t: CommunityTopic) => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const { run, busy, error } = useRun();
  const [value, setValue, clear, ready] = useDraft(`academy.community.draft.topic.${topicId}.${replyTo?.id ?? "root"}`),
    [epoch, setEpoch] = useState(0);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          onSent(await api.community.reply(token, topicId, { replyTo: replyTo?.id ?? null, ...textOf(value) }));
          clear();
          setEpoch((n) => n + 1);
        });
      }}
    >
      {replyTo && <p className="text-sm text-slate-500">{t("community.replyTo", { name: replyTo.author.name })}</p>}
      <ErrorText error={error} />
      {ready && (
        <RichEditor
          key={epoch}
          token={token}
          areaId={area.id}
          value={value}
          onChange={setValue}
          placeholder={t("community.reply")}
          busy={busy}
        />
      )}
      <div className="flex gap-2">
        <Button disabled={busy || !hasText(value)}>{t("community.send")}</Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("community.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
