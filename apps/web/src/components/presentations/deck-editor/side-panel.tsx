// The editor's side panel: the slide assistant, or what the presentation has, the properties of the
// selection, and the path (the slides in the order they are presented).
import { useMemo } from "react";
import { featuresOf, featuresOfSlide, type CanvasDeck, type DeckItem } from "@academy/contracts";
import { Button } from "@/components/ui";
import { clicksOf, framesOf } from "@/lib/deck";
import { useI18n } from "@/lib/i18n";
import { DeckAssistant } from "../deck-assistant";
import { FeatureIcons, FeatureList, SlideFeatureIcons } from "../presentation-features";
import type { DeckActions } from "./deck-actions";
import { PropsPanel, type PropsPanelProps } from "./props-panel";
import { SMALL } from "./toolbar-parts";
import type { DeckDocument } from "./use-deck-document";

type Change = DeckDocument["change"];

/** What the presentation has: icons at a glance, opened for the details and switches. */
function FeaturesCard({
  deck,
  change,
  removeNarration,
  setPresenterDialog,
}: {
  deck: CanvasDeck;
  change: Change;
  removeNarration: DeckActions["removeNarration"];
  setPresenterDialog: (open: boolean) => void;
}) {
  const { t } = useI18n();
  /** What the presentation has, for the icons; the avatar videos made from it are counted in the overview only. */
  const features = useMemo(() => featuresOf("canvas", deck), [deck]);
  const pathSlides = new Set(deck.path).size;
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white/80 p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("studio.presentations.features.title")}</span>
        <FeatureIcons features={features} slides={pathSlides} className="ml-auto" />
      </summary>
      <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <FeatureList
          features={features}
          slides={pathSlides}
          hide={["videos"]}
          actions={{
            narration: features.narration > 0 && (
              <span className="flex basis-full flex-wrap items-center gap-2 pl-6">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-brand-600"
                    checked={!deck.narrationMuted}
                    onChange={(e) => change({ ...deck, narrationMuted: e.target.checked ? undefined : true })}
                  />
                  {t("studio.presentations.features.playNarration")}
                </label>
                <Button
                  variant="ghost"
                  className="px-1.5 py-0.5 text-xs text-red-600"
                  onClick={() => void removeNarration(null)}
                >
                  {t("studio.presentations.features.removeNarration")}
                </Button>
              </span>
            ),
            presenter: (
              <Button variant="ghost" className="px-1.5 py-0.5 text-xs" onClick={() => setPresenterDialog(true)}>
                {t(deck.presenter ? "studio.presentations.presenter.change" : "studio.presentations.presenter.setUp")}
              </Button>
            ),
          }}
        />
      </div>
    </details>
  );
}

