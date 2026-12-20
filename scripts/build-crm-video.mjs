// Empaqueta el vídeo del CRM de la web (src/components/crm/CrmFilm.tsx) para la web pública.
// Salida: landing-src/web/crm-video.js y crm-video.css. Después: node scripts/build-landing.mjs --web-manifest
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  entryPoints: [join(root, "landing-src", "crm-video", "entry.tsx")],
  outfile: join(root, "landing-src", "web", "crm-video.js"),
  bundle: true, minify: true, format: "iife", target: ["es2019"], jsx: "automatic",
  tsconfig: join(root, "tsconfig.app.json"),
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none", logLevel: "info",
});
