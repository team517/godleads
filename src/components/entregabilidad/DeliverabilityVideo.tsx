// «Vídeo» del hero de Entregabilidad (bucle CSS de 11 s, calcado del diseño): se escribe el asunto,
// se pulsa «Probar», cada proveedor pasa de «Enviando…» a su carpeta y sale la nota. Es una
// ilustración con datos de ejemplo, no el resultado de nadie.
import { D, Ico, ProviderLogo } from "./icons";

const OK = { background: "#E7F6EE", color: "#0C7A4B" };
const PROMO = { background: "#FFF4E5", color: "#B45309" };
const ROWS = [
  { p: "Gmail", res: "✓ Bandeja de entrada", st: OK, row: 0, chip: 0 },
  { p: "Outlook", res: "✓ Bandeja de entrada", st: OK, row: 0.35, chip: 0.56 },
  { p: "Yahoo", res: "✓ Bandeja de entrada", st: OK, row: 0.7, chip: 1.12 },
  { p: "iCloud", res: "Promociones", st: PROMO, row: 1.05, chip: 1.68 },
];
const ENVS: Array<[string, number]> = [["translate(-60px,50px)", 0], ["translate(-68px,86px)", 0.12], ["translate(-76px,122px)", 0.24], ["translate(-84px,158px)", 0.36]];

export default function DeliverabilityVideo() {
  return (
    <div className="cs-r" aria-hidden="true">
      <div className="cs-cam ev-cam">
        <div className="cs-frame">
          <div className="cs-app">
            <div className="cs-rail">
              <img src="/brand/funny-logo-f.webp" alt="" />
              <Ico d={D.search} s={15} />
              <Ico d={D.send} s={15} />
              <Ico d={D.shield} s={15} />
              <Ico d={D.chart} s={15} />
            </div>
            <div className="cs-main">
              <div className="ev-title"><span style={{ color: "#1D33FD", display: "flex" }}><Ico d={D.shield} s={14} w={2.2} /></span>Entregabilidad</div>
              <div className="ev-lab">Asunto</div>
              <div className="cs-search"><span className="ev-type">Una idea para Kubbo 👋</span></div>
              <div className="ev-bar">
                <span>Desde lucia@nexora.es · buzones de prueba</span>
                <span className="ev-btn"><Ico d={D.shield} s={11} w={2.4} />Probar</span>
              </div>
              <div className="ev-rows">
                {ROWS.map((r) => (
                  <div key={r.p} className="ev-row" style={{ animationDelay: `${r.row}s` }}>
                    <ProviderLogo provider={r.p} size={r.p === "Outlook" ? 17 : 18} />
                    <span>{r.p}</span>
                    <span className="ev-st">
                      <span className="en-chip ev-w" style={{ background: "#F4F4F7", color: "#71717A", animationDelay: `${r.chip}s` }}><span className="en-spin" />Enviando…</span>
                      <span className="en-chip ev-d" style={{ ...r.st, animationDelay: `${r.chip}s` }}>{r.res}</span>
                    </span>
                  </div>
                ))}
              </div>
              {ENVS.map(([to, delay]) => (
                <span key={to} className="ev-env" style={{ left: "82%", top: 80, ["--to" as string]: to, animationDelay: `${delay}s` }}>
                  <Ico d={D.mail} s={14} w={2} />
                </span>
              ))}
              <div className="ev-score">Entregabilidad <b>96</b>/100</div>
              <svg className="ev-cur" viewBox="0 0 22 28" aria-hidden="true">
                <path d={D.cursor} fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
