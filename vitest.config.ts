import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      // Las funciones del servidor (Deno) importan con "npm:"; en las pruebas se usa el paquete normal.
      { find: /^npm:@supabase\/supabase-js@.*$/, replacement: "@supabase/supabase-js" },
    ],
  },
});
