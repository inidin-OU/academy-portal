import { Fragment, type ReactNode } from "react";

/**
 * One whole text with marked parts, so it is translated as one (ADR 0239): `Room for every\n<em>way you learn</em>`
 * or `I accept the <terms>terms for Premium</terms> and …`. Each tag is drawn by its function with the
 * translated words inside, wherever the translation puts it; `\n` is a line break. Text stays escaped
 * (translations never bring HTML); a tag without a function shows just its words.
 */
export function RichText({
  text,
  tags = {},
  breakClassName,
}: {
  text: string;
  tags?: Record<string, (inner: ReactNode) => ReactNode>;
  breakClassName?: string;
}) {
  const out: ReactNode[] = [];
  const lines = (s: string) =>
    s.split("\n").forEach((line, i) => {
      if (i) out.push(<br key={out.length} className={breakClassName} />);
      if (line) out.push(<Fragment key={out.length}>{line}</Fragment>);
    });
  const tag = /<(\w+)>([\s\S]*?)<\/\1>/g;
  let at = 0;
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    lines(text.slice(at, m.index));
    const draw = tags[m[1]!];
    const inner = <RichText text={m[2]!} breakClassName={breakClassName} />;
    out.push(<Fragment key={out.length}>{draw ? draw(inner) : inner}</Fragment>);
    at = m.index + m[0].length;
  }
  lines(text.slice(at));
  return <>{out}</>;
}

/** The tags a text marks, sorted (for checking translations keep them). */
export const tagsOf = (text: string): string[] => [...text.matchAll(/<(\w+)>[\s\S]*?<\/\1>/g)].map((m) => m[1]!).sort();
