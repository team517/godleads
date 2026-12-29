// Funny Verified · pantalla 4: el resultado, para descargarlo o usarlo en Funny.
import { useEffect, useMemo, useState } from "react";
import { D, Ico, Sello } from "./piezas";
import { aCsv, bajar, cuentas, GRUPO, GRUPOS, junta, NOMBRE, nCorreos, paraDescargar, pct, porQue, sinExtension, type Grupo, type Resultado, type Salida, type Tabla, type Verificacion } from "@/lib/funny-verified";
import { hacerXlsx } from "@/lib/xlsx-write";
import { fmtNum } from "@/lib/coins";

export function Etiqueta({ g }: { g: Grupo }) {
  const k = { v: "ok", d: "du", n: "no" }[g];
  return <span className={`fv-pt ${k}`}><span><Ico d={{ v: D.ok, d: D.duda, n: D.no }[g]} t={12} w={3.4} /></span>{NOMBRE[g].uno}</span>;
}
export interface Elegidas { tabla: Tabla; salidas: Salida[] }

export function Listo({ v, trae, onCampana, onLista, onVolver }: {
  v: Verificacion; trae: (v: Verificacion) => Promise<{ tabla: Tabla; res: Map<string, Resultado> }>;
  onCampana: (x: Elegidas) => void; onLista: (x: Elegidas) => void; onVolver: () => void;
}) {
  const c = cuentas(v), t = v.unique_emails, para = v.status === "stopped", nombre = sinExtension(v.name);
  const [d, setD] = useState<{ tabla: Tabla; salidas: Salida[] } | null>(null), [mal, setMal] = useState(""), [vez, setVez] = useState(0);
  const [cat, setCat] = useState<Grupo>("v"), [ver, setVer] = useState(20), [sel, setSel] = useState<ReadonlySet<Grupo>>(new Set<Grupo>(["v"]));
  const [fmt, setFmt] = useState<"csv" | "xlsx">("csv"), [baja, setBaja] = useState<"" | "va" | "hecho">("");
  useEffect(() => {
    let vivo = true; setMal(""); setD(null);
    trae(v).then(({ tabla, res }) => { if (vivo) setD({ tabla, salidas: junta(tabla, v.email_column, res) }); }, (e) => { if (vivo) setMal((e as Error).message); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id, vez]);
  const dela = useMemo(() => d?.salidas.filter((s) => GRUPO[s.r] === cat) ?? [], [d, cat]);
  const elegidas = GRUPOS.reduce((a, g) => a + (sel.has(g) ? c[g] : 0), 0);
  const archivo = `${nombre}-verificada.${fmt}`;
  const descarga = async () => {
    if (!d) return;
    setBaja("va");
    try {
      const filas = paraDescargar(d.tabla, v.email_column, d.salidas, sel);
      bajar(fmt === "csv" ? new Blob(["\ufeff" + aCsv(filas)], { type: "text/csv;charset=utf-8" }) : await hacerXlsx(filas), archivo);
      setBaja("hecho");
    } catch { setBaja(""); setMal("No hemos podido preparar la descarga. Prueba con el otro formato."); }
  };
  const usa = (f: (x: Elegidas) => void) => () => { if (d) f({ tabla: d.tabla, salidas: d.salidas.filter((s) => sel.has(GRUPO[s.r])) }); };
  return (
    <div className="fv-pad fv-in">
      <button type="button" className="fv-g s" onClick={onVolver} style={{ alignSelf: "flex-start" }}><Ico d={D.atras} w={2.2} />Todas las listas</button>
      <div className="fv-2">
        <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
          <section className="fv-c fv-cab" style={{ padding: "30px 30px 28px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 22 }}><span className="fv-pop"><Sello t={92} /></span><div style={{ minWidth: 0 }}><h1 className="fv-s" style={{ fontSize: 16, fontWeight: 600, letterSpacing: 0, overflowWrap: "anywhere" }}>{v.name}</h1><div className="fv-num fv-gran" style={{ fontSize: 62, lineHeight: 1, marginTop: 4 }}>{fmtNum(c.v)}</div><div style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>{c.v === 1 ? "correo listo" : "correos listos"} para enviar</div></div></div>
            {para && <div className="fv-nota" style={{ marginTop: 20 }}>La detuviste antes de terminar.{v.coins_refunded > 0 ? ` Te hemos devuelto ${fmtNum(v.coins_refunded)} coins de los que no se comprobaron.` : " Los que no se comprobaron salen como dudosos."}</div>}
            <div className="fv-bar" style={{ height: 18, marginTop: 28, gap: 3 }} role="img" aria-label={GRUPOS.map((g) => `${pct(c[g], t)} % ${NOMBRE[g].varios.toLowerCase()}`).join(", ")}>{GRUPOS.map((g) => c[g] > 0 && <i key={g} className={g} style={{ width: `${(c[g] / t) * 100}%` }} />)}</div>
            <div className="fv-3 r" style={{ marginTop: 18 }}>{GRUPOS.map((g) => (
              <button key={g} type="button" className={cat === g ? "fv-cat on" : "fv-cat"} aria-pressed={cat === g} onClick={() => { setCat(g); setVer(20); }}>
                <span className="fv-k" style={{ fontSize: 15 }}><i className={g} /><b>{NOMBRE[g].varios}</b>{pct(c[g], t)} %</span><b className="fv-num" style={{ fontSize: 27 }}>{fmtNum(c[g])}</b><span className="fv-s" style={{ fontSize: 14, lineHeight: 1.4 }}>{NOMBRE[g].que}</span></button>))}</div>
          </section>
          <section className="fv-c fv-ult" style={{ padding: "22px 0 6px" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "6px 12px", flexWrap: "wrap", padding: "0 24px 16px" }}><h2 style={{ fontSize: 19 }}>{NOMBRE[cat].varios}</h2>{dela.length > ver && <span className="fv-s" style={{ fontSize: 14.5 }}>Los primeros {fmtNum(ver)} de {fmtNum(dela.length)}</span>}</div>
            {mal ? <div className="fv-vac" role="alert">{mal} {!d && <button type="button" className="fv-nom fv-az" onClick={() => setVez((x) => x + 1)}>Probar otra vez</button>}</div>
              : !d ? <div className="fv-vac">Abriendo tu lista…</div> : !dela.length ? <div className="fv-vac">No hay ninguno.</div> : <>
                <table className="fv-t"><thead><tr><th scope="col" style={{ width: "40%" }}>Correo</th><th scope="col" className="fv-h" style={{ width: "19%" }}>Persona</th><th scope="col" style={{ width: "17%" }}>Resultado</th><th scope="col" className="fv-h" style={{ width: "24%" }}>Por qué</th></tr></thead>
                  <tbody>{dela.slice(0, ver).map((s) => <tr key={s.correo}><th scope="row"><span className="mail" style={{ overflowWrap: "anywhere" }}>{s.correo}</span></th><td className="fv-h">{s.persona}</td><td><Etiqueta g={cat} /></td><td className="fv-h fv-s">{porQue(s.r, para)}</td></tr>)}</tbody></table>
                {dela.length > ver && <div style={{ padding: "14px 24px 16px" }}><button type="button" className="fv-g s" onClick={() => setVer((x) => x + 50)}>Ver más</button></div>}</>}
          </section>
        </div>
        <aside style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <section className="fv-c" style={{ padding: 24 }}><h2 style={{ marginBottom: 6, fontSize: 20 }}>Descarga tu lista</h2>
            {GRUPOS.map((g) => <label key={g} className="fv-ck"><input type="checkbox" checked={sel.has(g)} onChange={() => { const s = new Set(sel); if (!s.delete(g)) s.add(g); setSel(s); setBaja(""); }} /><span className={sel.has(g) ? "q on" : "q"}><Ico d={D.ok} t={15} w={3.2} /></span><span style={{ flex: 1 }}>{NOMBRE[g].varios}</span><span className="fv-s" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtNum(c[g])}</span></label>)}
            <div className="fv-seg" style={{ margin: "18px 0 14px" }} role="group" aria-label="Formato">{(["csv", "xlsx"] as const).map((f) => <button key={f} type="button" className={fmt === f ? "on" : ""} aria-pressed={fmt === f} onClick={() => { setFmt(f); setBaja(""); }}>{f === "csv" ? "CSV" : "Excel"}</button>)}</div>
            <button type="button" className="fv-b" style={{ width: "100%", minHeight: 52, fontSize: 16.5 }} disabled={!d || !elegidas || baja === "va"} onClick={() => void descarga()}><Ico d={baja === "hecho" ? D.ok : D.bajar} t={19} w={2.3} />{!elegidas ? "Elige qué descargar" : baja === "va" ? "Preparando…" : baja === "hecho" ? "Descargada" : `Descargar ${nCorreos(elegidas)}`}</button>
            <div className="fv-s" aria-live="polite" style={{ fontSize: 14, textAlign: "center", marginTop: 12, lineHeight: 1.45, overflowWrap: "anywhere" }}>{baja === "hecho" ? archivo : "Con todas tus columnas y una más con el resultado."}</div></section>
          <section className="fv-c" style={{ padding: "22px 24px" }}><h2 style={{ marginBottom: 14, fontSize: 17 }}>O úsala ya en Funny</h2><div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <button type="button" className="fv-g" style={{ justifyContent: "flex-start" }} disabled={!d || !elegidas} onClick={usa(onCampana)}><Ico d={D.camp} t={17} />Llevar a una campaña</button>
            {v.source === "list" && v.list_id && !para ? <div className="fv-s" style={{ fontSize: 14.5, lineHeight: 1.45 }}>El resultado ya está apuntado en los contactos de tu lista.</div>
              : <button type="button" className="fv-g" style={{ justifyContent: "flex-start" }} disabled={!d || !elegidas} onClick={usa(onLista)}><Ico d={D.lista} t={17} />Guardar en Listas</button>}</div></section>
        </aside>
      </div>
    </div>
  );
}
