"use client";

import { useRef, type ReactNode } from "react";
import { backgroundPresets, presetSwatch, type CameraBackground } from "@/lib/camera-background";
import { useI18n } from "@/lib/i18n";

const same = (a: CameraBackground, b: CameraBackground) =>
  a.kind === b.kind &&
  (a.kind !== "blur" || a.strength === (b as typeof a).strength) &&
  (a.kind !== "preset" || a.id === (b as typeof a).id);

/**
 * Choosing what is behind the person on camera: nothing changed, blurred (light or strong), a
 * ready-made background or one's own picture (the recorder shows the result in its preview).
 */
export function CameraBackgroundPicker({
  value,
  customImage,
  onChange,
  onPickImage,
  light = false,
}: {
  value: CameraBackground;
  /** One's own picture, if one was chosen before (data URL). */
  customImage: string | null;
  onChange: (bg: CameraBackground) => void;
  onPickImage: (file: File) => void;
  /** On a light surface (the live room) instead of the recorder's dark panel. */
  light?: boolean;
}) {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);

  const tile = (bg: CameraBackground, label: string, face: ReactNode, onClick = () => onChange(bg)) => (
    <button
      type="button"
      role="radio"
      aria-checked={same(value, bg)}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`relative grid aspect-video place-items-center overflow-hidden rounded-md border-2 text-[11px] font-medium ${light ? "bg-[#eef3fa] text-[#142c50]" : "bg-slate-800"} ${
        same(value, bg)
          ? "border-teal-400"
          : light
            ? "border-transparent hover:border-[#b9cbe6]"
            : "border-transparent hover:border-slate-500"
      }`}
    >
      {face}
    </button>
  );

  return (
    <div className="space-y-1.5">
      <p className={`text-xs font-semibold ${light ? "text-[#5b6b84]" : "text-slate-300"}`}>
        {t("studio.recorder.background.title")}
      </p>
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={t("studio.recorder.background.title")}>
        {tile(
          { kind: "none" },
          t("studio.recorder.background.none"),
          <span>{t("studio.recorder.background.none")}</span>,
        )}
        {tile(
          { kind: "blur", strength: "light" },
          t("studio.recorder.background.blurLight"),
          <span className="text-center leading-tight">{t("studio.recorder.background.blurLight")}</span>,
        )}
        {tile(
          { kind: "blur", strength: "strong" },
          t("studio.recorder.background.blurStrong"),
          <span className="text-center leading-tight">{t("studio.recorder.background.blurStrong")}</span>,
        )}
        {tile(
          { kind: "image", dataUrl: customImage ?? "" },
          customImage ? t("studio.recorder.background.ownImage") : t("studio.recorder.background.pickImage"),
          customImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={customImage} alt="" className="absolute inset-0 size-full object-cover" />
          ) : (
            <span className="text-center leading-tight">{t("studio.recorder.background.pickImage")}</span>
          ),
          () => (customImage ? onChange({ kind: "image", dataUrl: customImage }) : file.current?.click()),
        )}
        {backgroundPresets.map((id) => (
          <span key={id} className="contents">
            {tile(
              { kind: "preset", id },
              t(`studio.recorder.background.presets.${id}`),
              <span className="absolute inset-0" style={{ background: presetSwatch[id] }} />,
            )}
          </span>
        ))}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPickImage(f);
        }}
      />
      {customImage && (
        <button
          type="button"
          className={`text-xs hover:underline ${light ? "text-[#5b6b84]" : "text-slate-400"}`}
          onClick={() => file.current?.click()}
        >
          {t("studio.recorder.background.otherImage")}
        </button>
      )}
      <p className={`text-xs ${light ? "text-[#5b6b84]" : "text-slate-400"}`}>{t("studio.recorder.background.hint")}</p>
    </div>
  );
}
