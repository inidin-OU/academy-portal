/** A table on a slide, and the widths of its columns, which the editor shares. */
import type { CSSProperties } from "react";
import type { DeckItem } from "@academy/contracts";

/** The columns of a table: as many as its longest row has, each with its share of the width (percent). */
export function tableColumns(item: Extract<DeckItem, { type: "table" }>): number[] {
  const n = Math.max(1, ...item.rows.map((r) => r.length));
  const given = item.widths?.length === n ? item.widths : null;
  const total = given ? given.reduce((a, b) => a + b, 0) : n;
  return Array.from({ length: n }, (_, i) => ((given ? given[i]! : 1) / total) * 100);
}

/**
 * A table on a slide: the heading row in the accent colour, the other rows lightly striped. With
 * `revealed`, only that many rows after the heading row show (the others wait in place); with
 * `onCell`, each cell is a field to type in (editing in place, Escape ends it).
 */
export function TableView({
  item,
  style,
  revealed,
  onCell,
  onDone,
  linkAttrs,
}: {
  item: Extract<DeckItem, { type: "table" }>;
  style: CSSProperties;
  revealed?: number;
  onCell?: (row: number, col: number, text: string) => void;
  onDone?: () => void;
  linkAttrs?: { "data-link"?: string };
}) {
  const columns = tableColumns(item);
  const line = Math.max(1, item.fontSize * 0.06);
  const edge = `color-mix(in srgb, ${item.accent} 35%, transparent)`;
  return (
    <div
      {...linkAttrs}
      className="absolute overflow-hidden bg-white"
      style={{
        ...style,
        fontSize: item.fontSize,
        color: item.color,
        borderRadius: item.fontSize * 0.4,
        border: `${line}px solid ${edge}`,
      }}
    >
      <table className="size-full border-collapse" style={{ tableLayout: "fixed" }}>
        <colgroup>
          {columns.map((w, i) => (
            <col key={i} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
        <tbody>
          {item.rows.map((row, r) => {
            const head = item.header && r === 0;
            const index = item.header ? r - 1 : r;
            const waiting = revealed !== undefined && !head && index >= revealed;
            return (
              <tr
                key={r}
                style={{
                  background: head
                    ? item.accent
                    : item.stripes && index % 2 === 1
                      ? `color-mix(in srgb, ${item.accent} 9%, white)`
                      : undefined,
                  color: head ? "#ffffff" : undefined,
                  fontWeight: head ? 600 : undefined,
                  transition: "opacity 0.5s ease, transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)",
                  ...(waiting
                    ? { opacity: 0, transform: item.effect === "rise" ? "translateY(0.6em)" : undefined }
                    : {}),
                }}
              >
                {columns.map((_, c) => (
                  <td
                    key={c}
                    className="align-middle leading-snug break-words whitespace-pre-wrap"
                    style={{
                      padding: "0.3em 0.5em",
                      borderTop: r ? `${line}px solid ${edge}` : undefined,
                      borderLeft: c ? `${line}px solid ${edge}` : undefined,
                    }}
                  >
                    {onCell ? (
                      <textarea
                        value={row[c] ?? ""}
                        rows={1}
                        onChange={(e) => onCell(r, c, e.target.value.slice(0, 2000))}
                        onKeyDown={(e) => e.key === "Escape" && onDone?.()}
                        aria-label={`${r + 1} / ${c + 1}`}
                        className="block w-full resize-none bg-transparent p-0 leading-snug outline-none focus:bg-sky-100/40"
                        style={{ font: "inherit", color: "inherit", fieldSizing: "content" } as CSSProperties}
                      />
                    ) : (
                      (row[c] ?? "")
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
