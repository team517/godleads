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
import { traduce } from "./web-i18n.mjs";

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

/* ── Web pública nueva (18-12-2026) ─────────────────────────────────────────────────────────────
   Diseño «Funnyleads rebranding»: una página HTML por pantalla (inicio, buscar leads, agentes IA,
   campañas, precios, formación, partners) + su motor (funny-runtime.js) + web.js, que las conecta
   con la aplicación. Vive en landing-src/web/ con un manifiesto (ruta, tamaño, SHA-256); el vídeo va
   en trozos .part-NN. Aquí se recompone en public/landing/web/ comprobando cada huella, y los
   <script src="web.js"> / funny-runtime.js de cada página reciben ?v=<huella> para que nadie se
   quede con una versión vieja en la caché de 30 días.
   Tras cambiar algo en landing-src/web/:  node scripts/build-landing.mjs --web-manifest */
const WEB_SRC = join(root, "landing-src", "web");
const WEB_OUT = join(root, "public", "landing", "web");
const WEB_PART = 1_400_000;

/* ── La web en inglés (28-12-2026) ─────────────────────────────────────────────────────────────────
   Cada página y script tiene su versión «en-…», generada aquí con los diccionarios de landing-src/web-en/
   (ver scripts/web-i18n.mjs): textos.json (español → inglés), por-archivo.json (excepciones de un archivo),
   rutas.json (dirección en español → en inglés) y archivos.json (página → su dirección). Si se añade o cambia un texto en español y no se traduce,
   --web-manifest falla y dice cuál falta. */
const EN_SRC = join(root, "landing-src", "web-en");
const EN_FILES = ["archivos.json", "por-archivo.json", "rutas.json", "textos.json"];
const EN_SCRIPTS = ["web.js", "crm-video.js"];
const esTraducible = (p) => p.endsWith(".html") || EN_SCRIPTS.includes(p);
const enJson = (f) => JSON.parse(readFileSync(join(EN_SRC, f), "utf-8"));
// Huella sin saltos de línea de Windows: git convierte \r\n→\n en scripts/ y la copia limpia de
// EasyPanel no coincidía con la del ordenador donde se generó el manifiesto (build roto, 30-12-2026).
const sinCR = (buf) => Buffer.from(buf.toString("utf-8").replace(/\r\n/g, "\n"), "utf-8");
const huellaEn = () => sha256(Buffer.concat([...EN_FILES.map((f) => sinCR(readFileSync(join(EN_SRC, f)))), sinCR(readFileSync(join(root, "scripts", "web-i18n.mjs")))]));

/** Versiones en inglés de una lista de archivos [{path, buf}] y los textos que faltan por traducir. */
export function webEnIngles(files) {
  const textos = enJson("textos.json"), propios = enJson("por-archivo.json"), rutas = enJson("rutas.json");
  const out = [], faltan = [];
  for (const f of files.filter((x) => esTraducible(x.path))) {
    const js = f.path.endsWith(".js");
    const r = traduce(f.buf.toString("utf-8"), js ? "js" : "html", { textos, propios: propios[f.path], rutas, conRutas: f.path === "web.js" });
    // crm-video.js lleva dentro React: sus mensajes internos ya están en inglés.
    faltan.push(...r.faltan.filter((k) => f.path !== "crm-video.js" || /[áéíóúñ¿¡€]/i.test(k)).map((k) => `${f.path}: ${k}`));
    let txt = r.out;
    if (!js) {
      txt = txt.replace('<html lang="es"', '<html lang="en"');
      for (const s of EN_SCRIPTS) txt = txt.replace(`<script src="${s}"></script>`, `<script src="en-${s}"></script>`);
    }
    out.push({ path: `en-${f.path}`, buf: Buffer.from(txt, "utf-8") });
  }
  return { files: out, faltan };
}

function walk(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1).split("\\").join("/"));
  }
  return out;
}

