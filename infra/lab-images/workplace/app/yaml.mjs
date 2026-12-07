/*
 * The YAML parser (yaml 2.9.1, pinned in package-lock.json). The tests outside the image name the copy
 * in the portal's own install with WORKPLACE_YAML_MODULE; in the image it is the package next to the app.
 */
export const yaml = await import(process.env.WORKPLACE_YAML_MODULE || "yaml");
