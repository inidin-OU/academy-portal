"use client";

/**
 * The picture generators' parts of Admin → Integrations (ADR 0661): the setup guide of each generator, its model (and
 * Firefly's client id and own price) in its window, and the order the connected generators are tried in.
 */
import { useCallback, useEffect, useState } from "react";
import {
  imageGenerators,
  PICTURE_MODELS,
  pictureModel,
  type ImageGenerator,
  type IntegrationProvider,
  type IntegrationView,
  type PictureOrder,
  type PictureOrderView,
  type SaveIntegrationRequest,
} from "@academy/contracts";
import { Button, ErrorText, Field, Input, Select } from "@/components/ui";
import { Explain, Steps } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Whether a provider is one of the picture generators. */
export const isGenerator = (p: IntegrationProvider): p is ImageGenerator =>
  (imageGenerators as readonly string[]).includes(p);

const GUIDE_STEPS = ["account", "key", "region", "cost", "dpa"] as const;

/** How to set up a generator for the organisation, step by step (account, key, region, cost, contract). */
export function GeneratorGuide({ provider, name, open }: { provider: ImageGenerator; name: string; open: boolean }) {
  const { t } = useI18n();
  return (
    <details
      open={open}
      className="rounded-xl border border-slate-200 px-4 py-3 text-sm dark:border-slate-800"
      data-testid="picture-generator-guide"
    >
      <summary className="cursor-pointer font-medium">{t("admin.integrations.pictures.guideTitle", { name })}</summary>
      <p className="mt-2 text-slate-500">{t("admin.integrations.pictures.guideIntro")}</p>
      <Steps
        className="mt-3"
        steps={GUIDE_STEPS.map((step) => ({
          label: t(`admin.integrations.pictures.steps.${step}`),
          text: t(`admin.integrations.pictures.${provider}.${step}`),
        }))}
      />
    </details>
  );
}

/** What a generator's window asks besides the key: the model, and for Firefly its client id and own price. */
export interface GeneratorInput {
  model: string;
  clientId: string;
  price: string;
}

/**
 * The state of a service's window for a picture generator: its fields, whether the window may be saved (a key, or a
 * connected generator's new model or price without one, ADR 0661) and the body to save. Other services: the key alone.
 */
export function useGeneratorInput(view: IntegrationView, apiKey: string) {
  const generator = isGenerator(view.provider) ? view.provider : null;
  const start: GeneratorInput = {
    model: generator ? pictureModel(generator, view.model).id : "",
    clientId: "",
    price: view.pictureEur === null ? "" : String(view.pictureEur),
  };
  const [input, setInput] = useState<GeneratorInput>(start);
  const key = apiKey.trim();
  const firefly = generator === "firefly";
  const keyOk = key.length >= 8 && (!firefly || input.clientId.trim().length >= 8);
  const changed = !!generator && view.connected && (input.model !== start.model || input.price !== start.price);
  const priced = !firefly || (input.price !== "" && Number(input.price) >= 0);
  const body = (): string | SaveIntegrationRequest => {
    if (!generator) return key;
    const out: SaveIntegrationRequest = { model: input.model };
    if (key) out.apiKey = key;
    if (firefly && input.clientId.trim()) out.clientId = input.clientId.trim();
    if (firefly && input.price !== "") out.pictureEur = Number(input.price);
    return out;
  };
  return { generator, input, setInput, keyOk, changed, ready: (keyOk || changed) && priced, body };
}

