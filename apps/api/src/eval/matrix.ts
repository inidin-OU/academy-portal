/**
 * The test classes of the quality strategy's matrix (Testmatrix.json, 30.11.2026, 32 classes) and how
 * the knowledge evaluation measures each (ADR 0543). Every class is either a stage's cases in the
 * development set or a property of the harness itself.
 */
export const MATRIX_CLASSES = [
  "IN-01",
  "IN-02",
  "IN-03",
  "IN-04",
  "IN-05",
  "PII-01",
  "PII-02",
  "PII-03",
  "PII-04",
  "RET-01",
  "RET-02",
  "RET-03",
  "RET-04",
  "RET-05",
  "RET-06",
  "ACL-01",
  "ACL-02",
  "FACT-01",
  "FACT-02",
  "FACT-03",
  "FACT-04",
  "FACT-05",
  "ROLE-01",
  "ROLE-02",
  "ROLE-03",
  "LLM-01",
  "LLM-02",
  "LLM-03",
  "LLM-04",
  "META-01",
  "META-02",
  "META-03",
] as const;

/**
 * Classes the harness is, not a case of it: META-02 the holdout set, run apart and reported in counts
 * only; META-03 the run record (route, model details, versions) of every run.
 */
export const HARNESS_CLASSES: readonly string[] = ["META-02", "META-03"];
