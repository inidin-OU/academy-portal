import type { AiTemplateDetail, VideoProvider } from "@academy/contracts";

/** HeyGen template variables are objects by type; Synthesia takes plain values. */
export function templateVariables(provider: VideoProvider, detail: AiTemplateDetail, values: Record<string, string>) {
  const out: Record<string, unknown> = {};
  for (const v of detail.variables) {
    const value = values[v.name] ?? v.defaultValue ?? "";
    if (!value) continue;
    if (provider === "synthesia") out[v.name] = value;
    else {
      const properties =
        v.type === "image" || v.type === "video" || v.type === "audio"
          ? { url: value }
          : v.type === "character" || v.type === "avatar"
            ? { character_id: value, type: "avatar" }
            : v.type === "voice"
              ? { voice_id: value }
              : { content: value };
      out[v.name] = { name: v.name, type: v.type, properties };
    }
  }
  return out;
}
