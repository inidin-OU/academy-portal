import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  target: "node26",
  platform: "node",
  clean: true,
  // One file to copy and run: the SDK, the protocol and their dependencies are bundled in.
  noExternal: [/.*/],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
