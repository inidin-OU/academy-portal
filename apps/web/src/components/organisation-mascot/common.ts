/** What the mascot page's parts share: the key of their texts and the props of the slot and speech parts. */
import type { OrganisationMascotView } from "@academy/contracts";

/** The key under which the mascot page's texts stand. */
export const K = "admin.organisation.mascot";

/** Runs a change with the page's busy flag and notices; a view it returns replaces the shown one. */
export type Act = (run: () => Promise<OrganisationMascotView | void>, done?: string) => Promise<void>;

/** What the slot and speech parts get from the page. */
export interface PartProps {
  view: OrganisationMascotView;
  token: string;
  lang: string;
  edit: boolean;
  adds: boolean;
  rights: boolean;
  busy: boolean;
  act: Act;
  reload: () => Promise<void>;
}
