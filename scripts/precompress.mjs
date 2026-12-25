// Deja junto a cada archivo de texto de dist/ su copia ya comprimida al máximo (.gz). nginx la sirve tal
// cual (gzip_static): baja menos que comprimiendo al vuelo con el nivel 1 y no gasta procesador.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";

const TEXT = new Set([".js", ".css", ".html", ".svg", ".json", ".xml", ".txt"]);
let files = 0, before = 0, after = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!TEXT.has(extname(name))) continue;
    const raw = readFileSync(path);
    if (raw.length < 1024) continue;
    const gz = gzipSync(raw, { level: 9 });
    if (gz.length >= raw.length) continue;
    writeFileSync(`${path}.gz`, gz);
    files++; before += raw.length; after += gz.length;
  }
};
walk(process.argv[2] || "dist");
console.log(`precompress: ${files} archivos, ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB`);
