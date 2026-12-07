"use client";

import { useState } from "react";
import { embedProviders, type VoiceNoticeVendor } from "@academy/contracts";
import { Button, Card } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { EMBED_PROVIDERS } from "@/lib/embed";
import { useI18n } from "@/lib/i18n";
import { setEmbedAllowed, usePrivacyChoices, vendorList } from "@/lib/privacy-choices";
import { PrivacyLinks } from "@/components/privacy-links";
import { DEVICE_GROUPS, REMEMBER_DAYS, forgetAll, useRemembered, type DeviceGroup } from "@/lib/device-storage";

/**
 * Account → Data: my choices about third parties in the browser (ADR 0292). Video players I always
 * allow, each withdrawn with one click (as easy as giving it, GDPR Art. 7(3)), and the speech
 * providers whose notice I saw. What the portal keeps on this device is named too, with the
 * choices it remembers here only when asked (ADR 0314) and one "Forget on this device".
 */
export function PrivacyChoicesCard() {
  const i18n = useI18n();
  const { t, date } = i18n;
  const { session } = useAuth();
  const choices = usePrivacyChoices();
  const [busy, setBusy] = useState(false);
  if (!session || !choices) return null;
  const token = session.token;
  const allowed = embedProviders.filter((p) => choices.embeds[p]);
  const seen = Object.keys(choices.voiceNotices) as VoiceNoticeVendor[];
  return (
    <Card className="space-y-3" data-testid="privacy-choices">
      <div>
        <h2 className="font-semibold">{t("account.privacyChoices.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("account.privacyChoices.hint")}</p>
      </div>
      {allowed.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("account.privacyChoices.noEmbeds")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {allowed.map((p) => (
            <li key={p} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {t("account.privacyChoices.embedAllowed", {
                  provider: EMBED_PROVIDERS[p].name,
                  date: date(choices.embeds[p]!),
                })}
              </span>
              <Button
                variant="secondary"
                disabled={busy}
                data-testid={`withdraw-${p}`}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await setEmbedAllowed(token, p, false);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("account.privacyChoices.withdraw")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {seen.length > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t("account.privacyChoices.voiceSeen", { providers: vendorList(i18n, seen) })}
        </p>
      )}
      <DeviceChoices />
      <PrivacyLinks purpose="choices" className="text-xs text-slate-500" />
    </Card>
  );
}

/** One group of choices kept in the browser: for this session, or remembered here until a date. */
function DeviceGroupRow({ group }: { group: DeviceGroup }) {
  const { t, date } = useI18n();
  const [until, setRemembered] = useRemembered(group);
  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{t(`account.privacyChoices.deviceGroups.${group}`)}</span>
        <span className="block text-xs text-slate-500">
          {until
            ? t("common.deviceStorage.rememberedUntil", { date: date(new Date(until).toISOString()) })
            : t("account.privacyChoices.sessionOnly")}
        </span>
      </span>
      <Button variant="secondary" data-testid={`device-${group}`} onClick={() => setRemembered(!until)}>
        {until ? t("common.deviceStorage.forget") : t("common.deviceStorage.remember", { days: REMEMBER_DAYS })}
      </Button>
    </li>
  );
}

/** What the portal keeps on this device (ADR 0314), and one button that forgets the choices here. */
function DeviceChoices() {
  const { t } = useI18n();
  const [forgotten, setForgotten] = useState(false);
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <h3 className="text-sm font-semibold">{t("account.privacyChoices.deviceTitle")}</h3>
      <p className="text-xs text-slate-500">{t("account.privacyChoices.device", { days: REMEMBER_DAYS })}</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {DEVICE_GROUPS.map((g) => (
          <DeviceGroupRow key={g} group={g} />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          data-testid="device-forget-all"
          onClick={() => {
            forgetAll();
            setForgotten(true);
          }}
        >
          {t("account.privacyChoices.forgetAll")}
        </Button>
        {forgotten && (
          <span className="text-xs text-slate-500" role="status">
            {t("account.privacyChoices.forgotten")}
          </span>
        )}
      </div>
    </div>
  );
}
