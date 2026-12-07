"use client";
import type { OrganisationProfile } from "@academy/contracts";
import { OrgMinorsCard } from "@/components/age";
import { BrandingSettings } from "@/components/branding-settings";
import { Card } from "@/components/ui";
import { OrganisationAudienceCard } from "./audience-card";
import { OwnDomainPanel } from "./own-domain";
import { RegionCard } from "./region-card";
import { TimeZoneCard } from "./time-zone-card";

/** One of the profile's parts that save on their own (General, Portal look, Own domain, Minors); nothing for the others. */
export function OwnPart({ part, token, org }: { part: string; token: string; org: OrganisationProfile }) {
  if (part === "general") return <GeneralPart token={token} org={org} />;
  if (part === "branding") return <BrandingSettings token={token} />;
  if (part === "domain") return <OwnDomainPanel token={token} />;
  if (part !== "minors") return null;
  return (
    <Card>
      <OrgMinorsCard token={token} />
    </Card>
  );
}

/**
 * Admin → Organisation → Profile → General: what holds for the whole organisation, not only its public
 * page: whom it serves (ADR 0485), the country of its phone numbers (ADR 0514) and its time zone (ADR 0535).
 * Each card saves on its own.
 */
export function GeneralPart({ token, org }: { token: string; org: OrganisationProfile }) {
  return (
    <div className="space-y-6" data-testid="organisation-general">
      <OrganisationAudienceCard token={token} />
      <RegionCard token={token} org={org} />
      <TimeZoneCard token={token} />
    </div>
  );
}
