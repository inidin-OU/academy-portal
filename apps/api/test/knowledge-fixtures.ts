// The knowledge connector tests' shared fixture: the manifest of the test connector kind, which
// knowledge.test.ts and its parts connect with.

/** The manifest the test connector says hello with: a file share with a root and folders to browse. */
export const manifest = {
  id: "test.files",
  name: { en: "Test files" },
  version: "1.0.0",
  protocol: 1,
  publisher: "tests",
  contentTypes: ["document"],
  capabilities: { sync: true, browse: true, fetch: true },
  settings: [{ key: "root", type: "path", label: { en: "Root" }, required: true, scope: "local" }],
  sourceSettings: [{ key: "folder", type: "path", label: { en: "Folder" }, required: true, browse: true }],
};
