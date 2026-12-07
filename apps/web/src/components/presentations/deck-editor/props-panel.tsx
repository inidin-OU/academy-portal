// The properties card of the side panel: a slide's fields (title, colour, notes, script, its clicks and
// connections), the selected item's fields, when it appears and disappears, its link and its turn.
import { useMemo } from "react";
import {
  deckEffects,
  featuresOfSlide,
  isNarration,
  richText,
  type CanvasDeck,
  type DeckEffect,
  type DeckItem,
} from "@academy/contracts";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { clicksOf, connector, framesOf, linesOf } from "@/lib/deck";
import { useI18n, type I18n } from "@/lib/i18n";
import { SlideFeatureChips } from "../presentation-features";
import { docFromPlain } from "../rich-editor";
import type { DeckActions } from "./deck-actions";
import { clickSteps } from "./deck-ops";
import { ItemProps, type ItemPropsProps } from "./item-props";
import { ColourField, SMALL, Swatches } from "./toolbar-parts";
import type { DeckDocument } from "./use-deck-document";

type Frame = Extract<DeckItem, { type: "frame" }>;
type Update = (id: string, patch: Partial<DeckItem>) => void;
type Change = DeckDocument["change"];

// ── Clicks on a slide ──
const labelOf = (t: I18n["t"], i: DeckItem) => {
  if (i.type === "text")
    return (
      richText(i.doc ?? docFromPlain(i.text))
        .trim()
        .slice(0, 40) || t("studio.presentations.items.text")
    );
  if (i.type === "media") return t(`studio.presentations.items.${i.kind}`);
  if (i.type === "board") return i.title || t(`studio.presentations.items.${i.source}`);
  if (i.type === "shape") return t(`studio.presentations.editor.${i.shape}`);
  return t(`studio.presentations.items.${i.type}`);
};

