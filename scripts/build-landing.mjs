// Monta la landing exportada de Claude Design a partir de sus trozos.
//
// El archivo del propietario pesa ~10 MB y la subida a GitHub de un único objeto de ese tamaño
// se cortaba siempre desde esta conexión, así que vive en el repositorio partido en trozos de
// 1,5 MB (landing-src/*.part-NN). Aquí se vuelven a unir SIN tocar nada y se comprueba que el
// resultado es, byte a byte, el archivo original (tamaño + SHA-256). Si no coincide, la
// construcción falla: mejor no desplegar que desplegar una landing alterada.
//
// Se ejecuta solo antes de `npm run dev` y `npm run build` (predev / prebuild).
// Para cambiar la landing:  node scripts/build-landing.mjs --split "ruta/al/nuevo.html"
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(root, "landing-src");
const OUT = join(root, "public", "landing", "onepulso-landing.html");
const MANIFEST = join(SRC_DIR, "manifest.json");
const PART_SIZE = 1_500_000;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const partFiles = () => readdirSync(SRC_DIR).filter((f) => /\.part-\d+$/.test(f)).sort();

export function assembleLanding() {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf-8"));
  const whole = Buffer.concat(partFiles().map((f) => readFileSync(join(SRC_DIR, f))));
  if (whole.length !== manifest.size) throw new Error(`landing: tamaño ${whole.length} ≠ ${manifest.size} del original`);
  if (sha256(whole) !== manifest.sha256) throw new Error("landing: la huella SHA-256 no coincide con el archivo original");
  return { whole, manifest };
}

/* ── Landing de Funnyleads (10-11-2026) ─────────────────────────────────────────────────────────
   Diseño de Claude Design "Estilo landing page personalizado" → página Primary Landing (.dc.html) más su
   runtime (support.js, image-slot.js) y sus imágenes y vídeo. Vive en landing-src/funnyleads/ con un
   manifiesto (ruta, tamaño, SHA-256 de cada archivo); los que pasan de 1,4 MB van en trozos .part-NN
   (el vídeo de 10,9 MB y el mapa). Aquí se recompone en public/landing/funnyleads/ comprobando cada
   huella: si una no coincide, la construcción falla. */
const FL_SRC = join(root, "landing-src", "funnyleads");
const FL_OUT = join(root, "public", "landing", "funnyleads");

export function assembleFunnyleads() {
  const manifest = JSON.parse(readFileSync(join(FL_SRC, "manifest.json"), "utf-8"));
  const out = [];
  for (const f of manifest.files) {
    if (f.path.includes("..") || f.path.startsWith("/")) throw new Error(`funnyleads: ruta no permitida ${f.path}`);
    const buf = f.parts
      ? Buffer.concat(Array.from({ length: f.parts }, (_, i) => readFileSync(join(FL_SRC, `${f.path}.part-${String(i).padStart(2, "0")}`))))
      : readFileSync(join(FL_SRC, f.path));
    if (buf.length !== f.size) throw new Error(`funnyleads: ${f.path} tamaño ${buf.length} ≠ ${f.size}`);
    if (sha256(buf) !== f.sha256) throw new Error(`funnyleads: ${f.path} la huella SHA-256 no coincide con el original`);
    out.push({ path: f.path, buf });
  }
  return { manifest, files: out };
}

function writeFunnyleads() {
  const { files } = assembleFunnyleads();
  rmSync(FL_OUT, { recursive: true, force: true });
  for (const f of files) {
    const dest = join(FL_OUT, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, f.buf);
  }
  console.log(`funnyleads: ${files.length} archivos montados (huellas verificadas)`);
}

/* ── Importar una exportación autocontenida (01-12-2026) ────────────────────────────────────────
   El diseño nuevo llega como UN .html de ~26 MB con las imágenes y el vídeo incrustados en base64.
   Se guarda así: cada recurso incrustado pasa a assets/media/<huella>.<ext> (los repetidos, una vez) y
   el HTML queda idéntico salvo esas rutas. Los archivos de más de partSize van en trozos .part-NN.
   Uso:  node scripts/build-landing.mjs --funnyleads "ruta/al/funnyleads-landing.html" */
const MIME_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "video/mp4": "mp4", "video/webm": "webm", "font/woff2": "woff2", "font/woff": "woff" };

export function importFunnyleads(source) {
  const partSize = 1_400_000;
  const html = readFileSync(source, "utf-8");
  const media = new Map();
  const out = html.replace(/data:([a-z0-9.+\/-]+);base64,([A-Za-z0-9+/=]+)/gi, (whole, mime, data) => {
    const ext = MIME_EXT[mime.toLowerCase()];
    if (!ext || data.length < 2000) return whole; // iconos diminutos: se quedan dentro
    const buf = Buffer.from(data, "base64");
    const path = `assets/media/${sha256(buf).slice(0, 16)}.${ext}`;
    media.set(path, buf);
    return path;
  });
  rmSync(FL_SRC, { recursive: true, force: true });
  const files = [{ path: "index.html", buf: Buffer.from(out, "utf-8") }, ...[...media].map(([path, buf]) => ({ path, buf }))];
  const manifestFiles = [];
  for (const f of files) {
    const dest = join(FL_SRC, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    const entry = { path: f.path, size: f.buf.length, sha256: sha256(f.buf) };
    if (f.buf.length > partSize) {
      const parts = Math.ceil(f.buf.length / partSize);
      for (let i = 0; i < parts; i++) writeFileSync(`${dest}.part-${String(i).padStart(2, "0")}`, f.buf.subarray(i * partSize, (i + 1) * partSize));
      entry.parts = parts;
    } else {
      writeFileSync(dest, f.buf);
    }
    manifestFiles.push(entry);
  }
  const manifest = { name: "funnyleads", source: `Claude Design · exportación autocontenida (${new Date().toISOString().slice(0, 10)})`, partSize, files: manifestFiles };
  writeFileSync(join(FL_SRC, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`funnyleads: ${files.length} archivos importados (${media.size} recursos sacados del HTML)`);
}

const importArg = process.argv.indexOf("--funnyleads");
const splitArg = process.argv.indexOf("--split");
if (importArg >= 0) {
  const source = process.argv[importArg + 1];
  if (!source) throw new Error("uso: node scripts/build-landing.mjs --funnyleads <archivo.html>");
  importFunnyleads(source);
  writeFunnyleads();
} else if (splitArg >= 0) {
  const source = process.argv[splitArg + 1];
  if (!source) throw new Error("uso: node scripts/build-landing.mjs --split <archivo.html>");
  const buf = readFileSync(source);
  for (const f of partFiles()) rmSync(join(SRC_DIR, f));
  mkdirSync(SRC_DIR, { recursive: true });
  let n = 0;
  for (let off = 0; off < buf.length; off += PART_SIZE, n++) {
    writeFileSync(join(SRC_DIR, `onepulso-landing.html.part-${String(n).padStart(2, "0")}`), buf.subarray(off, off + PART_SIZE));
  }
  writeFileSync(MANIFEST, JSON.stringify({ size: buf.length, sha256: sha256(buf), parts: n }, null, 2) + "\n");
  console.log(`landing: ${n} trozos, ${buf.length} bytes`);
} else if (process.argv[1] && process.argv[1].endsWith("build-landing.mjs")) {
  const { whole } = assembleLanding();
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, whole);
  console.log(`landing: montada (${whole.length} bytes, huella verificada)`);
  writeFunnyleads();
}