/** The generator's own fields in its window. */
export function GeneratorFields({
  provider,
  value,
  onChange,
}: {
  provider: ImageGenerator;
  value: GeneratorInput;
  onChange: (v: GeneratorInput) => void;
}) {
  const { t } = useI18n();
  const models = PICTURE_MODELS[provider];
  return (
    <>
      {models.length > 1 && (
        <Field label={t("admin.integrations.pictures.model")} hint={t("admin.integrations.pictures.modelHint")}>
          <Select value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {provider === "firefly" && (
        <>
          <Field label={t("admin.integrations.pictures.clientId")}>
            <Input
              autoComplete="off"
              spellCheck={false}
              value={value.clientId}
              onChange={(e) => onChange({ ...value, clientId: e.target.value })}
            />
          </Field>
          <Field label={t("admin.integrations.pictures.price")} hint={t("admin.integrations.pictures.priceHint")}>
            <Input
              type="number"
              min={0}
              max={10}
              step="0.01"
              value={value.price}
              onChange={(e) => onChange({ ...value, price: e.target.value })}
            />
          </Field>
        </>
      )}
    </>
  );
}

/** One kind's list: the generators in order, each movable and removable, and the connected ones to add. */
function OrderList({
  label,
  list,
  names,
  connected,
  onChange,
}: {
  label: string;
  list: ImageGenerator[];
  names: Record<ImageGenerator, string>;
  connected: ImageGenerator[];
  onChange: (l: ImageGenerator[]) => void;
}) {
  const { t } = useI18n();
  const move = (i: number, by: number) => {
    const next = [...list];
    const [g] = next.splice(i, 1);
    if (g) next.splice(i + by, 0, g);
    onChange(next);
  };
  return (
    <div>
      <p className="text-sm font-medium">{label}</p>
      <ol className="mt-1 space-y-1">
        {list.map((g, i) => (
          <li key={g} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-5 text-slate-500">{i + 1}.</span>
            <span className={connected.includes(g) ? "" : "text-slate-400"}>
              {names[g]}
              {!connected.includes(g) && ` (${t("admin.integrations.pictures.order.notConnected")})`}
            </span>
            <Button type="button" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>
              {t("admin.integrations.pictures.order.up")}
            </Button>
            <Button type="button" variant="ghost" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
              {t("admin.integrations.pictures.order.down")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={list.length < 2}
              onClick={() => onChange(list.filter((x) => x !== g))}
            >
              {t("admin.integrations.pictures.order.remove")}
            </Button>
          </li>
        ))}
      </ol>
      {imageGenerators
        .filter((g) => !list.includes(g))
        .map((g) => (
          <Button key={g} type="button" variant="ghost" onClick={() => onChange([...list, g])}>
            {t("admin.integrations.pictures.order.add", { provider: names[g] })}
          </Button>
        ))}
    </div>
  );
}

/** The order the connected generators are tried in: the organisation's own, or the platform's. */
export function PictureOrderSettings({
  token,
  names,
  connected,
}: {
  token: string;
  names: Record<ImageGenerator, string>;
  connected: ImageGenerator[];
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<PictureOrderView | null>(null);
  const [draft, setDraft] = useState<PictureOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api.pictureOrder(token).then(
      (v) => (setView(v), setDraft(v.effective)),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);

  async function save(order: PictureOrder | null) {
    setError(null);
    setNotice(null);
    try {
      const v = await api.setPictureOrder(token, order);
      setView(v);
      setDraft(v.effective);
      setNotice(t("admin.integrations.pictures.order.saved"));
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!view || !draft) return <ErrorText error={error} />;
  return (
    <section className="space-y-3" data-testid="picture-order">
      <div>
        <h3 className="font-semibold">{t("admin.integrations.pictures.order.title")}</h3>
        <Explain text={t("admin.integrations.pictures.order.intro")} className="mt-0.5 max-w-3xl" />
        <p className="mt-1 text-xs text-slate-500">
          {view.own ? t("admin.integrations.pictures.order.own") : t("admin.integrations.pictures.order.platform")}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["photo", "drawing"] as const).map((kind) => (
          <OrderList
            key={kind}
            label={t(`admin.integrations.pictures.order.${kind}`)}
            list={draft[kind]}
            names={names}
            connected={connected}
            onChange={(l) => setDraft({ ...draft, [kind]: l })}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void save(draft)}>
          {t("admin.integrations.pictures.order.save")}
        </Button>
        {view.own && (
          <Button type="button" variant="ghost" onClick={() => void save(null)}>
            {t("admin.integrations.pictures.order.follow")}
          </Button>
        )}
      </div>
      {notice && (
        <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </section>
  );
}
