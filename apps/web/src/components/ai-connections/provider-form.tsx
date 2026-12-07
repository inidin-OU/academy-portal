"use client";

/** A provider's form: add or edit. Its state is in use-provider-form.ts, its parts in provider-form-parts.tsx. */
import { ErrorText } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { FormButtons, ModelLoad, ModelsFieldset, NameAndBudget, ProviderAccess } from "./provider-form-parts";
import { useProviderActions, useProviderFields, type ProviderFormProps } from "./use-provider-form";

export function ProviderForm(p: ProviderFormProps) {
  const { t } = useI18n();
  const { connection } = p;
  const f = useProviderFields(connection);
  const a = useProviderActions(p, f);
  const title = connection
    ? t("aiSetup.providers.editTitle", { name: connection.name })
    : t("aiSetup.providers.addTitle");
  return (
    <form
      onSubmit={a.submit}
      className="space-y-4"
      aria-label={title}
      data-testid={connection ? "ai-provider-edit" : "ai-provider-new"}
    >
      <ProviderAccess f={f} a={a} p={p} />
      <ModelLoad f={f} a={a} />
      <ModelsFieldset f={f} />
      <NameAndBudget f={f} />
      <FormButtons f={f} a={a} p={p} />
      <ErrorText error={a.error} />
    </form>
  );
}
