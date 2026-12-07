"use client";

/** The writer's toolbar over the text: marks, headings, lists, links, and new or existing work to embed. */
import { useEffect, useState, type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import type { CreativeArtifact, CreativeArtifactKind } from "@academy/contracts";
import { Button, ErrorText, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askText } from "@/components/dialogs";
import { EMBEDDABLE, type EmbedKind } from "./shared";

/** The toolbar of a writable live document; a new board or diagram is made in the room and embedded at once. */
export function Toolbar({
  editor,
  busy,
  token,
  spaceId,
  projectId,
  title,
}: {
  editor: Editor;
  busy: boolean;
  token: string;
  spaceId: string;
  projectId: string | null;
  title: string;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [picking, setPicking] = useState(false),
    [error, setError] = useState<string | null>(null),
    [working, setWorking] = useState(false);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
    }),
  });
  const embed = (artifactId: string, kind: EmbedKind) =>
    editor
      .chain()
      .focus()
      .insertContent([{ type: "creativeEmbed", attrs: { artifactId, kind } }, { type: "paragraph" }])
      .run();
  const create = async (kind: "whiteboard" | "mermaid") => {
    setWorking(true);
    setError(null);
    try {
      const d = await api.creative(token).createArtifact(spaceId, {
        title: `${title} · ${t(`creative.artifacts.kinds.${kind}`)}`.slice(0, 200),
        kind,
        projectId,
      });
      embed(d.artifact.id, kind);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setWorking(false);
    }
  };
  const b = (label: string, on: boolean, run: () => void, text: ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={busy || working}
      className={`min-w-8 rounded-lg px-2 py-1 text-sm ${on ? "bg-brand-100 text-brand-700 dark:bg-slate-700" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {text}
    </button>
  );
  const link = async () => {
    if (s.link) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const href = await askText(t("community.rich.linkPrompt"), "https://");
    if (href && /^(https?:\/\/|mailto:)/i.test(href))
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };
  return (
    <div className="border-b border-slate-200 dark:border-slate-800">
      <div role="toolbar" aria-label={t("community.rich.toolbar")} className="flex flex-wrap items-center gap-0.5 p-1">
        {b(t("community.rich.bold"), s.bold, () => editor.chain().focus().toggleBold().run(), <strong>B</strong>)}
        {b(t("community.rich.italic"), s.italic, () => editor.chain().focus().toggleItalic().run(), <em>I</em>)}
        {b(t("community.rich.underline"), s.underline, () => editor.chain().focus().toggleUnderline().run(), <u>U</u>)}
        {b(t("community.rich.strike"), s.strike, () => editor.chain().focus().toggleStrike().run(), <s>S</s>)}
        {b(t("community.rich.heading"), s.h1, () => editor.chain().focus().toggleHeading({ level: 1 }).run(), "H1")}
        {b(t("community.rich.subheading"), s.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "H2")}
        {b(t("community.rich.bullets"), s.bullet, () => editor.chain().focus().toggleBulletList().run(), "•")}
        {b(t("community.rich.numbers"), s.ordered, () => editor.chain().focus().toggleOrderedList().run(), "1.")}
        {b(t("community.rich.quote"), s.quote, () => editor.chain().focus().toggleBlockquote().run(), "❝")}
        {b(t("community.rich.link"), s.link, link, "🔗")}
        <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
        {b(t("creative.canvas.newBoard"), false, () => void create("whiteboard"), t("creative.canvas.newBoardShort"))}
        {b(t("creative.canvas.newDiagram"), false, () => void create("mermaid"), t("creative.canvas.newDiagramShort"))}
        {b(t("creative.canvas.embedWork"), picking, () => setPicking((v) => !v), t("creative.canvas.embedWorkShort"))}
      </div>
      <ErrorText error={error} />
      {picking && (
        <WorkPicker
          token={token}
          spaceId={spaceId}
          pick={(w) => {
            embed(w.id, w.kind as EmbedKind);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** Work of the room this person may open, to embed. */
function WorkPicker({ token, spaceId, pick }: { token: string; spaceId: string; pick: (w: CreativeArtifact) => void }) {
  const { t } = useI18n();
  const [items, setItems] = useState<CreativeArtifact[]>([]),
    [choice, setChoice] = useState("");
  useEffect(() => {
    let live = true;
    void api
      .creative(token)
      .artifacts(spaceId)
      .then(
        (r) => {
          if (live) setItems(r.artifacts.filter((a) => !a.archived && EMBEDDABLE.includes(a.kind as EmbedKind)));
        },
        () => {},
      );
    return () => {
      live = false;
    };
  }, [token, spaceId]);
  return (
    <form
      className="flex flex-wrap items-end gap-2 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        const w = items.find((x) => x.id === choice);
        if (w) pick(w);
      }}
    >
      <Field label={t("creative.canvas.pickWork")}>
        <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">–</option>
          {items.map((w) => (
            <option key={w.id} value={w.id}>
              {w.title} · {t(`creative.artifacts.kinds.${w.kind as CreativeArtifactKind}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Button variant="secondary" disabled={!choice}>
        {t("creative.canvas.embed")}
      </Button>
    </form>
  );
}
