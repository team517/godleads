// Traduce la web pública al montarla (28-12-2026). No hay copias en inglés de las páginas: se generan a partir de las
// españolas (landing-src/web/) y de los diccionarios de landing-src/web-en/ (texto en español → texto en inglés), así que
// un cambio de diseño vale para los dos idiomas. Sólo se tocan textos visibles: lo que hay entre etiquetas, los atributos
// alt / aria-label / placeholder / title y las cadenas de los <script>. Las direcciones pasan a las de /en.
//   Ver qué falta por traducir:  node scripts/build-landing.mjs --faltan
const LETRA = /\p{L}{2}/u;
const ATRIBUTOS = /(\s(?:alt|aria-label|placeholder|title|data-label)=")([^"]*)(")/g;

export const clave = (s) => s.replace(/\s+/g, " ").trim();
/** Cambia el texto sin tocar los espacios de los lados (separan unas palabras de otras). */
const conBordes = (s, en) => s.match(/^\s*/)[0] + en + (/\S/.test(s) ? s.match(/\s*$/)[0] : "");

/** Recorre un HTML (o un trozo) y pasa cada texto por `t(texto, sitio)`. */
export function recorreHtml(html, t) {
  let out = "", i = 0;
  // Trozo que empieza dentro de una etiqueta (plantillas de JavaScript partidas por ${…}).
  const abre = html.indexOf("<"), cierra = html.indexOf(">");
  if (cierra >= 0 && (abre < 0 || cierra < abre)) { out = html.slice(0, cierra + 1).replace(ATRIBUTOS, (_, a, v, c) => a + t(v, "attr") + c); i = cierra + 1; }
  while (i < html.length) {
    if (html.startsWith("<!--", i)) { const f = html.indexOf("-->", i); const j = f < 0 ? html.length : f + 3; out += html.slice(i, j); i = j; continue; }
    const tag = /^<\/?[a-zA-Z!]/.test(html.slice(i, i + 3));
    if (!tag) {
      let j = i + 1;
      while (j < html.length && !/^<(?:\/?[a-zA-Z]|!)/.test(html.slice(j, j + 3))) j++;
      out += t(html.slice(i, j), "texto"); i = j; continue;
    }
    let j = i + 1, q = "";
    for (; j < html.length; j++) { const c = html[j]; if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === ">") { j++; break; } }
    const et = html.slice(i, j), nombre = (et.match(/^<([a-zA-Z-]+)/) || [])[1]?.toLowerCase();
    out += et.replace(ATRIBUTOS, (_, a, v, c) => a + t(v, "attr") + c);
    i = j;
    if (nombre === "style" || nombre === "script") {
      const f = html.toLowerCase().indexOf(`</${nombre}`, i), fin = f < 0 ? html.length : f;
      out += nombre === "script" ? recorreJs(html.slice(i, fin), t) : html.slice(i, fin);
      i = fin;
    }
  }
  return out;
}

const decodifica = (s) => s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|[\s\S])/g, (_, e) => {
  if (e[0] === "u" || e[0] === "x") { const h = e.replace(/[ux{}]/g, ""); if (h) return String.fromCodePoint(parseInt(h, 16)); }
  return { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "" }[e] ?? e;
});
const codifica = (s, q) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").replace(/<\/(script)/gi, "<\\/$1")
  .replace(q === "`" ? /`|\$\{/g : q === '"' ? /"/g : /'/g, (m) => "\\" + m);

/** Recorre JavaScript y pasa cada cadena por `t(texto, "js")` (o por el recorrido de HTML si lleva etiquetas). */
export function recorreJs(js, t) {
  const cadena = (cruda, q) => {
    const v = decodifica(cruda);
    const n = /<\/?[a-zA-Z][^<]*>|^[^<]*">|<[a-zA-Z][^>]*$/.test(v) ? recorreHtml(v, t) : t(v, "js");
    return n === v ? cruda : codifica(n, q);
  };
  const lee = (i, hasta) => {
    let out = "", previo = "";
    while (i < js.length) {
      const c = js[i], d = js[i + 1];
      if (hasta && c === hasta) return [out, i];
      if (c === "/" && d === "/") { const f = js.indexOf("\n", i); const j = f < 0 ? js.length : f; out += js.slice(i, j); i = j; continue; }
      if (c === "/" && d === "*") { const f = js.indexOf("*/", i + 2); const j = f < 0 ? js.length : f + 2; out += js.slice(i, j); i = j; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1; while (j < js.length && js[j] !== c) j += js[j] === "\\" ? 2 : 1;
        out += c + cadena(js.slice(i + 1, j), c) + c; i = j + 1; previo = c; continue;
      }
      if (c === "`") {
        out += c; i++; let ini = i;
        for (;;) {
          if (i >= js.length) { out += js.slice(ini); break; }
          if (js[i] === "\\") { i += 2; continue; }
          if (js[i] === "`") { out += cadena(js.slice(ini, i), "`") + "`"; i++; break; }
          if (js[i] === "$" && js[i + 1] === "{") {
            out += cadena(js.slice(ini, i), "`") + "${"; const [dentro, fin] = lee(i + 2, "}"); out += dentro + "}"; i = fin + 1; ini = i; continue;
          }
          i++;
        }
        previo = "`"; continue;
      }
      if (c === "{" ) { const [dentro, fin] = lee(i + 1, "}"); out += "{" + dentro + "}"; i = fin + 1; previo = "}"; continue; }
      if (c === "/" && (/[(,=:[!&|?{};+\-*%<>~^]/.test(previo) || !previo || /\b(return|typeof|case|in|of|delete|void|throw|new|else|do)\s*$/.test(out.slice(-12)))) {
        let j = i + 1, clase = false;
        for (; j < js.length; j++) { const x = js[j]; if (x === "\\") { j++; continue; } if (x === "[") clase = true; else if (x === "]") clase = false; else if (x === "/" && !clase) break; else if (x === "\n") break; }
        out += js.slice(i, j + 1); i = j + 1; previo = "/r"; continue;
      }
      out += c; if (!/\s/.test(c)) previo = c; i++;
    }
    return [out, i];
  };
  return lee(0, "")[0];
}

