import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // Next's `server-only` guard has no runtime in vitest — stub it so
      // server-only modules (e.g. lib/ai/checkpoint) can be unit-tested.
      "server-only": fileURLToPath(new URL("./lib/qa/__stubs__/server-only.ts", import.meta.url)),
    },
  },
  // Unit tests don't exercise CSS; an inline empty PostCSS config stops Vite
  // from loading the app's Tailwind/PostCSS pipeline during test runs.
  css: { postcss: {} },
  test: {
    environment: "node",
    exclude: ["lib/qa/website-reference-auth.integration.test.ts", "**/node_modules/**"],
    setupFiles: process.env.OMNIRA_FULL_WEB_SQL_TEMPLATE !== undefined ||
      process.env.OMNIRA_FULL_WEB_SQL_CONTAINER_ID !== undefined
      ? ['./scripts/full-web-sql-fixture.setup.ts'] : [],
    include: [
      'lib/calendar/**/*.test.{ts,tsx}',
      'lib/review-content/**/*.test.{ts,tsx}',
      'lib/local-text/**/*.test.ts',
      'lib/media/quality-fail-closed.test.ts',
      'lib/website-build/**/*.test.ts',
      'lib/social-launch/**/*.test.ts',
      'lib/social-connections/**/*.test.ts',
      'lib/project/lifecycle/**/*.test.ts',
      'lib/atlas/voice-capture.test.ts',
      'lib/atlas/conversation/**/*.test.ts',
      "lib/qa/**/*.test.ts",
      "lib/nav/**/*.test.ts",
      "lib/intelligence/**/*.test.ts",
      "lib/architecture-knowledge/**/*.test.ts",
      "lib/trading/**/*.test.ts",
      "components/platform/intelligence/**/*.test.ts",
      "components/platform/trading/**/*.test.ts",
    ],
  },
});
