/** A generator's name as it goes into a file: letters, digits, spaces and . , _ : / ( ) [ ] + # - only, at most 100. */
export const generatorName = (s: string): string =>
  s
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} .,_:/()[\]+#-]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 100);

let product = "Academy";
/**
 * The name files are labelled and signed with (the XMP creator tool, the manifest's claim generator):
 * the operator's product name (ADR 0500), as a generator's name goes into a file. "Academy" until set;
 * without an argument it only answers the name.
 */
export const contentCredentialsProduct = (name?: string | null): string => {
  if (name !== undefined) product = generatorName(name ?? "") || "Academy";
  return product;
};
