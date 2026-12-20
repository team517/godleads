// «Vídeo» de FunnyMail (bucle CSS de 12 s, mismo estilo que el de Entregabilidad): se elige el pack y se
// confirma el pedido → aparecen los buzones → se configura su DNS (SPF, DKIM, DMARC) → calientan → quedan
// listos y conectados a las campañas. Es una ilustración con datos de ejemplo, no los buzones de nadie.
import { D, GoogleIcon, Ico } from "./icons";
import "./funnymail-video.css";

const BOXES = [
  { mail: "lucia@nexora-mail.com", d: 0 },
  { mail: "pablo@getnexora.com", d: 0.25 },
  { mail: "sara@nexorahq.com", d: 0.5 },
  { mail: "marc@trynexora.com", d: 0.75 },
];
const CURSOR = "M3 2l15 9-6.5 1.5L8.5 19z";

export default function FunnyMailVideo() {
  return (
    <div className="fm-stage" aria-hidden="true">
      <div className="fm-cam">
        <div className="fm-frame">
          <div className="fm-app">
            <div className="fm-rail">
              <img src="/brand/funny-app-icon.webp" alt="" />
              <Ico d={D.search} s={15} />
              <Ico d={D.send} s={15} />
              <Ico d={D.mail} s={15} />
              <Ico d={D.shield} s={15} />
            </div>
            <div className="fm-main">
              <div className="fm-title"><span style={{ color: "#1D33FD", display: "flex" }}><Ico d={D.mail} s={14} w={2.2} /></span>FunnyMail</div>

              {/* Escena 1: el pedido */}
              <div className="fm-order">
                <div className="fm-lab">Tu pedido</div>
                <div className="fm-pack">
                  <span className="fm-g"><GoogleIcon s={18} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b>Pack 15 · Google Workspace</b><small>15 buzones · 5 dominios · tu nombre</small></span>
                  <span className="fm-price">64 €<small>/mes</small></span>
                </div>
                <div className="fm-incl">
                  {["SPF", "DKIM", "DMARC", "Calentamiento"].map((t) => <span key={t}><Ico d={D.check} s={10} w={3} />{t}</span>)}
                </div>
                <span className="fm-cta"><Ico d={D.cart} s={12} w={2.4} />Confirmar pedido</span>
              </div>

              {/* Escena 2: los buzones, su DNS y su calentamiento */}
              <div className="fm-list">
                <div className="fm-lab">Tus buzones nuevos</div>
                {BOXES.map((b) => (
                  <div key={b.mail} className="fm-row" style={{ animationDelay: `${b.d}s` }}>
                    <GoogleIcon s={15} />
                    <span className="fm-mail">{b.mail}</span>
                    <span className="fm-st">
                      <span className="fm-chip fm-c1" style={{ animationDelay: `${b.d}s` }}><span className="fm-spin" />Configurando DNS</span>
                      <span className="fm-chip fm-c2" style={{ animationDelay: `${b.d}s` }}><Ico d={D.flame} s={11} w={2.2} />Calentando<i className="fm-bar"><i style={{ animationDelay: `${b.d}s` }} /></i></span>
                      <span className="fm-chip fm-c3" style={{ animationDelay: `${b.d}s` }}><Ico d={D.check} s={10} w={3} />Lista</span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="fm-toast"><img src="/brand/funny-app-icon.webp" alt="" /><span><b>15 buzones listos</b> y conectados a tus campañas</span></div>
              <svg className="fm-cur" viewBox="0 0 22 22" aria-hidden="true">
                <path d={CURSOR} fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </div>
      <span className="fm-float fm-f1"><Ico d={D.shield} s={13} w={2.2} />SPF · DKIM · DMARC</span>
      <span className="fm-float fm-f2"><Ico d={D.flame} s={13} w={2.2} />Warm-up incluido</span>
    </div>
  );
}
