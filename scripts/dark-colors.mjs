#!/usr/bin/env node
/* Modo noche de los colores escritos dentro de los componentes (20-12-2026).
 *
 * Muchas pantallas se calcaron del diseño con colores fijos dentro del código: en `style={{ … }}`
 * («#71717A») y en clases de Tailwind («bg-[#F1EEFF]», «text-gray-900»). Con el panel en oscuro
 * se quedaban en claro. Este script los prepara para la noche, sin cambiar nada del modo día:
 *
 *   node scripts/dark-colors.mjs --apply <archivos…>   convierte esos archivos (una vez)
 *   node scripts/dark-colors.mjs                       regenera src/styles/dark-inline.css
 *   node scripts/dark-colors.mjs --refresh <archivos…> recalcula los dark: que puso, si cambian las reglas
 *   node scripts/dark-colors.mjs --check               falla si dark-inline.css no está al día (lo usa el test)
 *
 *  - style={{ color: "#71717A" }}  →  style={{ color: "var(--dk-f-71717a)" }}
 *    y dark-inline.css define --dk-f-71717a con el mismo color de día y su versión de noche.
 *    La letra del medio es el uso: f texto, b fondo, l borde, s sombra, i texto sobre botón invertido.
 *  - className="bg-[#F1EEFF] text-gray-900"  →  se le añade «dark:bg-[#…] dark:text-[#…]».
 *    Si la clase ya tiene su propio dark: para esa misma propiedad, se respeta.
 *
 * Los colores de noche salen de las mismas reglas que las hojas de estilo (postcss-auto-dark.js).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "tailwindcss/colors.js";
import { parseColor, fg, bg, border, shadow } from "../postcss-auto-dark.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/styles/dark-inline.css");
const ROLE_FN = { f: fg, b: bg, l: border, s: shadow, i: fg };

const HEX = "#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\\b";
const RGBA = "rgba?\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+\\s*(?:,\\s*[\\d.]+\\s*)?\\)";
const COLOR = new RegExp(`${HEX}|${RGBA}`, "g");

function key(c) {
  const [r, g, b, a] = parseColor(c);
  const h = [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  return a < 1 ? `${h}${Math.round(a * 255).toString(16).padStart(2, "0")}` : h;
}

const isNearBlack = (c) => {
  const [r, g, b, a] = parseColor(c);
  return a === 1 && Math.max(r, g, b) - Math.min(r, g, b) < 12 && (Math.max(r, g, b) + Math.min(r, g, b)) / 510 < 0.3;
};
const isWhite = (c) => {
  const [r, g, b] = parseColor(c);
  return Math.min(r, g, b) >= 247;
};

function roleForStyleKey(k) {
  if (/^(color|caretColor|accentColor|WebkitTextFillColor|textDecorationColor|fill|stroke)$/.test(k)) return "f";
  if (/^background/.test(k)) return "b";
  if (/^(border|outline|columnRule)/.test(k)) return "l";
  if (/^(boxShadow|textShadow)$/.test(k)) return "s";
  return null;
}

/* ── 1. style={{ … }} ─────────────────────────────────────────────────────── */

/** Devuelve [inicio, fin) de cada objeto de estilo: style={{…}} y objetos tipados CSSProperties. */
function styleRegions(src) {
  const out = [];
  const starts = [];
  for (const m of src.matchAll(/style=\{\{/g)) starts.push(m.index + m[0].length - 1);
  for (const m of src.matchAll(/CSSProperties(?:>|\s*\})?\s*=\s*\{/g)) starts.push(m.index + m[0].length - 1);
  for (const open of starts) {
    let depth = 0, i = open, q = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (q) { if (ch === "\\") { i++; continue; } if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'" || ch === "`") { q = ch; continue; }
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) break; }
    }
    out.push([open, i + 1]);
  }
  return out;
}

