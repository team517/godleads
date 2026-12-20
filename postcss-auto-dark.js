/* Modo noche automático (20-12-2026).
 *
 * Las hojas de diseño (Funny IA, Seguimiento, LinkedIn, Cuentas de correo…) se calcaron del diseño
 * con colores fijos (#FFFFFF, #18181B…) y no tenían versión de noche: con el panel en oscuro se
 * quedaban blancas. Este plugin lee cada hoja marcada con el comentario
 *
 *     /* @auto-dark *\/                       (toda la hoja)
 *     /* @auto-dark ignore=\.ev- *\/          (menos los selectores que casen con la expresión)
 *
 * y, al compilar, añade detrás de cada regla con colores su versión `.dark …` con los colores
 * traducidos a la paleta de noche de la marca (index.css → .dark). El modo día no cambia ni un byte.
 *
 * Reglas de traducción (según para qué se usa el color):
 *  - fondo:  blanco → tarjeta (#161B2A); casi blanco → fondo de columna; grises claros → «apagado»;
 *            tintes claros (lila, verde, ámbar…) → el mismo tono, oscuro; el negro → claro (y su
 *            texto blanco pasa a oscuro: el botón negro se vuelve botón claro). Colores de marca
 *            saturados (azul, morado, verde de los interruptores) se quedan igual.
 *  - texto:  grises oscuros → grises claros con el mismo orden (título > texto > secundario); los
 *            colores de marca y de estado se aclaran hasta leerse bien sobre fondo oscuro; el blanco
 *            se queda (va sobre botones de color).
 *  - borde:  grises claros → el borde de noche (#313A4E); tintes claros → el mismo tono, medio.
 *  - sombra: los blancos pasan al color de tarjeta; el resto igual.
 * Una regla `.dark …` escrita a mano en la hoja para la misma propiedad siempre gana.
 */

const MARK = /@auto-dark\b([^*]*)/;
const COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\(\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*,?\s*[\d.]+%?\s*(?:[,/]\s*[\d.]+%?\s*)?\)|\b(?:white|black)\b/g;

const CARD = [22, 27, 42]; // #161B2A — --card de noche

export function parseColor(s) {
  s = s.trim().toLowerCase();
  if (s === "white") return [255, 255, 255, 1];
  if (s === "black") return [0, 0, 0, 1];
  if (s[0] === "#") {
    let h = s.slice(1);
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? +(n(6) / 255).toFixed(3) : 1];
  }
  const p = s.match(/[\d.]+%?/g).map((v, i) => (v.endsWith("%") ? (i < 3 ? (parseFloat(v) * 255) / 100 : parseFloat(v) / 100) : parseFloat(v)));
  return [p[0], p[1], p[2], p[3] ?? 1];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function fmt([r, g, b], a = 1) {
  const R = Math.round(r), G = Math.round(g), B = Math.round(b);
  if (a >= 1) return "#" + [R, G, B].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `rgba(${R}, ${G}, ${B}, ${+a.toFixed(3)})`;
}

/** Gris de noche (el tono frío de la paleta) con la luminosidad dada. */
const night = (l) => hslToRgb(222, l > 50 ? 22 : 24, l);

