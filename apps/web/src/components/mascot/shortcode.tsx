"use client";

import type { MascotEmoji } from "@academy/contracts";
import { shortcodeEmoji, splitShortcodes } from "@/lib/mascot";
import { useI18n } from "@/lib/i18n";
import { MascotStill } from "./still";

/**
 * Inline faces in course content (ADR 0368): a trainer writes `:mascot-sad:` and the lesson shows the
 * still of `emoji.sad` with its alt text, e.g. in a language dialogue. Only names from the fixed list
 * count; an unknown code stays text, and nothing of the text ever becomes an address: code picks
 * the slot, the slot's file comes from the operator's set or the neutral figure.
 */

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
}

/** The tag a face becomes on the way through the Markdown; its one property is the checked name. */
export const MASCOT_TAG = "mascot-emoji";

/** A remark plugin: text nodes with known shortcodes become face nodes. Code and inline code are other node types and stay as they are. */
export function remarkMascot() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    const next: MdNode[] = [];
    for (const child of node.children) {
      if (child.type === "text" && child.value?.includes(":mascot-")) {
        for (const piece of splitShortcodes(child.value)) {
          next.push(
            typeof piece === "string"
              ? { type: "text", value: piece }
              : { type: "mascotEmoji", data: { hName: MASCOT_TAG, hProperties: { name: piece.emoji } } },
          );
        }
      } else {
        walk(child);
        next.push(child);
      }
    }
    node.children = next;
  };
  return (tree: MdNode) => walk(tree);
}

/** One inline face: the size of a line of text, with the set's alt text (or ours) because it carries meaning. */
export function MascotInline({ name }: { name: string }) {
  const { t } = useI18n();
  const emoji = shortcodeEmoji(name);
  if (!emoji) return null;
  return (
    <span className="mx-0.5 inline-block align-[-0.35em]" data-mascot-inline={emoji}>
      <MascotStill slot={`emoji.${emoji}`} size={28} label={t(`mascot.emoji.${emoji as MascotEmoji}`)} />
    </span>
  );
}
