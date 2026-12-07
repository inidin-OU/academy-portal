import { ConnectorManifest, type ConnectorCatalogEntry } from "@academy/contracts";
import confluence from "@academy/connector-confluence/manifest.json" with { type: "json" };
import fileshare from "@academy/connector-fileshare/manifest.json" with { type: "json" };
import gdrive from "@academy/connector-gdrive/manifest.json" with { type: "json" };
import s3 from "@academy/connector-s3/manifest.json" with { type: "json" };
import sharepoint from "@academy/connector-sharepoint/manifest.json" with { type: "json" };

/**
 * Connector kinds bundled with the portal (connectors/*): administrators see what each needs
 * before installing it, and `hostable` ones the portal's connector host can run itself. Any other
 * connector speaking the protocol can be connected too; it then describes itself on connecting.
 */
export const CATALOG: ConnectorCatalogEntry[] = [
  // File servers are inside the organisation's network: the connector runs there.
  { manifest: ConnectorManifest.parse(fileshare), hostable: false, image: "academy-connector-fileshare" },
  // Cloud sources: the portal's connector host can run these, or the organisation does.
  { manifest: ConnectorManifest.parse(sharepoint), hostable: true, image: "academy-connector-sharepoint" },
  { manifest: ConnectorManifest.parse(s3), hostable: true, image: "academy-connector-s3" },
  { manifest: ConnectorManifest.parse(gdrive), hostable: true, image: "academy-connector-gdrive" },
  // Confluence Cloud from the portal; Data Center usually runs inside the organisation.
  { manifest: ConnectorManifest.parse(confluence), hostable: true, image: "academy-connector-confluence" },
];
