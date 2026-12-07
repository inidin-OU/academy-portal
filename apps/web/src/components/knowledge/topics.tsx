"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { KnowledgeMap, KnowledgeTopicList, KnowledgeTopicView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";

function TopicRow({
  token,
  topic,
  all,
  onTopics,
  onError,
}: {
  token: string;
  topic: KnowledgeTopicView;
  all: KnowledgeTopicView[];
  onTopics: (topics: KnowledgeTopicView[]) => void;
  onError: (err: unknown) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(topic.name);
  const [parentId, setParentId] = useState(topic.parentId ?? "");
  const [mergeInto, setMergeInto] = useState("");
  const others = all.filter((x) => x.id !== topic.id);
  const update = (body: Parameters<typeof api.knowledge.updateTopic>[2]) =>
    api.knowledge.updateTopic(token, topic.id, body).then((r) => onTopics(r.topics), onError);

  if (!editing) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="min-w-0">
          <span className={topic.parentId ? "pl-4 text-sm" : "text-sm font-medium"}>{topic.name}</span>
          {topic.description && <span className="block pl-4 text-xs text-slate-500">{topic.description}</span>}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-xs text-slate-500">{t("knowledge.topics.documents", { count: topic.documents })}</span>
          <Button type="button" variant="ghost" onClick={() => setEditing(true)}>
            {t("knowledge.common.edit")}
          </Button>
        </span>
      </li>
    );
  }
  return (
    <li className="space-y-2 py-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label={t("knowledge.topics.name")}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("knowledge.topics.parent")}>
          <Select value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">{t("knowledge.topics.noParent")}</option>
            {others
              .filter((x) => !x.parentId)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t("knowledge.topics.mergeInto")}>
          <Select value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
            <option value="">—</option>
            {others.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() =>
            void update(mergeInto ? { mergeInto } : { name: name.trim(), parentId: parentId || null }).then(() =>
              setEditing(false),
            )
          }
        >
          {mergeInto ? t("knowledge.topics.merge") : t("knowledge.common.save")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={async () => {
            if (!(await askConfirm(t("knowledge.topics.deleteConfirm", { name: topic.name })))) return;
            void api.knowledge.deleteTopic(token, topic.id).then((r) => onTopics(r.topics), onError);
          }}
        >
          {t("knowledge.common.delete")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          {t("knowledge.common.cancel")}
        </Button>
      </div>
    </li>
  );
}

/** Topics in their structure: parents first, children under them. */
function ordered(topics: KnowledgeTopicView[]): KnowledgeTopicView[] {
  const top = topics.filter((x) => !x.parentId || !topics.some((p) => p.id === x.parentId));
  return top.flatMap((p) => [p, ...topics.filter((c) => c.parentId === p.id)]);
}

function MapView({ map }: { map: KnowledgeMap }) {
  const { t, number } = useI18n();
  return (
    <div className="space-y-3" data-testid="knowledge-map">
      <h2 className="text-lg font-semibold">{t("knowledge.map.title")}</h2>
      <p className="text-sm text-slate-500">
        {t("knowledge.map.totals", {
          documents: map.totals.documents,
          ready: map.totals.ready ?? 0,
          review: map.totals.review ?? 0,
          excluded: map.totals.excluded ?? 0,
        })}
        {" · "}
        {t("knowledge.map.usage", { tokens: number(Math.round(map.usage.tokens)), calls: map.usage.calls })}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {map.topics
          .filter((x) => x.documents > 0 || x.status === "confirmed")
          .map((x) => {
            const fresh = x.documents ? 1 - x.stale / x.documents : 1;
            return (
              <Card key={x.id} className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{x.name}</h3>
                  <Badge tone={fresh >= 0.8 ? "green" : fresh >= 0.5 ? "slate" : "amber"}>
                    {t("knowledge.map.fresh", { percent: Math.round(fresh * 100) })}
                  </Badge>
                </div>
                <p className="text-sm">{t("knowledge.map.documents", { count: x.documents })}</p>
                <p className="text-xs text-slate-500">
                  {t("knowledge.map.highValue", { count: x.highValue })}
                  {x.review > 0 && ` · ${t("knowledge.map.review", { count: x.review })}`}
                </p>
                {x.conflicts > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {t("knowledge.map.conflicts", { count: x.conflicts })}
                  </p>
                )}
                {Object.keys(x.types).length > 0 && (
                  <p className="text-xs text-slate-500">
                    {Object.entries(x.types)
                      .map(([type, n]) => `${t(`knowledge.documents.types.${type as "policy"}`)} ${n}`)
                      .join(" · ")}
                  </p>
                )}
                {x.sources.length > 0 && <p className="text-xs text-slate-400">{x.sources.join(", ")}</p>}
              </Card>
            );
          })}
      </div>
      {map.unfiled > 0 && (
        <p className="text-sm text-slate-500">{t("knowledge.map.unfiled", { count: map.unfiled })}</p>
      )}
    </div>
  );
}