/** The path: the slides in the order they are presented, to show, move or take off. */
function PathPanel({
  deck,
  change,
  target,
  selected,
  show,
  movePath,
  frameTitle,
}: {
  deck: CanvasDeck;
  change: Change;
  target: DeckItem | null;
  selected: string | null;
  show: (id: string) => void;
  movePath: DeckActions["movePath"];
  frameTitle: (id: string) => string;
}) {
  const { t } = useI18n();
  const frames = framesOf(deck);
  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white/80 p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
      <h3 className="text-sm font-semibold">{t("studio.presentations.path.title")}</h3>
      <p className="text-xs text-slate-500">{t("studio.presentations.path.hint")}</p>
      {deck.path.length === 0 ? (
        <p className="text-xs text-slate-500">{t("studio.presentations.path.empty")}</p>
      ) : (
        <ol className="space-y-1">
          {deck.path.map((id, i) => {
            const f = frames.find((x) => x.id === id);
            return (
              <li
                key={`${id}-${i}`}
                className={`flex items-center gap-1.5 rounded-xl px-1.5 py-1 text-sm ${selected === id ? "bg-sky-50 ring-1 ring-sky-200 dark:bg-sky-950/30 dark:ring-sky-900" : ""}`}
              >
                <span className="w-5 shrink-0 text-xs text-slate-400 tabular-nums">{i + 1}.</span>
                <span
                  className="h-4 w-6 shrink-0 rounded border border-slate-300 dark:border-slate-600"
                  style={{ background: f?.fill ?? "#ffffff" }}
                  aria-hidden
                />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left hover:underline"
                  onClick={() => show(id)}
                >
                  {frameTitle(id)}
                </button>
                {f && (
                  <SlideFeatureIcons
                    features={featuresOfSlide(deck, f.id).filter((k) => k !== "clicks")}
                    muted={deck.narrationMuted}
                  />
                )}
                {f && clicksOf(deck, f.id) > 0 && (
                  <span className="shrink-0 rounded-full bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                    {clicksOf(deck, f.id)}
                  </span>
                )}
                <Button
                  variant="ghost"
                  className="px-1.5 py-0.5 text-xs"
                  onClick={() => movePath(i, -1)}
                  disabled={i === 0}
                  aria-label={t("studio.presentations.path.up")}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  className="px-1.5 py-0.5 text-xs"
                  onClick={() => movePath(i, 1)}
                  disabled={i === deck.path.length - 1}
                  aria-label={t("studio.presentations.path.down")}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  className="px-1.5 py-0.5 text-xs text-red-600"
                  onClick={() => change({ ...deck, path: deck.path.filter((_, k) => k !== i) })}
                  aria-label={t("studio.presentations.path.remove")}
                >
                  ×
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      {target?.type === "frame" && deck.path.includes(target.id) && (
        <Button variant="ghost" className={SMALL} onClick={() => change({ ...deck, path: [...deck.path, target.id] })}>
          {t("studio.presentations.path.again")}
        </Button>
      )}
    </div>
  );
}

export interface SidePanelProps extends PropsPanelProps {
  presentationId: string;
  imageBase: string;
  /** What the side panel shows: the selection's properties and the path, or the slide assistant. */
  side: "props" | "assistant";
  setSide: (side: "props" | "assistant") => void;
  /** The slide shown in the editor (open, or that of the selection), by its number on the path. */
  currentSlide: number | null;
  undo: () => void;
  selected: string | null;
  show: (id: string) => void;
  actions: PropsPanelProps["actions"] & Pick<DeckActions, "movePath" | "applyAssistant">;
}

/** Switches between the selected slide's editing tools and the trainer's assistant. */
export function SidePanel(props: SidePanelProps) {
  const { deck, change, side, actions, frameTitle } = props;
  const { t } = useI18n();
  return (
    <aside className="flex min-h-0 flex-col gap-3">
      <div className="flex rounded-xl bg-slate-100/90 p-1 text-xs font-medium dark:bg-slate-800/80" role="tablist">
        {(["props", "assistant"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={side === k}
            onClick={() => props.setSide(k)}
            className={`flex-1 rounded-lg px-2 py-1.5 ${side === k ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-600 hover:text-slate-900 dark:text-slate-300"}`}
          >
            {t(k === "props" ? "studio.presentations.props.title" : "studio.presentations.assistant.title")}
          </button>
        ))}
      </div>
      {side === "assistant" ? (
        <div className="min-h-0 flex-1">
          <DeckAssistant
            presentationId={props.presentationId}
            imageBase={props.imageBase}
            slides={deck.path.map((id, i) => ({ id, n: i + 1, title: frameTitle(id) }))}
            current={props.currentSlide}
            apply={actions.applyAssistant}
            undo={props.undo}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <FeaturesCard
            deck={deck}
            change={change}
            removeNarration={actions.removeNarration}
            setPresenterDialog={props.setPresenterDialog}
          />
          <PropsPanel {...props} />
          <PathPanel
            deck={deck}
            change={change}
            target={props.target}
            selected={props.selected}
            show={props.show}
            movePath={actions.movePath}
            frameTitle={frameTitle}
          />
          <p className="text-xs text-slate-500">{t("studio.presentations.editor.hint")}</p>
        </div>
      )}
    </aside>
  );
}
