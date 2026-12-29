// Un Excel (.xlsx) de una hoja, sin librerías: un .xlsx es un ZIP con unos pocos XML dentro (29-12-2026).
// Todo va como texto, para que Excel no cambie teléfonos, códigos postales ni fechas.
const enc = new TextEncoder();
const TABLA = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const limpio = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").slice(0, 32_000)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 0 → A, 26 → AA. Cada celda lleva su dirección: sin ella Excel abre el archivo, pero otros programas no. */
export function letra(i: number): string { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }

/** Las celdas → XML de la hoja, en trozos (una lista grande no cabe en un solo texto). */
export function hojaXml(filas: readonly (readonly string[])[]): string[] {
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'];
  const col = Array.from({ length: filas.reduce((a, f) => Math.max(a, f.length), 0) }, (_, i) => letra(i));
  for (let i = 0; i < filas.length; i += 2000) {
    out.push(filas.slice(i, i + 2000).map((f, r) => `<row r="${i + r + 1}">${f.map((c, k) => (c ? `<c r="${col[k]}${i + r + 1}" t="inlineStr"><is><t xml:space="preserve">${limpio(c)}</t></is></c>` : "")).join("")}</row>`).join(""));
  }
  out.push("</sheetData></worksheet>");
  return out;
}

async function comprime(b: Uint8Array): Promise<Uint8Array | null> {
  try {
    const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  } catch { return null; }                       // navegador antiguo: va sin comprimir, que también vale
}

export async function hacerZip(archivos: { nombre: string; datos: Uint8Array }[]): Promise<Uint8Array[]> {
  const partes: Uint8Array[] = [], indice: Uint8Array[] = [];
  let pos = 0;
  for (const { nombre, datos } of archivos) {
    const n = enc.encode(nombre), z = await comprime(datos), d = z ?? datos, crc = crc32(datos);
    const comun = (v: DataView, o: number) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 4, z ? 8 : 0, true); v.setUint32(o + 6, 0x00210000, true);
      v.setUint32(o + 10, crc, true); v.setUint32(o + 14, d.length, true); v.setUint32(o + 18, datos.length, true); v.setUint16(o + 22, n.length, true);
    };
    const a = new Uint8Array(30 + n.length), va = new DataView(a.buffer);
    va.setUint32(0, 0x04034b50, true); comun(va, 4); a.set(n, 30);
    const c = new Uint8Array(46 + n.length), vc = new DataView(c.buffer);
    vc.setUint32(0, 0x02014b50, true); vc.setUint16(4, 20, true); comun(vc, 6); vc.setUint32(42, pos, true); c.set(n, 46);
    partes.push(a, d); indice.push(c); pos += a.length + d.length;
  }
  const largo = indice.reduce((s, x) => s + x.length, 0), f = new Uint8Array(22), vf = new DataView(f.buffer);
  vf.setUint32(0, 0x06054b50, true); vf.setUint16(8, archivos.length, true); vf.setUint16(10, archivos.length, true); vf.setUint32(12, largo, true); vf.setUint32(16, pos, true);
  return [...partes, ...indice, f];
}

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', OX = "http://schemas.openxmlformats.org", R = `${OX}/officeDocument/2006/relationships`;
export async function hacerXlsx(filas: readonly (readonly string[])[], hoja = "Correos"): Promise<Blob> {
  const hojaDatos = new Uint8Array(await new Blob(hojaXml(filas)).arrayBuffer());
  const z = await hacerZip([
    { nombre: "[Content_Types].xml", datos: enc.encode(`${X}<Types xmlns="${OX}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`) },
    { nombre: "_rels/.rels", datos: enc.encode(`${X}<Relationships xmlns="${OX}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { nombre: "xl/workbook.xml", datos: enc.encode(`${X}<workbook xmlns="${OX}/spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="${limpio(hoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { nombre: "xl/_rels/workbook.xml.rels", datos: enc.encode(`${X}<Relationships xmlns="${OX}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`) },
    { nombre: "xl/worksheets/sheet1.xml", datos: hojaDatos },
  ]);
  return new Blob(z as BlobPart[], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