/** Texto: grises oscuros → claros conservando el orden; colores → aclarados hasta leerse. */
export function fg([r, g, b, a], ctx) {
  const [h, s, l] = rgbToHsl(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (chroma < 12) {
    if (l >= 97) return ctx.inverted ? fmt(CARD, a) : null; // blanco sobre botón de color: se queda
    if (a < 1 && l < 40) return fmt([255, 255, 255], a);
    return fmt(night(l < 12 ? 95 : clamp(100.5 - 0.68 * l, 50, 95)), a);
  }
  if (l >= 78) return null; // tinte claro ya legible sobre oscuro
  return fmt(hslToRgb(h, Math.min(s, 88), l < 68 ? clamp(70 + (l < 30 ? 0 : (l - 30) * 0.1), 68, 76) : l), a);
}

/** Fondo. */
export function bg([r, g, b, a], ctx) {
  const [h, s, l] = rgbToHsl(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (a < 0.5 && l >= 90) return null; // velo blanco sobre un fondo de color (efecto cristal): se queda
  if (a < 0.5 && chroma >= 12) return fmt([r, g, b], Math.min(1, a * 1.5)); // velo de color de marca: mismo tono, algo más visible
  if (chroma < 12) {
    if (a < 1 && l < 40) return a < 0.2 ? fmt([255, 255, 255], Math.min(1, a * 1.5)) : null; // velo de hover → claro; fondos de modal (≥20 %) se quedan oscuros
    if (l >= 99.5) return fmt(CARD, a);
    if (l >= 97.5) return fmt([17, 22, 37], a); // #111625: columnas y fondos de página
    if (l >= 93.5) return fmt(night(18), a);    // #232A3A ≈ --muted: hover, chips
    if (l >= 86) return fmt(night(23), a);
    if (l >= 70) return fmt(night(31), a);      // interruptor apagado, pistas
    if (l >= 40) return fmt(night(clamp(110 - l, 40, 62)), a);
    if (l < 30) { ctx.inverted = true; return fmt(night(l < 12 ? 93 : 86), a); } // botón negro → claro
    return fmt(night(80), a);
  }
  if (l >= 84) return fmt(hslToRgb(h, clamp(s * 0.45, 25, 45), 21), a); // tinte claro → mismo tono, oscuro (más visible que el hover gris)
  if (l >= 74) return fmt(hslToRgb(h, clamp(s * 0.6, 25, 60), 32), a); // pastel medio; por debajo son rellenos de botón con texto blanco
  return null; // colores de marca y fondos ya oscuros (navy): se quedan
}

export function border([r, g, b, a]) {
  const [h, s, l] = rgbToHsl(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (a < 0.5 && l >= 90) return null; // borde blanco translúcido sobre color
  if (a < 0.5 && chroma >= 12) return null; // borde de color translúcido
  if (chroma < 12) {
    if (a < 1 && l < 40) return fmt([255, 255, 255], Math.min(1, a * 1.3));
    if (l >= 95) return fmt(night(21), a);
    if (l >= 82) return fmt(night(26), a);
    if (l >= 60) return fmt(night(34), a);
    return fmt(night(clamp(100.5 - 0.68 * l, 45, 90)), a);
  }
  if (l >= 78) return fmt(hslToRgb(h, clamp(s * 0.5, 25, 55), 38), a);
  if (l < 60) return fmt(hslToRgb(h, Math.min(s, 88), 66), a);
  return null;
}

export function shadow([r, g, b, a]) {
  const [, , l] = rgbToHsl(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (chroma < 12 && l >= 90) return fmt(CARD, a);
  return null;
}

function roleOf(prop) {
  const p = prop.toLowerCase();
  if (p.startsWith("--")) {
    if (/(fg|text|title|ic$|ink|muted|label)/.test(p)) return fg;
    if (/(bd|border|line|ring|rule)/.test(p)) return border;
    return bg;
  }
  if (p === "color" || p === "fill" || p === "stroke" || p === "caret-color" || p === "text-decoration-color" || p === "accent-color" || p === "-webkit-text-fill-color") return fg;
  if (p.startsWith("background")) return bg;
  if (p.startsWith("border") || p.startsWith("outline") || p === "column-rule") return border;
  if (p === "box-shadow" || p === "text-shadow" || p === "filter") return shadow;
  return null;
}

/** Traduce todos los colores de un valor. Devuelve null si no cambia nada. */
export function translateValue(prop, value, ctx = {}) {
  const role = roleOf(prop);
  if (!role) return null;
  COLOR_RE.lastIndex = 0;
  let changed = false;
  const out = value.replace(COLOR_RE, (m) => {
    const next = role(parseColor(m), ctx);
    if (next == null) return m;
    changed = true;
    return next;
  });
  return changed ? out : null;
}

function darkSelector(sel) {
  const s = sel.trim();
  if (/^(:root|html)\b/.test(s)) return s.replace(/^(:root|html)/, "html.dark");
  if (/^body\b/.test(s)) return "html.dark " + s;
  return ".dark " + s;
}

const ORDER = ["background", "background-color", "background-image"]; // los fondos primero: marcan «invertido»

export default function autoDark() {
  return {
    postcssPlugin: "auto-dark",
    Once(root, { Rule }) {
      const first = root.first;
      const markNode = root.nodes.find((n) => n.type === "comment" && MARK.test(n.text));
      if (!markNode) return;
      void first;
      const ignore = (markNode.text.match(/ignore=(\S+)/) || [])[1];
      const ignoreRe = ignore ? new RegExp(ignore) : null;

      // Lo que ya está escrito a mano en `.dark …` no se toca.
      const manual = new Set();
      root.walkRules((rule) => {
        if (!/\.dark\b/.test(rule.selector)) return;
        rule.selectors.forEach((s) => rule.walkDecls((d) => manual.add(s.trim() + "|" + d.prop)));
      });

      root.walkRules((rule) => {
        if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
        if (/\.dark\b/.test(rule.selector)) return;
        const sels = rule.selectors.filter((s) => !(ignoreRe && ignoreRe.test(s)));
        if (!sels.length) return;
        const darkSels = sels.map(darkSelector);
        const ctx = {};
        const decls = rule.nodes.filter((n) => n.type === "decl");
        decls.sort((a, b) => (ORDER.includes(b.prop) ? 1 : 0) - (ORDER.includes(a.prop) ? 1 : 0));
        const outDecls = [];
        for (const d of decls) {
          if (darkSels.every((s) => manual.has(s + "|" + d.prop))) continue;
          const v = translateValue(d.prop, d.value, ctx);
          if (v != null) outDecls.push({ prop: d.prop, value: v, important: d.important });
        }
        // Un botón negro con texto blanco: si el blanco no salió (venía antes que el fondo), repásalo.
        if (ctx.inverted) {
          for (const d of decls) {
            if (d.prop === "color" && !outDecls.some((o) => o.prop === "color")) {
              const v = translateValue(d.prop, d.value, ctx);
              if (v != null) outDecls.push({ prop: d.prop, value: v, important: d.important });
            }
          }
        }
        if (!outDecls.length) return;
        const dark = new Rule({ selector: darkSels.join(",\n"), raws: { before: "\n" }, source: rule.source });
        outDecls.forEach((d) => dark.append({ ...d, source: rule.source }));
        rule.after(dark);
      });
    },
  };
}
autoDark.postcss = true;
