import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig(({ command, mode }) => {
  // Server-only variables (SUPABASE_SERVICE_ROLE_KEY, OTP_HASH_SECRET, RESEND_API_KEY, ...) are read via
  // process.env inside server functions. Vite only exposes VITE_* to import.meta.env, so make the rest of
  // .env available to the dev server process too. Real environment variables always win.
  if (command === "serve") {
    const fileEnv = loadEnv(mode, process.cwd(), "");
    for (const [key, value] of Object.entries(fileEnv)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }

  return {
    resolve: {
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    plugins: [
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        // Route TanStack Start's server entry through src/server.ts (our SSR error wrapper).
        server: { entry: "server" },
        // Fail the build if client code reaches into server-only modules.
        importProtection: {
          behavior: "error",
          client: {
            files: ["**/server/**", "**/*.server.*"],
            specifiers: ["server-only"],
          },
        },
      }),
      // No preset is forced: Nitro auto-selects Vercel on Vercel builds and Node elsewhere.
      // Override with NITRO_PRESET=... if you deploy somewhere else.
      ...(command === "build" ? [nitro()] : []),
      viteReact(),
    ],
  };
});
