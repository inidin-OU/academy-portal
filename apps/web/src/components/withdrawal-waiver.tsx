"use client";

import type { WithdrawalWaiver } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * The buyer's waiver before paying an organisation (ADR 0254), required for the purchase: for a
 * course that access starts at once and the right of withdrawal ends with it; for a service that
 * it starts within the withdrawal period. The confirmation email repeats it.
 */
export function WithdrawalWaiverBox({
  kind,
  checked,
  onChange,
}: {
  kind: WithdrawalWaiver;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <label className="flex items-start gap-2 text-left text-sm text-slate-600 dark:text-slate-300">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        data-testid="withdrawal-waiver"
      />
      <span>{t(`catalog.waiver.${kind}`)}</span>
    </label>
  );
}

/** What the buyer ticked for digital content: the waiver (or, with two boxes, the express consent) and the acknowledgement. */
export interface ContentWaiver {
  waiver: boolean;
  acknowledged: boolean;
}
export const NO_CONTENT_WAIVER: ContentWaiver = { waiver: false, acknowledged: false };

/** Whether the buyer may go on: the single box, or both of the two boxes. */
export const contentWaiverGiven = (twoStep: boolean, v: ContentWaiver) => v.waiver && (!twoStep || v.acknowledged);

/**
 * Two separate boxes before buying digital content (ADR 0285), never ticked in advance and apart
 * from accepting terms: the express consent that the seller begins supplying it before the 14-day
 * withdrawal period ends, and the acknowledgement that the right of withdrawal is lost once supply
 * begins. Both are needed; the confirmation email quotes both word for word with the time.
 */
export function WithdrawalConfirmationBoxes({
  seller,
  value,
  onChange,
}: {
  seller: string;
  value: ContentWaiver;
  onChange: (v: ContentWaiver) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className="space-y-2 text-left text-sm text-slate-600 dark:text-slate-300"
      data-testid="withdrawal-confirmations"
    >
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={value.waiver}
          onChange={(e) => onChange({ ...value, waiver: e.target.checked })}
          data-testid="withdrawal-consent"
        />
        <span>{t("catalog.waiver.consent", { seller })}</span>
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={value.acknowledged}
          onChange={(e) => onChange({ ...value, acknowledged: e.target.checked })}
          data-testid="withdrawal-acknowledge"
        />
        <span>{t("catalog.waiver.acknowledge")}</span>
      </label>
    </div>
  );
}

/** Before buying digital content: the two boxes where they apply (ADR 0285), else the single waiver box (ADR 0254). */
export function ContentWaiverBoxes({
  twoStep,
  seller,
  value,
  onChange,
}: {
  twoStep: boolean;
  seller: string;
  value: ContentWaiver;
  onChange: (v: ContentWaiver) => void;
}) {
  return twoStep ? (
    <WithdrawalConfirmationBoxes seller={seller} value={value} onChange={onChange} />
  ) : (
    <WithdrawalWaiverBox kind="content" checked={value.waiver} onChange={(waiver) => onChange({ ...value, waiver })} />
  );
}
