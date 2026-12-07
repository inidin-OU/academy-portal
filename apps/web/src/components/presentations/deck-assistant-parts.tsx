// The slide assistant's parts: its conversation's types, what an action did in words, and plain render functions
// for the header with what the assistant can do, and for one action of an answer (a made picture or a change).
import { useState, type ReactNode } from "react";
import type { ImageGenerator, SlideAssistantAction } from "@academy/contracts";
import { Button, Select } from "@/components/ui";
import { apiUrl } from "@/lib/api";
import type { useI18n } from "@/lib/i18n";
import { actionForSlide, type MadeImage, type Proposal, type SlideChoice } from "./deck-proposals";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** One turn of the conversation, with what the answer did. */
export interface Turn {
  role: "user" | "assistant";
  text: string;
  facts?: string[];
  actions?: Proposal[];
}

/** What an action did, in words. */
export const describeAction = (t: T, a: SlideAssistantAction) =>
  a.type === "add_text"
    ? t("studio.presentations.assistant.did.addText", { n: a.slide ?? 0 })
    : a.type === "add_table"
      ? t("studio.presentations.assistant.did.addTable", { n: a.slide ?? 0 })
      : a.type === "add_slide"
        ? t("studio.presentations.assistant.did.addSlide", { title: a.heading ?? "" })
        : a.type === "place_image"
          ? t("studio.presentations.assistant.did.placeImage", { n: a.slide ?? 0 })
          : t("studio.presentations.assistant.did.image");

