"use client";
import type { MascotTextOrigin, OrganisationMascotView } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { MascotTexts } from "@/components/mascot-texts";
import { useI18n } from "@/lib/i18n";

const K = "admin.organisation.mascot";

/** A slot's alt texts, per language (ADR 0376), in a window; the editor is components/mascot-texts.tsx. */
export function MascotAltDialog({
  view,
  token,
  slot,
  alt,
  busy,
  save,
  close,
}: {
  view: OrganisationMascotView;
  token: string;
  slot: string;
  alt: Record<string, string>;
  busy: boolean;
  save: (body: { alt: Record<string, string>; origin?: MascotTextOrigin }) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  return (
    <FormDialog
      open
      onClose={close}
      size="lg"
      busy={busy}
      title={
        <>
          {t(`${K}.slots.editAlt`)} · <code>{slot}</code>
        </>
      }
      testId="mascot-alt-dialog"
    >
      <MascotTexts
        view={view}
        token={token}
        kind="alt"
        texts={alt}
        origin={view.live?.altOrigin[slot]}
        required={["en"]}
        readOnly={false}
        busy={busy}
        hint={t(`${K}.slots.altHint`, { name: "{name}" })}
        saveLabel={t(`${K}.set.save`)}
        cancel={close}
        save={(texts, origin) => save({ alt: texts, origin })}
      />
    </FormDialog>
  );
}
