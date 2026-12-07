import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  target: "node26",
  platform: "node",
  clean: true,
  // One file to copy and run on a relay node: the protocol and its dependencies are bundled in.
  noExternal: [/.*/],
  // ws loads these when they are installed, and works without them.
  external: ["bufferutil", "utf-8-validate"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
