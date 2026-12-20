import { defineConfig, type UserConfig } from "tsdown";

const config: UserConfig = defineConfig({
  entry: ["src/bin.ts"],
  platform: "node",
  dts: false,
});

export default config;
