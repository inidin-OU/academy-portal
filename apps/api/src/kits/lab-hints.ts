import type { LabLanguage } from "@academy/contracts";

/**
 * What the course factory's writer must know of a lab language beyond its name, so its examples run
 * as given in the lab's sandbox. Only where the language's lab differs from what a writer assumes.
 */
const HINTS: Partial<Record<LabLanguage, string>> = {
  // ADR 0521: GnuCOBOL 3.2, cobc -x in its default fixed format, copybooks from the project's folder.
  cobol:
    "The lab compiles COBOL with GnuCOBOL 3.2 (cobc -x, its default dialect) and runs the program: write the fixed source format (sequence area columns 1-6 blank, indicator in column 7, code from column 8 up to 72) unless a program starts with >>SOURCE FORMAT FREE; every program has IDENTIFICATION DIVISION and PROGRAM-ID; copybooks are files beside the program (COPY NAME finds NAME.cpy); files a program reads or writes are in its own folder; standard input is read with ACCEPT, output written with DISPLAY.",
};

/** The writer's note for a lab language, or "" for one without. */
export const labWritingHint = (language: LabLanguage): string => HINTS[language] ?? "";
