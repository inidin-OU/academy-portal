"use client";

import { useEffect, useState } from "react";
import type { OrganisationPlanView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Fold } from "@/components/fold";
import { OrganisationContractCard } from "@/components/contracts";
import { OrgLabUsageCard } from "@/components/lab/lab-nodes";
import { OrgEnvironmentSettingsCard } from "@/components/lab/environment-composer";

/** How many of the catalogue's blocks the organisation allows (null: all), for the fold's line. */
function useAllowedBlocks(token: string) {
  const [state, setState] = useState<{ allowed: number | null; all: number } | null>(null);
  useEffect(() => {
    const envs = api.orgLabEnvironments(token);
    Promise.all([envs.catalog(), envs.settings()]).then(
      ([c, s]) => setState({ allowed: s.settings.blocks?.length ?? null, all: c.catalog.blocks.length }),
      () => setState(null),
    );
  }, [token]);
  return state;
}

/**
 * Admin → Plan, below the subscription: the contract, the lab nodes and the lab environments,
 * each folded with a line of where it stands. The content loads when a fold opens.
 */
export function PlanFolds({ token, view }: { token: string; view: OrganisationPlanView }) {
  const { t, number } = useI18n();
  const blocks = useAllowedBlocks(token);
  return (
    <>
      <Fold id="contract" title={t("admin.planParts.contract")} meta={t("admin.planParts.contractMeta")} lazy>
        <OrganisationContractCard />
      </Fold>
      <Fold
        id="lab"
        title={t("admin.planParts.lab")}
        meta={t("admin.planParts.labMeta", {
          used: number(view.usage.labPeakPlaces),
          limit: number(view.quotas.labPlaces ?? 0),
        })}
        lazy
      >
        <OrgLabUsageCard token={token} />
      </Fold>
      <Fold
        id="environments"
        title={t("admin.planParts.environments")}
        meta={
          blocks &&
          (blocks.allowed === null
            ? t("admin.planParts.blocksAll", { all: blocks.all })
            : t("admin.planParts.blocksSome", { allowed: blocks.allowed, all: blocks.all }))
        }
        lazy
      >
        <OrgEnvironmentSettingsCard token={token} />
      </Fold>
    </>
  );
}
