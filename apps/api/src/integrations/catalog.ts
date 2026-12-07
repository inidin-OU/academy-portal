/** Reading video providers' catalog answers (avatars, voices, templates, credits) into the platform's shapes. */
import type { AiAvatar, AiPage, AiTemplate, AiTemplateDetail, AiTemplateVariable, AiVoice } from "@academy/contracts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** The first string among `keys`. */
const str = (o: Obj, ...keys: string[]): string | null => {
  for (const k of keys) if (typeof o[k] === "string" && o[k] !== "") return o[k] as string;
  return null;
};

/**
 * The items and next-page token of a provider list. HeyGen answers `{ data: [...], next_token }`;
 * older shapes nest the list (`{ data: { avatars: [...] } }`), Synthesia uses `{ templates: [...] }`.
 */
export function listOf(json: unknown): { items: Obj[]; next: string | null } {
  const levels = [json, isObj(json) ? json.data : undefined].filter(isObj);
  let items: unknown[] = Array.isArray(json) ? json : isObj(json) && Array.isArray(json.data) ? json.data : [];
  if (!items.length)
    for (const level of levels) for (const v of Object.values(level)) if (Array.isArray(v) && v.some(isObj)) items = v;
  let next: string | null = null;
  for (const level of levels) next ??= str(level, "next_token", "next_page_token", "token");
  const more = levels.find((l) => typeof l.has_more === "boolean")?.has_more;
  return { items: items.filter(isObj), next: more === false ? null : next };
}

/** An avatar from a provider's list item (HeyGen avatars and looks); null without an id. */
export function toAvatar(o: Obj): AiAvatar | null {
  const id = str(o, "id", "look_id", "avatar_id");
  if (!id) return null;
  const type = str(o, "avatar_type", "type");
  return {
    id,
    name: str(o, "name", "avatar_name") ?? id,
    imageUrl: str(o, "preview_image_url", "image_url", "thumbnail_url"),
    videoUrl: str(o, "preview_video_url", "video_url"),
    gender: str(o, "gender"),
    defaultVoiceId: str(o, "default_voice_id"),
    own: type === "digital_twin" || type === "photo_avatar",
    tags: Array.isArray(o.tags) ? o.tags.filter((x): x is string => typeof x === "string") : [],
  };
}

/** A voice from a provider's list item; null without an id. */
export function toVoice(o: Obj): AiVoice | null {
  const id = str(o, "voice_id", "id");
  if (!id) return null;
  return {
    id,
    name: str(o, "name", "display_name") ?? id,
    language: str(o, "language", "locale"),
    gender: str(o, "gender"),
    previewUrl: str(o, "preview_audio_url", "preview_audio", "preview_url", "sample_url"),
  };
}

/** A template from a provider's list item; null without an id. */
export function toTemplate(o: Obj): AiTemplate | null {
  const id = str(o, "template_id", "id");
  if (!id) return null;
  return {
    id,
    name: str(o, "name", "title") ?? id,
    imageUrl: str(o, "thumbnail_image_url", "thumbnail_url", "preview_image_url", "thumbnail"),
  };
}

/**
 * A template with its variables. HeyGen keys them by name (`variables: { name: { type, properties } }`),
 * Synthesia lists them (`variables: [{ name, type, defaultValue }]`).
 */
export function toTemplateDetail(json: unknown): AiTemplateDetail | null {
  const o = isObj(json) && isObj(json.data) ? json.data : json;
  if (!isObj(o)) return null;
  const base = toTemplate(o);
  if (!base) return null;
  const raw = o.variables;
  const variables: AiTemplateVariable[] = [];
  const add = (name: string, v: unknown) => {
    const props = isObj(v) && isObj(v.properties) ? v.properties : {};
    variables.push({
      name,
      type: (isObj(v) && str(v, "type")) || "text",
      defaultValue:
        (isObj(v) && str(v, "defaultValue", "default_value", "default")) || str(props, "content", "url") || null,
    });
  };
  if (Array.isArray(raw)) {
    for (const v of raw) {
      const name = isObj(v) ? str(v, "name") : null;
      if (name) add(name, v);
    }
  } else if (isObj(raw)) for (const [name, v] of Object.entries(raw)) add((isObj(v) && str(v, "name")) || name, v);
  return { ...base, variables };
}

/** A remaining-credits number somewhere in a provider's account answer. */
export function creditsOf(json: unknown): number | null {
  const levels = [json, isObj(json) ? json.data : undefined].filter(isObj);
  for (const level of levels) {
    for (const [k, v] of Object.entries(level)) {
      const credits = creditNumber(k, v);
      if (credits !== null) return credits;
    }
  }
  return null;
}

/** The number under a key that names credits, itself or the first one inside it; null to look further. */
function creditNumber(k: string, v: unknown): number | null {
  if (/remaining|credit|quota|balance|available/i.test(k)) {
    if (typeof v === "number") return v;
    if (isObj(v)) for (const inner of Object.values(v)) if (typeof inner === "number") return inner;
  }
  return null;
}

/** One page of a provider list, each item mapped (items that don't map are left out). */
export const pageOf = <T>(json: unknown, map: (o: Obj) => T | null): AiPage<T> => {
  const { items, next } = listOf(json);
  return { items: items.map(map).filter((x): x is T => x !== null), next };
};

/**
 * Synthesia has no API to list avatars: a selection of its stock avatars (ids from its avatar
 * reference); any other id, such as a custom avatar's, can be pasted in the Studio.
 */
const SYNTHESIA_STOCK: [string, string][] = [
  ["anna_costume1_cameraA", "Anna"],
  ["bridget_costume1_cameraA", "Bridget"],
  ["isabella_costume1_cameraA", "Isabella"],
  ["jack_costume1_cameraA", "Jack"],
  ["james_costume1_cameraA", "James"],
  ["jonathan_costume1_cameraA", "Jonathan"],
  ["laura_costume1_cameraA", "Laura"],
  ["marcus_costume1_cameraA", "Marcus"],
  ["matthew_costume1_cameraA", "Matthew"],
  ["mia_costume1_cameraA", "Mia"],
  ["mike_costume1_cameraA", "Mike"],
  ["ruby_costume1_cameraA", "Ruby"],
  ["sonia_costume1_cameraA", "Sonia"],
  ["veronika_costume1_cameraA", "Veronika"],
  ["vincent_costume1_cameraA", "Vincent"],
  ["49dc8f46-8c08-45f1-8608-57069c173827", "Ada (Express-1)"],
  ["2f17a7d7-bba5-4cc8-9c4e-c9e91c81dad5", "Alex (Express-1)"],
  ["9fd70b49-1ab4-494e-9872-90d831ad31b7", "Julia (Express-1)"],
  ["0d2356ca-b688-419a-b08b-9264e5a6a94e", "Joshua (Express-1)"],
];

/** Synthesia's stock avatars as the platform lists them. */
export const SYNTHESIA_AVATARS: AiAvatar[] = SYNTHESIA_STOCK.map(([id, name]) => ({
  id,
  name,
  imageUrl: null,
  videoUrl: null,
  gender: null,
  defaultVoiceId: null,
  own: false,
}));