export function TopicsPanel({ token, onTopics }: { token: string; onTopics?: (topics: KnowledgeTopicView[]) => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [list, setList] = useState<KnowledgeTopicList | null>(null);
  const [map, setMap] = useState<KnowledgeMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const onError = (err: unknown) => setError(errorText(err));

  const load = useCallback(() => {
    Promise.all([api.knowledge.topics(token), api.knowledge.map(token)]).then(
      ([l, m]) => {
        setList(l);
        setMap(m);
        onTopics?.(l.topics);
      },
      (err) => setError(errorText(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onTopics` is only told what was loaded; a new callback from the parent must not reload, as an inline one would loop.
  }, [token, errorText]);
  useEffect(load, [load]);

  const setTopics = (topics: KnowledgeTopicView[]) => {
    setList((l) => (l ? { ...l, topics } : l));
    onTopics?.(topics);
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.knowledge.createTopic(token, { name: name.trim() });
      setName("");
      load();
    } catch (err) {
      onError(err);
    }
  }

  if (!list)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>
    );
  const proposed = ordered(list.topics.filter((x) => x.status === "proposed"));
  const confirmed = ordered(list.topics.filter((x) => x.status === "confirmed"));
  const proposing = list.jobs.some((j) => j.kind === "taxonomy" && (j.status === "queued" || j.status === "running"));
  const filing = list.jobs.some((j) => j.kind === "classify" && (j.status === "queued" || j.status === "running"));

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-slate-500">{t("knowledge.topics.intro")}</p>
      {(proposing || filing) && (
        <p className="text-sm text-slate-600 dark:text-slate-400" role="status">
          {proposing ? t("knowledge.topics.proposing") : t("knowledge.topics.filing")}
        </p>
      )}
      <Fold
        title={t("knowledge.topics.proposedTitle")}
        count={proposed.length}
        meta={t("knowledge.topics.proposedIntro")}
        id="proposed"
        testId="knowledge-topics-proposed"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={proposing}
              onClick={() =>
                void api.knowledge
                  .proposeTopics(token)
                  .then(() => (setNotice(t("knowledge.topics.proposalAsked")), load()), onError)
              }
            >
              {t("knowledge.topics.propose")}
            </Button>
            {proposed.length > 0 && (
              <Button
                type="button"
                onClick={() =>
                  void api.knowledge.confirmTopics(token).then((r) => {
                    setTopics(r.topics);
                    setNotice(t("knowledge.topics.confirmed", { count: r.confirmed }));
                    load();
                  }, onError)
                }
              >
                {t("knowledge.topics.confirm")}
              </Button>
            )}
          </div>
        </div>
        {proposed.length === 0 ? (
          <p className="text-sm text-slate-500">{t("knowledge.topics.noProposals")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {proposed.map((x) => (
              <TopicRow key={x.id} token={token} topic={x} all={list.topics} onTopics={setTopics} onError={onError} />
            ))}
          </ul>
        )}
      </Fold>
      <Card className="space-y-3">
        <h2 className="font-semibold">{t("knowledge.topics.confirmedTitle")}</h2>
        {confirmed.length === 0 ? (
          <p className="text-sm text-slate-500">{t("knowledge.topics.noConfirmed")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {confirmed.map((x) => (
              <TopicRow key={x.id} token={token} topic={x} all={list.topics} onTopics={setTopics} onError={onError} />
            ))}
          </ul>
        )}
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <Field label={t("knowledge.topics.add")}>
            <Input value={name} minLength={2} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary" disabled={name.trim().length < 2}>
            {t("knowledge.topics.addButton")}
          </Button>
        </form>
      </Card>
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
      {map && <MapView map={map} />}
    </div>
  );
}
