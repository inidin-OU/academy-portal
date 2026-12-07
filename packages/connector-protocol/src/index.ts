// The connector protocol: how a connector (the connection point to one kind of data source) and
// the portal talk. Connectors run at the customer or on the portal's own host; both speak this.
// Kept free of portal code so connectors in this repository and elsewhere can use it.
export * from "./manifest";
export * from "./settings";
export * from "./documents";
export * from "./content";
export * from "./channel";
export * from "./errors";
export * from "./people-columns";