export function webManifest() {
  const files = [];
  const all = walk(WEB_SRC).filter((p) => p !== "manifest.json");
  // Un archivo entero y sus trozos .part-NN son lo mismo: se agrupan por su ruta.
  const paths = [...new Set(all.map((p) => p.replace(/\.part-\d+$/, "")))].sort();
  for (const path of paths) {
    const whole = join(WEB_SRC, path);
    let buf;
    try { buf = readFileSync(whole); } catch {
      buf = Buffer.concat(all.filter((p) => p.startsWith(`${path}.part-`)).sort().map((p) => readFileSync(join(WEB_SRC, p))));
    }
    const entry = { path, size: buf.length, sha256: sha256(buf) };
    if (buf.length > WEB_PART) {
      for (const p of all.filter((x) => x.startsWith(`${path}.part-`))) rmSync(join(WEB_SRC, p));
      const parts = Math.ceil(buf.length / WEB_PART);
      for (let i = 0; i < parts; i++) writeFileSync(join(WEB_SRC, `${path}.part-${String(i).padStart(2, "0")}`), buf.subarray(i * WEB_PART, (i + 1) * WEB_PART));
      rmSync(whole, { force: true });
      entry.parts = parts;
    }
    files.push(entry);
  }
  const { faltan } = webEnIngles(files.filter((f) => esTraducible(f.path)).map((f) => ({ path: f.path, buf: readFileSync(join(WEB_SRC, f.path)) })));
  if (faltan.length) throw new Error(`web: faltan ${faltan.length} textos en inglés (landing-src/web-en/textos.json):\n${faltan.join("\n")}`);
  writeFileSync(join(WEB_SRC, "manifest.json"), JSON.stringify({ name: "web", en: huellaEn(), files }, null, 2) + "\n");
  console.log(`web: manifiesto con ${files.length} archivos`);
}

export function assembleWeb() {
  const manifest = JSON.parse(readFileSync(join(WEB_SRC, "manifest.json"), "utf-8"));
  const out = [];
  for (const f of manifest.files) {
    if (f.path.includes("..") || f.path.startsWith("/")) throw new Error(`web: ruta no permitida ${f.path}`);
    const buf = f.parts
      ? Buffer.concat(Array.from({ length: f.parts }, (_, i) => readFileSync(join(WEB_SRC, `${f.path}.part-${String(i).padStart(2, "0")}`))))
      : readFileSync(join(WEB_SRC, f.path));
    if (buf.length !== f.size) throw new Error(`web: ${f.path} tamaño ${buf.length} ≠ ${f.size}`);
    if (sha256(buf) !== f.sha256) throw new Error(`web: ${f.path} la huella SHA-256 no coincide (¿falta --web-manifest?)`);
    out.push({ path: f.path, buf });
  }
  if (manifest.en !== huellaEn()) throw new Error("web: los textos en inglés han cambiado (¿falta --web-manifest?)");
  return { manifest, files: out };
}

function writeWeb() {
  const { manifest, files } = assembleWeb();
  const ver = (p) => (p.startsWith("en-") ? manifest.en.slice(0, 6) : "") + (manifest.files.find((f) => f.path === p.replace(/^en-/, ""))?.sha256 || "").slice(0, 12);
  const { files: enIngles } = webEnIngles(files);
  const rutas = enJson("rutas.json"), deArchivo = enJson("archivos.json");
  rmSync(WEB_OUT, { recursive: true, force: true });
  for (const f of [...files, ...enIngles]) {
    let buf = f.buf;
    if (f.path.endsWith(".html")) {
      // Las banderas del menú necesitan saber la dirección de esta página en cada idioma.
      const es = deArchivo[f.path.replace(/^en-/, "")];
      buf = Buffer.from(buf.toString("utf-8")
        .replace("<html ", `<html data-fl-es="${es}" data-fl-en="${rutas[es]}" `)
        .replace(/<script src="((?:en-)?(?:web|funny-runtime|crm-video)\.js)"><\/script>/g, (_, s) => `<script src="${s}?v=${ver(s)}"></script>`)
        .replace('<link rel="stylesheet" href="crm-video.css">', `<link rel="stylesheet" href="crm-video.css?v=${ver("crm-video.css")}">`), "utf-8");
    }
    const dest = join(WEB_OUT, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, buf);
  }
  console.log(`web: ${files.length} archivos montados (huellas verificadas) y ${enIngles.length} en inglés`);
}

const splitArg = process.argv.indexOf("--split");
const webArg = process.argv.indexOf("--web-manifest");
if (webArg >= 0) {
  webManifest();
  writeWeb();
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
    writeWeb();
}
