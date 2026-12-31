// Funny Verified · pantalla 3: la lista se está verificando.
import { D, Escena, Ico } from "./piezas";
import { cuentas, NOMBRE, GRUPOS, nCorreos, queda, type Verificacion } from "@/lib/funny-verified";
import { fmtNum } from "@/lib/coins";

export function Marcha({ v, parando, onPara, onVolver }: { v: Verificacion; parando: boolean; onPara: () => void; onVolver: () => void }) {
  const c = cuentas(v), t = v.unique_emails, hechos = Math.min(t, Math.max(c.v + c.d + c.n, Math.round((t * v.percent) / 100)));
  return (
    <div className="fv-pad fv-in">
      <button type="button" className="fv-g s" onClick={onVolver} style={{ alignSelf: "flex-start" }}><Ico d={D.atras} w={2.2} />Todas las listas</button>
      <div className="fv-sta"><div style={{ paddingTop: 34 }}><Escena sello={108} style={{ "--p": "50px", "--f": "16.5px", "--g": "16px", "--a": "164px" } as React.CSSProperties} /></div>
        <div className="fv-stp" style={{ padding: "30px 36px 34px" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "8px 26px", flexWrap: "wrap" }}><div className="fv-num fv-big" style={{ fontSize: 92, lineHeight: 0.9 }}>{v.percent} %</div>
            <div style={{ flex: 1, minWidth: 230, paddingBottom: 4 }}><h1 style={{ fontSize: 21, overflowWrap: "anywhere" }}>{parando ? "Deteniendo" : v.status === "sending" && v.error ? "En espera:" : "Verificando"} {v.name}</h1><div aria-live="polite" style={{ fontSize: 16, marginTop: 4 }}>{fmtNum(hechos)} de {nCorreos(t)}. {parando ? "" : queda(v)}</div></div></div>
          <div className="fv-prog" style={{ marginTop: 24 }} role="progressbar" aria-label="Progreso de la verificación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v.percent}><i style={{ width: `${v.percent}%` }} /></div>
          <div className="fv-3 c" style={{ marginTop: 22 }}>{GRUPOS.map((g) => <div key={g} className="fv-cont"><span><i className={g} />{NOMBRE[g].varios}</span><b className="fv-num">{fmtNum(c[g])}</b></div>)}</div>
        </div></div>
      <div className="fv-c fv-cab" style={{ padding: "20px 24px", display: "flex", alignItems: "center", gap: "14px 18px", flexWrap: "wrap" }}><span className="fv-f" style={{ width: 44, height: 44 }}><Ico d={D.campana} t={21} w={1.9} /></span>
        <div style={{ flex: 1, minWidth: 220 }}><b style={{ fontSize: 16.5 }}>Puedes cerrar esta página</b><div className="fv-s" style={{ fontSize: 15, marginTop: 2 }}>La verificación sigue sola{v.notify ? " y, si tienes los avisos activados, te avisamos al terminar." : ". Cuando vuelvas, la tendrás aquí."}</div></div>
        <button type="button" className="fv-g" disabled={parando || (v.status === "sending" && !v.error)} onClick={onPara}><Ico d={D.parar} t={15} w={2.4} />{parando ? "Deteniendo…" : "Detener"}</button></div>
    </div>
  );
}
