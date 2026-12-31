// Funny Verified · pantalla 1: soltar la lista y las que ya has verificado.
import { useRef } from "react";
import { D, Escena, Ico, Sello } from "./piezas";
import { ACEPTA, cuando, cuentas, enMarcha, pct, queda, type Verificacion } from "@/lib/funny-verified";
import { fmtNum } from "@/lib/coins";

const ANCHO = (n: number, t: number) => ({ width: `${t ? (n / t) * 100 : 0}%` });
export const Leyenda = () => <><span className="fv-k"><i className="v" />Válidos</span><span className="fv-k"><i className="d" />Dudosos</span><span className="fv-k"><i className="n" />No válidos</span></>;

function Fila({ v, onAbre, onBorra }: { v: Verificacion; onAbre: () => void; onBorra: () => void }) {
  const va = enMarcha(v), c = cuentas(v), t = v.unique_emails, p = pct(c.v, t), mal = v.status === "error";
  return (
    <tr>
      <th scope="row"><span style={{ display: "flex", alignItems: "center", gap: 13, minWidth: 0 }}>
        {va ? <Sello t={38} /> : <span className="fv-f"><Ico d={D.doc} t={18} w={1.9} /></span>}
        <span style={{ minWidth: 0 }}>
          {mal ? <span style={{ overflowWrap: "anywhere" }}>{v.name}</span> : <button type="button" className="fv-nom" onClick={onAbre}>{v.name}</button>}
          {mal ? <span className="fv-sub ro">{v.error?.startsWith("Cancelada") ? "Cancelada" : "No se pudo verificar"}{v.coins_refunded > 0 ? ", coins devueltos" : ""}</span>
            : va && v.status === "sending" && v.error ? <span className="fv-sub az">En espera. Se reintenta sola.</span>
              : va ? <span className="fv-sub az">Verificando<span className="fv-m"> · {v.percent} %</span>. {queda(v)}</span>
              : <span className="fv-sub">{cuando(v.finished_at || v.created_at)}{v.status === "stopped" ? " · Detenida" : ""}<span className="fv-m"> · {p} % válidos</span></span>}
        </span></span></th>
      <td className="fv-h" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtNum(t)}</td>
      <td className="fv-h">{mal ? <span className="fv-s">{v.error?.startsWith("Cancelada") ? "No te ha costado nada" : "Prueba otra vez en un rato"}</span> : <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {va ? <span className="fv-lin"><i style={{ width: `${v.percent}%` }} /></span>
          : <span className="fv-bar" style={{ maxWidth: 210 }}><i className="v" style={ANCHO(c.v, t)} /><i className="d" style={ANCHO(c.d, t)} /><i className="n" style={ANCHO(c.n, t)} /></span>}
        <b style={{ fontSize: 14.5, whiteSpace: "nowrap" }}>{va ? `${v.percent} %` : `${p} % válidos`}</b></span>}</td>
      <td><span className="fv-acs">
        {!mal && <button type="button" className="fv-g s" onClick={onAbre} aria-label={`${va ? "Ver cómo va" : "Ver y descargar"} ${v.name}`}><Ico d={va ? D.ojo : D.bajar} /><span className="fv-h">{va ? "Ver" : "Descargar"}</span></button>}
        {!va && <button type="button" className="fv-g s i" onClick={onBorra} aria-label={`Borrar ${v.name}`} title="Borrar"><Ico d={D.papelera} /></button>}
      </span></td>
    </tr>
  );
}

export function Listado({ todas, error, leyendo, activo, encima, onArchivo, onMisListas, onAbre, onBorra, onReintenta }: {
  todas: Verificacion[] | null; error: boolean; leyendo: boolean; activo: boolean; encima: boolean;
  onArchivo: (f: File) => void; onMisListas: () => void; onAbre: (v: Verificacion) => void; onBorra: (v: Verificacion) => void; onReintenta: () => void;
}) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <div className="fv-pad fv-in">
      <div className="fv-cab2"><Sello t={52} /><div><h1 style={{ fontSize: 28 }}>Funny Verified</h1><p className="fv-s">Comprueba tus correos antes de escribir a nadie.</p></div></div>
      {!activo && <div className="fv-nota" role="status">Funny Verified se está activando. Puedes ir preparando tu lista; en cuanto esté listo podrás verificarla.</div>}
      <div className={encima ? "fv-drop hov" : "fv-drop"}>
        <div className="fv-dz">
          <h2 style={{ fontSize: 36, lineHeight: 1.08, letterSpacing: "-.035em" }}>{leyendo ? "Leyendo tu lista…" : "Suelta aquí tu lista"}</h2>
          <p className="fv-s" style={{ margin: "12px 0 0", fontSize: 16.5, lineHeight: 1.5, maxWidth: 400 }}>Vale un CSV, un Excel o un TXT. Funny encuentra solo la columna del correo.</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 26, alignSelf: "stretch" }}>
            <button type="button" className="fv-b" disabled={leyendo} onClick={() => inp.current?.click()}><Ico d={D.subir} t={18} w={2.2} />Elegir archivo</button>
            <button type="button" className="fv-g" disabled={leyendo} onClick={onMisListas}><Ico d={D.lista} t={17} />Usar una de mis listas</button>
          </div>
          <input ref={inp} type="file" accept={ACEPTA} hidden aria-label="Archivo con tu lista" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onArchivo(f); }} />
        </div>
        <div className="fv-esc"><Escena sello={78} style={{ "--p": "42px", "--f": "14.5px", "--g": "13px", "--a": "118px" } as React.CSSProperties} /></div>
      </div>
      <section className="fv-c" style={{ padding: "22px 0 6px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px 20px", flexWrap: "wrap", padding: "0 24px 18px" }}><h2 style={{ fontSize: 20, flex: 1, minWidth: 160 }}>Tus listas</h2>{!!todas?.length && <span className="fv-h" style={{ display: "flex", gap: 18 }}><Leyenda /></span>}</div>
        {todas?.length ? (
          <table className="fv-t"><thead><tr><th scope="col" style={{ width: "38%" }}>Lista</th><th scope="col" className="fv-h" style={{ width: "12%" }}>Correos</th><th scope="col" className="fv-h" style={{ width: "30%" }}>Resultado</th><th scope="col" style={{ width: "20%" }}><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>{todas.map((v) => <Fila key={v.id} v={v} onAbre={() => onAbre(v)} onBorra={() => onBorra(v)} />)}</tbody></table>
        ) : error ? <div className="fv-vac">No hemos podido cargar tus listas. <button type="button" className="fv-nom fv-az" onClick={onReintenta}>Probar otra vez</button></div>
          : <div className="fv-vac">{todas ? "Aún no has verificado ninguna. La primera saldrá aquí, con su resultado." : "Cargando…"}</div>}
      </section>
    </div>
  );
}
