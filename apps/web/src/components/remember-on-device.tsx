"use client";

import { REMEMBER_DAYS, useRemembered, type DeviceGroup } from "@/lib/device-storage";
import { useI18n } from "@/lib/i18n";

/**
 * "Remember on this device" next to a setting (ADR 0314): unticked, the choice holds for this
 * session only; ticked, for REMEMBER_DAYS on this device, until "Forget".
 */
export function RememberOnDevice({ group, className = "" }: { group: DeviceGroup; className?: string }) {
  const { t, date } = useI18n();
  const [until, setRemembered] = useRemembered(group);
  if (until) {
    return (
      <p className={`flex flex-wrap items-center gap-x-2 ${className}`} data-testid={`remembered-${group}`}>
        <span>{t("common.deviceStorage.rememberedUntil", { date: date(new Date(until).toISOString()) })}</span>
        <button
          type="button"
          onClick={() => setRemembered(false)}
          className="font-medium underline underline-offset-2 hover:no-underline"
        >
          {t("common.deviceStorage.forget")}
        </button>
      </p>
    );
  }
  return (
    <label className={`flex items-center gap-2 ${className}`}>
      <input
        type="checkbox"
        checked={false}
        onChange={(e) => setRemembered(e.target.checked)}
        data-testid={`remember-${group}`}
      />
      {t("common.deviceStorage.remember", { days: REMEMBER_DAYS })}
    </label>
  );
}
