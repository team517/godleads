// Funny Verified · pantalla 2: comprobar la columna, lo que sobra y el coste antes de empezar.
import { useMemo } from "react";
import { D, Ico, Sello } from "./piezas";
import { columnasMuestra, MAX_CORREOS, nCorreos, type Preparada, type Tabla } from "@/lib/funny-verified";
import type { Saldo } from "@/lib/funny-verified-api";
import { fmtNum } from "@/lib/coins";

export function Revisar({ nombre, tabla, col, lista, saldo, avisa, enviando, onCol, onAvisa, onEmpieza, onCoins, onVolver }: {
  nombre: string; tabla: Tabla; col: number; lista: Preparada; saldo: Saldo | null; avisa: boolean; enviando: boolean;
  onCol: (i: number) => void; onAvisa: () => void; onEmpieza: () => void; onCoins: () => void; onVolver: () => void;
}) {
  const n = lista.correos.length, sobran = lista.total - n, cols = useMemo(() => columnasMuestra(tabla, col), [tabla, col]);
  const falta = saldo && !saldo.free ? Math.max(0, n - saldo.coins) : 0, grande = n > MAX_CORREOS;
  const cls = (c: number, i: number, x = false) => [c === col ? "m" : i > 0 && cols.length > 2 ? "fv-h" : "", x ? "x" : ""].filter(Boolean).join(" ");
  return (
    <div className="fv-pad fv-in">
      <button type="button" className="fv-g s" onClick={onVolver} style={{ alignSelf: "flex-start" }}><Ico d={D.atras} w={2.2} />Todas las listas</button>
      <div className="fv-cab2"><span className="fv-f" style={{ width: 52, height: 52, borderRadius: 15 }}><Ico d={D.doc} t={24} w={1.9} /></span><div><h1>{nombre}</h1><p className="fv-s">{n ? "Todo listo. Échale un vistazo antes de empezar." : "No encontramos correos en esta columna. Prueba con otra."}</p></div></div>
      <div className="fv-2">
        <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
          <section className="fv-c" style={{ padding: "22px 24px 24px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
              <h2 style={{ flex: 1, minWidth: 200, fontSize: 19 }}>{n ? "Hemos encontrado los correos" : "¿Dónde están los correos?"}</h2>
              <label className="fv-s" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14.5 }}>Columna
                <select className="fv-sel" style={{ maxWidth: 220 }} value={col} disabled={enviando} onChange={(e) => onCol(Number(e.target.value))}>{tabla.cab.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></label>
            </div>
            <div style={{ overflowX: "auto" }}><table className="fv-pre"><thead><tr>{cols.map((c, i) => <th key={c} scope="col" className={cls(c, i)}>{tabla.cab[c]}</th>)}</tr></thead>
              <tbody>{tabla.filas.slice(0, 5).map((f, r) => <tr key={r}>{cols.map((c, i) => <td key={c} className={cls(c, i, lista.sobra.has(r))}>{(f[c] || (c === col ? "vacío" : "")).slice(0, 60)}</td>)}</tr>)}</tbody></table></div>
          </section>
          <section className="fv-c fv-cab" style={{ padding: 24 }}><h2 style={{ marginBottom: 18, fontSize: 19 }}>{sobran ? "Quitamos lo que sobra" : "No sobra nada"}</h2>
            <div className="fv-flu" style={{ display: "flex", alignItems: "center", gap: "14px 22px", flexWrap: "wrap" }}>
              <div><b className="fv-num" style={{ fontSize: 30 }}>{fmtNum(lista.total)}</b><div className="fv-s" style={{ fontSize: 14.5 }}>{lista.total === 1 ? "fila" : "filas"} en tu lista</div></div>
              {sobran > 0 && <><span className="fv-h fv-gr"><Ico d={D.flecha} t={22} /></span><div><b className="fv-num fv-ro" style={{ fontSize: 30 }}>−{fmtNum(sobran)}</b><div className="fv-s" style={{ fontSize: 14.5 }}>repetidos o vacíos</div></div></>}
              <span className="fv-h fv-gr"><Ico d={D.flecha} t={22} /></span><div><b className="fv-num fv-az" style={{ fontSize: 30 }}>{fmtNum(n)}</b><div className="fv-s" style={{ fontSize: 14.5 }}>{n === 1 ? "correo único" : "correos únicos"}</div></div>
            </div></section>
        </div>
        <aside className="fv-osc">
          <div style={{ fontSize: 15 }}>Vas a verificar</div><div className="fv-num" style={{ fontSize: 54, lineHeight: 1.05, marginTop: 4 }}>{fmtNum(n)}</div><div style={{ fontSize: 16, marginBottom: 14 }}>{n === 1 ? "correo" : "correos"}</div>
          {saldo?.free ? <div className="fv-ln"><span>Coste</span><b>Incluido, sin límite</b></div> : <>
            <div className="fv-ln"><span>Coste</span><b>{fmtNum(n)} coins</b></div>
            <div className="fv-ln"><span>Tienes</span><b>{saldo ? `${fmtNum(saldo.coins)} coins` : "…"}</b></div>
            <div className="fv-ln"><span>{falta ? "Te faltan" : "Te quedarán"}</span><b>{saldo ? `${fmtNum(falta || saldo.coins - n)} coins` : "…"}</b></div></>}
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 0 20px", fontSize: 15 }}><span style={{ flex: 1 }}>Avísame cuando termine</span><button type="button" role="switch" aria-checked={avisa} aria-label="Avísame cuando termine" className={avisa ? "fv-sw on" : "fv-sw"} onClick={onAvisa}><i /></button></div>
          {grande && <div className="no" role="alert">Como mucho {fmtNum(MAX_CORREOS)} correos por lista. Divídela en dos.</div>}
          {saldo && !saldo.ready && <div className="no" role="status">Funny Verified se está activando. En cuanto esté listo podrás empezar.</div>}
          {falta > 0 ? <button type="button" className="fv-w" onClick={onCoins}>Conseguir coins</button>
            : <button type="button" className="fv-w" disabled={!n || grande || enviando || !saldo?.ready} onClick={onEmpieza}><Sello t={24} />{enviando ? "Subiendo tu lista…" : `Verificar ${nCorreos(n)}`}</button>}
          <div style={{ fontSize: 14, textAlign: "center", marginTop: 12, color: "rgba(255,255,255,.92)" }}>{saldo?.free ? "Los repetidos se quitan solos." : "Los repetidos no gastan coins."}</div>
        </aside>
      </div>
    </div>
  );
}