/** The slide's clicks, in order: what appears and disappears at each; a click selects that item. */
function SlideClicks({
  deck,
  target,
  setSelected,
}: {
  deck: CanvasDeck;
  target: Frame;
  setSelected: (id: string) => void;
}) {
  const { t } = useI18n();
  const steps = useMemo(() => clickSteps(deck.items, target), [deck.items, target]);
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium">{t("studio.presentations.props.slideClicks")}</span>
      {steps.length === 0 ? (
        <p className="text-xs text-slate-500">{t("studio.presentations.props.noClicks")}</p>
      ) : (
        <ol className="space-y-1">
          {steps.map((s) => (
            <li key={`${s.item.id}-${s.appears}`}>
              <button
                type="button"
                onClick={() => setSelected(s.item.id)}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-violet-50 dark:hover:bg-slate-800"
              >
                <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-violet-500 px-1 text-[10px] font-semibold text-white">
                  {s.last > s.click ? `${s.click}–${s.last}` : s.click}
                </span>
                <span className="min-w-0 flex-1 truncate">{labelOf(t, s.item)}</span>
                <span className="shrink-0 text-slate-500">
                  {t(
                    !s.appears
                      ? "studio.presentations.props.disappears"
                      : s.last > s.click
                        ? "studio.presentations.props.byLines"
                        : "studio.presentations.props.appears",
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** A slide's own fields. */
function FrameProps({
  deck,
  target,
  update,
  change,
  removeNarration,
  setSelected,
}: {
  deck: CanvasDeck;
  target: Frame;
  update: Update;
  change: Change;
  removeNarration: DeckActions["removeNarration"];
  setSelected: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <Field label={t("studio.presentations.props.frameTitle")}>
        <Input maxLength={200} value={target.title} onChange={(e) => update(target.id, { title: e.target.value })} />
      </Field>
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">{t("studio.presentations.features.onSlide")}</span>
        <SlideFeatureChips features={featuresOfSlide(deck, target.id)} muted={deck.narrationMuted} />
        {deck.items.some((i) => i.parent === target.id && isNarration(i)) && (
          <Button
            variant="ghost"
            className="px-1.5 py-0.5 text-xs text-red-600"
            onClick={() => void removeNarration(target.id)}
          >
            {t("studio.presentations.features.removeSlideNarration")}
          </Button>
        )}
      </div>
      <Swatches
        label={t("studio.presentations.props.fill")}
        value={target.fill ?? "#ffffff"}
        onChange={(v) => update(target.id, { fill: v })}
      />
      <Field label={t("studio.presentations.props.notes")}>
        <Textarea
          rows={4}
          maxLength={5000}
          value={target.notes}
          onChange={(e) => update(target.id, { notes: e.target.value })}
        />
      </Field>
      <Field
        label={t("studio.presentations.presenter.script")}
        hint={t(
          deck.presenter
            ? "studio.presentations.presenter.scriptHint"
            : "studio.presentations.presenter.scriptNoPresenter",
        )}
      >
        <Textarea
          rows={4}
          maxLength={5000}
          value={target.script ?? ""}
          onChange={(e) => update(target.id, { script: e.target.value || undefined })}
        />
      </Field>
      {target.notes.trim() && !target.script?.trim() && (
        <Button variant="ghost" className={SMALL} onClick={() => update(target.id, { script: target.notes })}>
          {t("studio.presentations.presenter.fromNotes")}
        </Button>
      )}
      <Field label={t("studio.presentations.props.shape")}>
        <Select
          value={target.shape}
          onChange={(e) => update(target.id, { shape: e.target.value as "rect" | "circle" })}
        >
          <option value="rect">{t("studio.presentations.props.rect")}</option>
          <option value="circle">{t("studio.presentations.props.circle")}</option>
        </Select>
      </Field>
      {!deck.path.includes(target.id) && (
        <Button
          variant="secondary"
          className={SMALL}
          onClick={() => change({ ...deck, path: [...deck.path, target.id] })}
        >
          {t("studio.presentations.props.addToPath")}
        </Button>
      )}
      <SlideClicks deck={deck} target={target} setSelected={setSelected} />
    </>
  );
}

/** A slide's connections to other slides: each can be taken away, a new one added. */
function FrameConnections({
  deck,
  target,
  change,
  frameTitle,
}: {
  deck: CanvasDeck;
  target: Frame;
  change: Change;
  frameTitle: (id: string) => string;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium">{t("studio.presentations.props.connections")}</span>
      <ul className="space-y-1">
        {deck.items
          .filter((i) => i.type === "shape" && (i.from === target.id || i.to === target.id))
          .map((c) => {
            const other = c.type === "shape" ? (c.from === target.id ? c.to : c.from) : undefined;
            return (
              <li key={c.id} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{other ? frameTitle(other) : ""}</span>
                <Button
                  variant="ghost"
                  className="px-1.5 py-0.5 text-xs text-red-600"
                  aria-label={t("studio.presentations.props.disconnect")}
                  onClick={() => change({ ...deck, items: deck.items.filter((i) => i.id !== c.id) })}
                >
                  ×
                </Button>
              </li>
            );
          })}
      </ul>
      <Select
        aria-label={t("studio.presentations.props.connect")}
        value=""
        onChange={(e) =>
          e.target.value && change({ ...deck, items: [connector(target.id, e.target.value), ...deck.items] })
        }
      >
        <option value="">{t("studio.presentations.props.connect")}</option>
        {framesOf(deck)
          .filter((f) => f.id !== target.id)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {frameTitle(f.id)}
            </option>
          ))}
      </Select>
    </div>
  );
}

/** Clicks: when the item appears and disappears on its slide. */
function ClickProps({ deck, target, update }: { deck: CanvasDeck; target: DeckItem; update: Update }) {
  const { t } = useI18n();
  /** The clicks of the item's slide, for the choices "at click n" (one more than there are, to add a click). */
  const slideClicks = target.parent ? clicksOf(deck, target.parent) : 0;
  const clickChoices = Array.from({ length: Math.min(99, slideClicks + 1) }, (_, n) => n + 1);
  const lines = linesOf(target);
  /** It may disappear only after it (all its lines) came. */
  const shownUntil = lines ? lines.from + lines.count - 1 : (target.appear ?? 0);
  return (
    <div className="space-y-2 rounded-xl bg-violet-50/70 p-2.5 dark:bg-violet-950/20">
      <span className="block text-sm font-medium">{t("studio.presentations.props.animation")}</span>
      {!target.parent ? (
        <p className="text-xs text-slate-500">{t("studio.presentations.props.noSlide")}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("studio.presentations.props.appear")}>
              <Select
                value={target.appear ?? ""}
                onChange={(e) => {
                  const appear = e.target.value ? Number(e.target.value) : undefined;
                  const until = lines ? (appear ?? 1) + lines.count - 1 : (appear ?? 0);
                  update(target.id, {
                    appear,
                    disappear: target.disappear && target.disappear <= until ? undefined : target.disappear,
                  });
                }}
              >
                <option value="">{t("studio.presentations.props.appearNow")}</option>
                {clickChoices.map((n) => (
                  <option key={n} value={n}>
                    {t("studio.presentations.props.atClick", { n })}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("studio.presentations.props.disappear")}>
              <Select
                value={target.disappear ?? ""}
                onChange={(e) =>
                  update(target.id, {
                    disappear: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              >
                <option value="">{t("studio.presentations.props.disappearNever")}</option>
                {[...clickChoices, clickChoices.length + 1]
                  .filter((n) => n > shownUntil)
                  .map((n) => (
                    <option key={n} value={n}>
                      {t("studio.presentations.props.atClick", { n })}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
          {(target.appear || target.disappear || lines) && (
            <Field label={t("studio.presentations.props.effect")}>
              <Select
                value={target.effect ?? "fade"}
                onChange={(e) => update(target.id, { effect: e.target.value as DeckEffect })}
              >
                {deckEffects.map((x) => (
                  <option key={x} value={x}>
                    {t(`studio.presentations.props.effects.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Button
            variant="ghost"
            className={SMALL}
            onClick={() => update(target.id, { appear: slideClicks + 1, disappear: undefined })}
          >
            {t("studio.presentations.props.nextClick")}
          </Button>
        </>
      )}
    </div>
  );
}

/** Where a click on the item goes, and how far it is turned. */
function LinkAndRotation({
  deck,
  target,
  update,
  setRotation,
  frameTitle,
}: {
  deck: CanvasDeck;
  target: DeckItem;
  update: Update;
  setRotation: DeckActions["setRotation"];
  frameTitle: (id: string) => string;
}) {
  const { t } = useI18n();
  return (
    <>
      {!(target.type === "shape" && target.from) && (
        <Field label={t("studio.presentations.props.link")}>
          <Select value={target.link ?? ""} onChange={(e) => update(target.id, { link: e.target.value || undefined })}>
            <option value="">{t("studio.presentations.props.noLink")}</option>
            {framesOf(deck)
              .filter((f) => f.id !== target.id)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {frameTitle(f.id)}
                </option>
              ))}
          </Select>
        </Field>
      )}
      <Field label={t("studio.presentations.props.rotation")}>
        <Input
          type="number"
          min={-180}
          max={180}
          value={Math.round(target.rotation)}
          onChange={(e) => setRotation(target, Math.max(-180, Math.min(180, Number(e.target.value) || 0)))}
        />
      </Field>
    </>
  );
}

export interface PropsPanelProps extends Omit<ItemPropsProps, "target" | "actions"> {
  deck: CanvasDeck;
  /** What the panel shows: the selection, or the open slide when nothing on it is chosen. */
  target: DeckItem | null;
  change: Change;
  setSelected: (id: string) => void;
  actions: Pick<DeckActions, "removeNarration" | "sizeTable" | "setRotation" | "presenterEverywhere">;
  frameTitle: (id: string) => string;
}

export function PropsPanel(props: PropsPanelProps) {
  const { deck, target, update, change, actions, frameTitle } = props;
  const { t } = useI18n();
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white/80 p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
      <h3 className="text-sm font-semibold">{t("studio.presentations.props.title")}</h3>
      {!target ? (
        <>
          <p className="text-xs text-slate-500">{t("studio.presentations.props.none")}</p>
          <ColourField
            label={t("studio.presentations.props.background")}
            value={deck.background}
            onChange={(v) => v && change({ ...deck, background: v })}
          />
        </>
      ) : (
        <>
          {target.type === "frame" && (
            <FrameProps
              deck={deck}
              target={target}
              update={update}
              change={change}
              removeNarration={actions.removeNarration}
              setSelected={props.setSelected}
            />
          )}
          <ItemProps {...props} target={target} />
          {target.type === "frame" && (
            <FrameConnections deck={deck} target={target} change={change} frameTitle={frameTitle} />
          )}
          {target.type !== "frame" && !(target.type === "shape" && target.from) && (
            <ClickProps deck={deck} target={target} update={update} />
          )}
          <LinkAndRotation
            deck={deck}
            target={target}
            update={update}
            setRotation={actions.setRotation}
            frameTitle={frameTitle}
          />
        </>
      )}
    </div>
  );
}
