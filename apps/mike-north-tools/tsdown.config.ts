import { defineConfig, type UserConfig } from "tsdown";

const config: UserConfig = defineConfig({
  entry: {
    bin: "src/bin.ts",
    index: "src/index.ts",
    "generators/ts-monorepo-ci": "src/generators/ts-monorepo-ci.ts",
  },
  platform: "node",
  dts: true,
  // Nx generators read their templates and schema from disk, next to the
  // generator module.
  copy: [
    {
      from: "src/generators/ts-monorepo-ci",
      to: "dist/generators",
    },
  ],
});

export default config;
