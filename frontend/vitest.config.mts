import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Пробите на сайта: jsdom за компонентите, „@/“ сочи към src/.
// „server-only“ в пробите е празен модул (в Next.js той пази кода само за сървъра).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./vitest.setup.ts"],
    restoreMocks: true,
  },
});
