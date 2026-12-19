// «Vídeo» del hero de Funny Coins: una búsqueda de leads que va gastando coins (bucle CSS de 10 s,
// calcado del diseño). Los leads son de ejemplo.
import alvaro from "@/assets/personas/alvaro.webp";
import sara from "@/assets/personas/sara.webp";
import javier from "@/assets/personas/javier.webp";
import marta from "@/assets/personas/marta.webp";
import david from "@/assets/personas/david.webp";
import { FunnyBill } from "./FunnyBill";
import { D, Ico } from "./icons";

const OK = { background: "#E7F6EE", color: "#0C7A4B" };
const NO = { background: "#F4F4F7", color: "#71717A" };
const ROWS = [
  { img: alvaro, n: "Álvaro Méndez", c: "Kubbo", tag: "✓ verificado", st: OK },
  { img: sara, n: "Sara Prieto", c: "Lumbra", tag: "✓ verificado", st: OK },
  { img: javier, n: "Javier Gil", c: "Tallio", tag: "sin verificar · 0", st: NO },
  { img: marta, n: "Marta Ruiz", c: "Quadrant", tag: "✓ verificado", st: OK },
  { img: david, n: "David Sanz", c: "Bitlane", tag: "✓ verificado", st: OK },
];
const FLY: [number, number][] = [[54, 0], [88, 0.7], [156, 2.1], [190, 2.8]];

export default function CoinsVideo() {
  return (
    <div className="cs-r" aria-hidden="true">
      <div className="cs-cam">
        <div className="cs-frame">
          <div className="cs-app">
            <div className="cs-rail">
              <img src="/brand/funny-logo-f.webp" alt="" />
              <Ico d={D.search} s={15} w={1.9} />
              <Ico d={D.send} s={15} w={1.9} />
              <Ico d={D.users} s={15} w={1.9} />
              <Ico d={D.chart} s={15} w={1.9} />
            </div>
            <div className="cs-main">
              <div className="cs-top">
                <div className="cs-search">
                  <Ico d={D.search} s={12} w={1.9} />
                  <span className="cs-type">CEOs de SaaS en Madrid contratando</span>
                </div>
                <span className="cs-wal">
                  <FunnyBill size={29} />
                  <span className="cs-num"><span><b>12.000</b><b>11.999</b><b>11.998</b><b>11.997</b><b>11.996</b></span></span>
                </span>
              </div>
              <div className="cs-rows">
                {ROWS.map((r, i) => (
                  <div key={r.n} className="cs-row" style={{ animationDelay: `${(i * 0.7).toFixed(2)}s` }}>
                    <img src={r.img} alt="" />
                    <span><span className="n">{r.n}</span> <span className="c">· {r.c}</span></span>
                    <span className="cs-tag" style={r.st}>{r.tag}</span>
                  </div>
                ))}
              </div>
              {FLY.map(([top, delay]) => (
                <span key={top} className="cs-fly" style={{ top, animationDelay: `${delay.toFixed(2)}s` }}>−1 <FunnyBill size={26} /></span>
              ))}
              <div className="cs-toast"><FunnyBill size={26} />4 coins · 1 gratis, no estaba verificado</div>
              <svg className="cs-cur" viewBox="0 0 22 28" aria-hidden="true">
                <path d={D.cursor} fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