function convertStyleRegion(text) {
  // Recorre el objeto: la clave vigente es la última «clave:» que va tras «{» o «,».
  let out = "", i = 0, curKey = null;
  const regionInverted = (() => {
    const m = text.match(/background(?:Color)?\s*:\s*["'`]([^"'`]*)["'`]/);
    return !!(m && (m[1].match(COLOR) || []).some(isNearBlack));
  })();
  while (i < text.length) {
    const ch = text[i];
    const km = /^([{,]\s*)(["']?)([A-Za-z]+)\2\s*:/.exec(text.slice(i, i + 60));
    if (km) { curKey = km[3]; out += km[0]; i += km[0].length; continue; }
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) { if (text[j] === "\\") j++; j++; }
      let lit = text.slice(i, j + 1);
      const role = curKey && roleForStyleKey(curKey);
      if (role && !lit.includes("var(--dk-")) {
        lit = lit.replace(COLOR, (c) => {
          const r = role === "f" && regionInverted && isWhite(c) ? "i" : role;
          return `var(--dk-${r}-${key(c)})`;
        });
      }
      out += lit; i = j + 1; continue;
    }
    out += ch; i++;
  }
  return out;
}

/* ── 2. clases de Tailwind ────────────────────────────────────────────────── */

const PALETTE = {};
for (const name of ["white", "black"]) PALETTE[name] = colors[name];
for (const fam of ["gray", "slate", "zinc", "neutral", "stone", "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose"]) for (const [k, v] of Object.entries(colors[fam])) PALETTE[`${fam}-${k}`] = v;

const UTIL_ROLE = { bg: "b", from: "b", via: "b", to: "b", text: "f", fill: "f", stroke: "f", border: "l", "border-t": "l", "border-b": "l", "border-l": "l", "border-r": "l", "border-x": "l", "border-y": "l", ring: "l", divide: "l", outline: "l", placeholder: "f", decoration: "f" };
const UTILS = Object.keys(UTIL_ROLE).sort((a, b) => b.length - a.length).join("|");
const PAL = Object.keys(PALETTE).sort((a, b) => b.length - a.length).join("|");
const TOKEN = new RegExp(`(?<![\\w:-])((?:[a-z0-9-]+:)*)(${UTILS})-(\\[(?:${HEX})\\]|(?:${PAL})\\b)(\\/\\d+)?(?![\\w\\[-])`, "g");

function darkFor(role, color, alpha) {
  let [r, g, b, a] = parseColor(color);
  if (alpha) a = Number(alpha.slice(1)) / 100;
  const ctx = {};
  const fn = ROLE_FN[role];
  const v = role === "i" ? fn([r, g, b, a], { inverted: true }) : fn([r, g, b, a], ctx);
  return v;
}

function convertClassLiteral(lit) {
  const hasBlackBg = [...lit.matchAll(TOKEN)].some((m) => !m[1] && m[2] === "bg" && !m[4] && isNearBlack(m[3].startsWith("[") ? m[3].slice(1, -1) : PALETTE[m[3]]));
  const adds = new Map();
  lit.replace(TOKEN, (all, mods, util, val, alpha) => {
    if (mods.includes("dark:")) return all;
    const color = val.startsWith("[") ? val.slice(1, -1) : PALETTE[val];
    if (!color || color === "transparent" || color === "currentColor") return all;
    if (util === "bg" && val === "black" && alpha && Number(alpha.slice(1)) >= 20) return all; // fondo de modal
    if (util === "bg" && val === "white" && /\brounded-full\b/.test(lit) && /\b(?:h|w|size)-(?:[1-6]|2\.5|3\.5)\b/.test(lit)) return all; // bolita de interruptor
    if (new RegExp(`(?:^|\\s)dark:${mods.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${util}-`).test(lit)) return all; // ya tiene su noche
    let role = UTIL_ROLE[util];
    if (role === "f" && hasBlackBg && isWhite(color)) role = "i";
    const v = darkFor(role, color, alpha);
    if (!v) return all;
    const dv = v.startsWith("#") ? v : v.replace(/\s+/g, "");
    adds.set(all, `${all} dark:${mods}${util}-[${dv}]`);
    return all;
  });
  if (!adds.size) return lit;
  return lit.replace(TOKEN, (all) => adds.get(all) ?? all);
}

function convertClasses(src) {
  // Sólo literales que parecen listas de clases (tienen al menos una utilidad de color).
  return src.replace(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g, (m, q, body) => {
    if (q === "`" && body.includes("${")) {
      // En plantillas: los trozos fijos como lista de clases; dentro de ${…}, sus propias cadenas.
      const parts = body.split(/(\$\{[^}]*\})/);
      const conv = parts.map((p) => {
        TOKEN.lastIndex = 0;
        if (p.startsWith("${")) return convertClasses(p);
        if (!TOKEN.test(p)) { TOKEN.lastIndex = 0; return p; }
        TOKEN.lastIndex = 0;
        return convertClassLiteral(p);
      }).join("");
      return q + conv + q;
    }
    TOKEN.lastIndex = 0;
    if (!TOKEN.test(body)) return m;
    TOKEN.lastIndex = 0;
    return q + convertClassLiteral(body) + q;
  });
}

/** Recalcula los gemelos «X dark:X-[…]» que puso este script (si cambian las reglas de color): los
 *  actualiza, o los quita si con las reglas nuevas ese color ya no cambia de noche. */
export function refreshSource(src) {
  const PAIR = new RegExp(`${TOKEN.source} dark:\\1\\2-\\[([^\\]\\s]+)\\]`, "g");
  return src.replace(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g, (m, q, body) => {
    if (!body.includes(" dark:")) return m;
    const hasBlackBg = [...body.matchAll(TOKEN)].some((t) => !t[1] && t[2] === "bg" && !t[4] && isNearBlack(t[3].startsWith("[") ? t[3].slice(1, -1) : PALETTE[t[3]]));
    const out = body.replace(PAIR, (all, mods, util, val, alpha) => {
      if (mods.includes("dark:")) return all;
      const color = val.startsWith("[") ? val.slice(1, -1) : PALETTE[val];
      if (!color) return all;
      let role = UTIL_ROLE[util];
      if (role === "f" && hasBlackBg && isWhite(color)) role = "i";
      const v = darkFor(role, color, alpha);
      const light = `${mods}${util}-${val}${alpha || ""}`;
      return v ? `${light} dark:${mods}${util}-[${v.startsWith("#") ? v : v.replace(/\s+/g, "")}]` : light;
    });
    return q + out + q;
  });
}

export function convertSource(src) {
  // Primero los estilos (de atrás adelante para no mover posiciones).
  const regions = styleRegions(src).sort((a, b) => b[0] - a[0]);
  let out = src;
  const seen = [];
  for (const [s, e] of regions) {
    if (seen.some(([ss, ee]) => s >= ss && e <= ee)) continue; // ya cubierto por uno mayor
    seen.push([s, e]);
    out = out.slice(0, s) + convertStyleRegion(out.slice(s, e)) + out.slice(e);
  }
  // Mapas de estado { fg: "#0C7A4B", bg: "#E7F6EE", bd: … } que luego van a style (pastillas, etiquetas).
  out = out.replace(/(\b(fg|bg|bd)\s*:\s*)(["'])(#[0-9a-fA-F]{3,8})\3/g, (m, pre, k, q, c) => `${pre}${q}var(--dk-${{ fg: "f", bg: "b", bd: "l" }[k]}-${key(c)})${q}`);
  return convertClasses(out);
}

/* ── 3. dark-inline.css ───────────────────────────────────────────────────── */

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(tsx|ts)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

export function buildCss() {
  const used = new Set();
  for (const f of walk(path.join(ROOT, "src"))) for (const m of fs.readFileSync(f, "utf8").matchAll(/var\(--dk-([fblsi])-([0-9a-f]{6}(?:[0-9a-f]{2})?)\)/g)) used.add(`${m[1]}-${m[2]}`);
  const list = [...used].sort();
  const lightOf = (hex) => {
    if (hex.length === 6) return `#${hex.toUpperCase()}`;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${+(parseInt(hex.slice(6), 16) / 255).toFixed(3)})`;
  };
  const light = list.map((k) => `  --dk-${k}: ${lightOf(k.slice(2))};`);
  const dark = list.map((k) => {
    const [role, hex] = [k[0], k.slice(2)];
    const v = ROLE_FN[role](parseColor(lightOf(hex)), role === "i" ? { inverted: true } : {});
    return v ? `  --dk-${k}: ${v};` : null;
  }).filter(Boolean);
  return `/* GENERADO por scripts/dark-colors.mjs — no editar a mano. Colores escritos en los componentes:
   de día valen lo mismo que antes; de noche, su versión para fondo oscuro. */
:root {
${light.join("\n")}
}
.dark {
${dark.join("\n")}
}
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args[0] === "--refresh") {
    let n = 0;
    for (const f of args.slice(1)) {
      const src = fs.readFileSync(f, "utf8");
      const out = refreshSource(src);
      if (out !== src) { fs.writeFileSync(f, out); n++; }
    }
    console.log(`recalculados: ${n} archivos`);
  }
  if (args[0] === "--apply") {
    let n = 0;
    for (const f of args.slice(1)) {
      const src = fs.readFileSync(f, "utf8");
      const out = convertSource(src);
      if (out !== src) { fs.writeFileSync(f, out); n++; }
    }
    console.log(`convertidos: ${n} archivos`);
  }
  const css = buildCss();
  if (args[0] === "--check") {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    if (cur !== css) { console.error("src/styles/dark-inline.css no está al día: node scripts/dark-colors.mjs"); process.exit(1); }
    console.log("dark-inline.css al día");
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, css);
    console.log(`dark-inline.css: ${(css.match(/--dk-/g) || []).length} variables`);
  }
}
