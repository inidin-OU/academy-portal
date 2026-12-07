"use client";

/** Topics of a course: typed, suggested and chosen. */

import { useId, useState, type KeyboardEvent } from "react";
import { type Skill } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

export const newId = () => Math.random().toString(36).slice(2, 10);

export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Key for a new topic typed in normal words: "Medication safety" → "medication-safety". */
export const topicKey = (name: string) =>
  fold(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

/** A topic's name for people: the skill's name when known, else the key in words. */
export const topicLabel = (key: string, skills: Skill[]) =>
  skills.find((s) => s.key === key)?.name ?? key.replace(/[-._]+/g, " ").trim();

export const MAX_TOPICS = 20;

/**
 * Topics typed in normal words; Enter or comma turns the text into a removable
 * chip. Existing topics are suggested while typing. `value` holds skill keys.
 */
export function TopicInput({
  value,
  onChange,
  skills,
}: {
  value: string[];
  onChange: (keys: string[]) => void;
  skills: Skill[];
}) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);

  const query = fold(text);
  const suggestions = query
    ? skills
        .filter(
          (s) => !value.includes(s.key) && (fold(s.name).includes(query) || s.key.includes(topicKey(text) || query)),
        )
        .slice(0, 6)
    : [];
  const typedKey = topicKey(text);
  const exact = skills.find((s) => fold(s.name) === query || s.key === typedKey);
  // The last row offers the typed words as a new topic when nothing matches exactly.
  const offerNew = typedKey !== "" && !exact && !value.includes(typedKey);
  const rows = suggestions.length + (offerNew ? 1 : 0);
  const showList = open && rows > 0;

  const addKey = (key: string) => {
    if (key && !value.includes(key) && value.length < MAX_TOPICS) onChange([...value, key]);
    setText("");
    setActive(0);
  };
  const addText = (raw: string) => {
    const k = topicKey(raw);
    if (!k) return setText("");
    const f = fold(raw);
    addKey(skills.find((s) => fold(s.name) === f || s.key === k)?.key ?? k);
  };
  const pick = (i: number) => (i < suggestions.length ? addKey(suggestions[i]!.key) : addText(text));

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      if (!text.trim()) {
        if (e.key === ",") e.preventDefault();
        return; // Enter on an empty field submits the form as usual.
      }
      e.preventDefault();
      if (showList && e.key === "Enter") pick(active);
      else addText(text);
    } else if (e.key === "ArrowDown" && rows) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % rows);
    } else if (e.key === "ArrowUp" && rows) {
      e.preventDefault();
      setActive((a) => (a - 1 + rows) % rows);
    } else if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-input`} className="block text-sm font-medium text-slate-700 dark:text-slate-300">
        {t("author.topics.label")}
      </label>
      <div className="relative">
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100 dark:border-slate-700 dark:bg-slate-900 dark:focus-within:ring-brand-700">
          {value.map((key) => {
            const name = topicLabel(key, skills);
            return (
              <span
                key={key}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-brand-100 py-0.5 pl-2.5 pr-1 text-sm text-brand-700 dark:bg-brand-700/30 dark:text-brand-100"
              >
                <span className="truncate">{name}</span>
                <button
                  type="button"
                  aria-label={t("author.topics.remove", { name })}
                  className="rounded-full px-1 leading-none hover:bg-brand-200 dark:hover:bg-brand-700/50"
                  onClick={() => onChange(value.filter((k) => k !== key))}
                >
                  ×
                </button>
              </span>
            );
          })}
          <input
            id={`${id}-input`}
            role="combobox"
            aria-expanded={showList}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={showList ? `${id}-opt-${active}` : undefined}
            aria-describedby={`${id}-hint`}
            value={text}
            disabled={value.length >= MAX_TOPICS}
            onChange={(e) => {
              const v = e.target.value;
              setOpen(true);
              setActive(0);
              if (v.includes(",")) {
                const parts = v.split(",");
                const rest = parts.pop() ?? "";
                const added = [...value];
                for (const part of parts) {
                  const k = topicKey(part);
                  if (!k) continue;
                  const key = skills.find((s) => fold(s.name) === fold(part) || s.key === k)?.key ?? k;
                  if (!added.includes(key) && added.length < MAX_TOPICS) added.push(key);
                }
                if (added.length !== value.length) onChange(added);
                setText(rest);
              } else setText(v);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              if (text.trim()) addText(text);
            }}
            placeholder={value.length ? undefined : t("author.topics.placeholder")}
            className="min-w-[8rem] flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-slate-400"
          />
        </div>
        {showList && (
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={t("author.topics.suggestions")}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
          >
            {suggestions.map((s, i) => (
              <li
                key={s.id}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className={`cursor-pointer px-3 py-1.5 ${i === active ? "bg-slate-100 dark:bg-slate-800" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => addKey(s.key)}
              >
                {s.name}
              </li>
            ))}
            {offerNew && (
              <li
                id={`${id}-opt-${suggestions.length}`}
                role="option"
                aria-selected={active === suggestions.length}
                className={`cursor-pointer px-3 py-1.5 text-slate-600 dark:text-slate-300 ${active === suggestions.length ? "bg-slate-100 dark:bg-slate-800" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(suggestions.length)}
                onClick={() => addText(text)}
              >
                {t("author.topics.create", { name: text.trim() })}
              </li>
            )}
          </ul>
        )}
      </div>
      <span id={`${id}-hint`} className="block text-xs text-slate-500">
        {t("author.topics.hint")} {t("author.topics.addHint")}
      </span>
    </div>
  );
}