/** ¿Es un texto para personas? En el código, lo que parece un nombre interno (clases, claves, colores…) no cuenta. */
export function esTexto(s, sitio) {
  const v = clave(s).replace(/\{\{[^}]*\}\}/g, "");
  if (!LETRA.test(v)) return false;
  if (sitio !== "js") return true;
  if (/[{};]\s*$|^[.#@]|:\s*[^ ]+;|^https?:|^\/|^data:|^assets\//.test(v)) return false;
  if (/^(M|m)[\d.\s-]+[a-zA-Z\d.\s,-]*$/.test(v)) return false;          // trazos SVG
  if (/[áéíóúñü¿¡€]/i.test(v)) return true;
  if (/^[\p{Lu}][\p{Ll}]/u.test(v)) return true;
  return /\s/.test(v) && !/^[a-z0-9-]+(\s[a-z0-9-]+)*$/.test(v) && !/[(){}=]|\bpx\b|\d(px|s|ms|em|%)\b/.test(v);
}

/** Todos los textos de una página, en orden y sin repetir. */
export function textosDe(src, tipo = "html") {
  const vistos = new Map();
  (tipo === "js" ? recorreJs : recorreHtml)(src, (s, sitio) => { const k = clave(s); if (k && esTexto(s, sitio) && !vistos.has(k)) vistos.set(k, sitio); return s; });
  return vistos;
}

/** Página o script en inglés. `textos` y `propios` (los de ese archivo, mandan) van de español a inglés.
 *  `conRutas`: también las direcciones sueltas en el código («/precios»); sólo en web.js. */
export function traduce(src, tipo, { textos, propios = {}, rutas, conRutas = false }) {
  const faltan = new Set();
  const enlace = (s) => {
    const m = s.match(/^(\/[a-z0-9/-]*)(#[\w-]+)?$/);
    return m && rutas[m[1]] ? rutas[m[1]] + (m[2] || "") : null;
  };
  const t = (s, sitio) => {
    const k = clave(s);
    if (!k) return s;
    const en = Object.hasOwn(propios, k) ? propios[k] : Object.hasOwn(textos, k) ? textos[k] : null;
    if (en !== null) return conBordes(s, en);
    const ruta = sitio === "js" && conRutas && !/\s/.test(s) ? enlace(s) : null;
    if (ruta) return ruta;
    if (esTexto(s, sitio)) faltan.add(k);
    return s;
  };
  let out = (tipo === "js" ? recorreJs : recorreHtml)(src, t);
  const enHref = (h) => h.replace(/(href=\\?")(\/[a-z0-9/-]*(?:#[\w-]+)?)(\\?")/g, (todo, a, r, c) => a + (enlace(r) || r) + c);
  out = enHref(out);
  // Cifras calculadas en la página: 1.500 € → €1,500.
  out = out
    .replace(/(\(\?=\(\\d\{3\}\)\+\(\?!\\d\)\)\/g, ?)(['"])\.\2/g, "$1$2,$2")
    .replace(/\.toFixed\(2\)\.replace\('\.', ','\)/g, ".toFixed(2)")
    .replace(/(const eur0? = \(v\) => )(.+?) \+ ' €';/g, "$1'€' + $2;")
    .replace(/(=>`)(\$\{String\(Math\.round\(\w+\)\)\.replace\([^`]*?\)\}) (?:\\u20AC|€)`/g, "$1€$2`");
  return { out, faltan: [...faltan] };
}