/** A capability of the assistant: on, or struck through when the organisation has not connected it. */
function chipElement({ on, label, hint }: { on: boolean; label: string; hint: string }) {
  return (
    <span
      title={hint}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${on ? "bg-teal-50 text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-900" : "bg-slate-100 text-slate-400 line-through decoration-slate-300 dark:bg-slate-800"}`}
    >
      <span className={`size-1.5 rounded-full ${on ? "bg-teal-500" : "bg-slate-300"}`} />
      {label}
    </span>
  );
}

/** The assistant's header: its heading (with its mark) and what it can do (text, pictures, the web). */
export function headerElement(t: T, text: boolean, generators: ImageGenerator[] | null, heading: ReactNode) {
  return (
    <div className="space-y-1.5">
      {heading}
      <div className="flex flex-wrap gap-1">
        {chipElement({
          on: text,
          label: t("studio.presentations.assistant.can.text"),
          hint: t(text ? "studio.presentations.assistant.can.textOn" : "studio.presentations.assistant.can.off"),
        })}
        {chipElement({
          on: text && !!generators?.length,
          label: t("studio.presentations.assistant.can.images"),
          hint: t(
            generators?.length
              ? "studio.presentations.assistant.can.imagesOn"
              : "studio.presentations.assistant.can.off",
          ),
        })}
        {chipElement({
          on: false,
          label: t("studio.presentations.assistant.can.web"),
          hint: t("studio.presentations.assistant.can.webOff"),
        })}
      </div>
    </div>
  );
}

const kindLabel = {
  add_text: "studio.presentations.editor.text",
  add_table: "studio.presentations.editor.table",
  add_slide: "studio.presentations.assistant.slide",
  propose_image: "studio.presentations.editor.image",
  place_image: "studio.presentations.editor.image",
} as const;

/** The target or insertion point the proposal will use on the current slide path. */
function destinationLabel(t: T, a: SlideAssistantAction, target?: SlideChoice): string {
  const title = target ? `${target.n}. ${target.title}` : "";
  if (a.type !== "add_slide") return title;
  if (a.slide === null) return t("studio.presentations.assistant.atEnd");
  if (a.slide === 0) return t("studio.presentations.assistant.atStart");
  return target ? t("studio.presentations.assistant.afterSlide", { slide: title }) : "";
}

/** The actual text, cells or picture prompt the trainer is asked to approve. */
function ProposalContent({ a }: { a: SlideAssistantAction }) {
  const text = a.type === "add_text" || a.type === "add_slide";
  return (
    <>
      {(text || a.type === "add_table") && a.heading && <p className="font-semibold">{a.heading}</p>}
      {text && !!a.bullets.length && (
        <ul className="list-disc pl-4">
          {a.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}
      {text && a.paragraph && <p className="whitespace-pre-wrap">{a.paragraph}</p>}
      {a.type === "add_table" && (
        <div className="overflow-auto">
          <table>
            <tbody>
              {a.table.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} className="border p-1">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {a.type === "propose_image" && <p className="whitespace-pre-wrap">{a.prompt}</p>}
    </>
  );
}

/** Only this control confirms the proposed write or the external image request. */
function ReviewButton({
  p,
  generators,
  change,
  accept,
  t,
}: {
  p: Proposal;
  generators: ImageGenerator[] | null;
  change: SlideAssistantAction | null;
  accept: () => void;
  t: T;
}) {
  const generating = p.action.type === "propose_image" && !p.image;
  const button = generating
    ? t("studio.presentations.assistant.generate")
    : p.image
      ? t("studio.presentations.assistant.place")
      : t("studio.presentations.assistant.apply");
  return (
    <>
      {generating && generators?.length === 0 && <p>{t("studio.presentations.assistant.noImages")}</p>}
      {!generating && !change && <p>{t("studio.presentations.assistant.onNone")}</p>}
      {p.state === "failed" && <p role="status">{t("studio.presentations.assistant.failed")}</p>}
      <Button
        type="button"
        className="px-2 py-1 text-xs"
        disabled={p.state === "generating" || (generating ? !generators?.length : !change)}
        onClick={(event) => {
          if (event.detail <= 1) accept();
        }}
      >
        {p.state === "generating" ? t("studio.presentations.assistant.making") : button}
      </Button>
    </>
  );
}

/** Preview of exactly what accepting this suggestion will write to the deck or send to its image generator. */
export function DeckProposalCard({
  p,
  slides,
  current,
  images,
  imageBase,
  generators,
  accept,
  t,
}: {
  p: Proposal;
  slides: SlideChoice[];
  current: number | null;
  images: MadeImage[];
  imageBase: string;
  generators: ImageGenerator[] | null;
  accept: (imageTarget: string | null) => void;
  t: T;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const a = p.action;
  const imageTarget = chosen ?? p.targetId ?? slides.find((s) => s.n === current)?.id ?? slides[0]?.id ?? null;
  const target = slides.find((s) => s.id === (p.image ? imageTarget : p.targetId));
  const change = actionForSlide(p, slides, imageTarget);
  const image = p.image ?? (a.type === "place_image" ? images.find((i) => i.id === a.image) : undefined);
  const thumbnail = image && (
    <figure>
      <img src={apiUrl(`${imageBase}${image.image}`)} alt={image.prompt} className="w-full rounded-lg" />
      <figcaption className="text-[11px] text-slate-500">
        {image.id} · {image.generator}
      </figcaption>
    </figure>
  );
  if (p.state === "applied")
    return (
      <div>
        {thumbnail}
        <p className="text-xs text-teal-700 dark:text-teal-300">
          ✓ {p.image ? t("studio.presentations.assistant.placed") : describeAction(t, a)}
        </p>
      </div>
    );
  const destination = destinationLabel(t, a, target);
  return (
    <div className="space-y-2 rounded-xl bg-white p-2 text-xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <p className="font-medium">
        {t(kindLabel[a.type])}
        {destination && <> · {destination}</>}
      </p>
      <ProposalContent a={a} />
      {thumbnail}
      {p.image && (
        <Select
          aria-label={t("studio.presentations.assistant.slide")}
          value={imageTarget ?? ""}
          onChange={(e) => setChosen(e.target.value)}
        >
          {!slides.some((s) => s.id === imageTarget) && (
            <option value={imageTarget ?? ""}>{t("studio.presentations.assistant.onNone")}</option>
          )}
          {slides.map((s) => (
            <option key={s.id} value={s.id}>
              {s.n}. {s.title}
            </option>
          ))}
        </Select>
      )}
      <ReviewButton p={p} generators={generators} change={change} accept={() => accept(imageTarget)} t={t} />
    </div>
  );
}
