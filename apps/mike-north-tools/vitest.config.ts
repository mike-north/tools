import { defineConfig, type ViteUserConfig } from "vitest/config";

const config: ViteUserConfig = defineConfig({
  resolve: { conditions: ["@mike-north-tools/source"] },
  ssr: { resolve: { conditions: ["@mike-north-tools/source"] } },
});

export default config;
