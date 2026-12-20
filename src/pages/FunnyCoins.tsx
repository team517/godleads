// Funny Coins (19-12-2026): la tienda de coins y lo que cuesta cada cosa, calcado del diseño
// «Funnyleads-funny-coins-portal». Packs y costes salen de supabase/functions/_shared/funny-coins.ts;
// el pago es un enlace de Stripe (buyFunnyPack) y a la vuelta (?monedas=ok) se refresca el saldo.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { fmtCoste, fmtNum, useCoinStatus } from "@/lib/coins";
import { buyFunnyPack } from "@/lib/funny-coins";
import { COSTES_FUNNY, GRATIS_FUNNY, PACKS_FUNNY, coinsDelPack, eurPorCoin, type PackFunny } from "../../supabase/functions/_shared/funny-coins";
import { FunnyBill, FunnyBillBig, PackBills } from "@/components/funny-coins/FunnyBill";
import CoinsVideo from "@/components/funny-coins/CoinsVideo";
import { D, Ico } from "@/components/funny-coins/icons";
import "@/components/funny-coins/funny-coins.css";

// Icono y colores de cada fila de «Qué cuesta cada cosa» (por clave; lo desconocido, gris).
const PAID_ICON: Record<string, [string, string, string]> = {
  linkedin: [D.linkedin, "var(--dk-b-eef0ff)", "var(--dk-f-1d33fd)"],
  verify: [D.shieldCheck, "var(--dk-b-e7f6ee)", "var(--dk-f-16a34a)"],
  apollo: [D.user, "var(--dk-b-fff4e5)", "var(--dk-f-f97316)"],
  ai: [D.sparkle, "var(--dk-b-f1eeff)", "var(--dk-f-6a1bfd)"],
};
const FREE_ICON: Record<string, string> = { dups: D.copy, unused: D.undo, campaigns: D.send, unibox: D.inbox };
const GREY: [string, string] = ["var(--dk-b-f4f4f7)", "var(--dk-f-52525b)"];

const euros = (cents: number) => (cents / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 });

export default function FunnyCoins() {
  // Solo en desarrollo: /_diseno/… enseña el saldo del diseño sin llamar al servidor.
  const demo = import.meta.env.DEV && window.location.pathname.startsWith("/_diseno/");
  const { status: live, refresh } = useCoinStatus(!demo);
  const [demoAdded, setDemoAdded] = useState(0);
  const status = demo ? { coins: 12_000 + demoAdded, free: false } : live;

  const rec = Math.max(0, PACKS_FUNNY.findIndex((p) => p.recommended));
  const [pk, setPk] = useState(rec);
  const [doneI, setDoneI] = useState<number | null>(null);

  // Vuelta de Stripe: aviso y saldo refrescado cada 3 s (10 veces como mucho, o hasta que suba).
  const [paid] = useState(() => new URLSearchParams(window.location.search).get("monedas") === "ok");
  const startCoins = useRef<number | null>(null);
  if (startCoins.current == null && live) startCoins.current = live.coins;
  useEffect(() => {
    if (!paid) return;
    const clean = () => {
      const u = new URL(window.location.href);
      if (!u.searchParams.has("monedas")) return;
      u.searchParams.delete("monedas");
      window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    };
    if (demo) { clean(); return; }
    let n = 0;
    let busy = false;
    const t = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      n += 1;
      const st = await refresh();
      busy = false;
      const grew = !!st && startCoins.current != null && st.coins > startCoins.current;
      if (n >= 10 || grew) { window.clearInterval(t); clean(); }
    }, 3000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPack = (e: MouseEvent, i: number, p: PackFunny) => {
    const onBuy = (e.target as HTMLElement).closest(".buy") || e.detail === 0; // clic en el botón o teclado
    if (pk !== i || !onBuy) { setPk(i); return; }
    if (demo) { setDoneI(i); setDemoAdded((a) => a + coinsDelPack(p)); return; }
    buyFunnyPack(p);
  };

  const bal = status ? (status.free ? "∞" : fmtNum(status.coins)) : "—";

  return (
    <div className="fc-page">
      <div className="fc-head">
        <FunnyBillBig w={64} h={34} shadow="0 4px 6px" />
        <div style={{ flex: 1, minWidth: 240 }}>
          <h1>Funny Coins</h1>
          <div className="sub">Compra coins y mira qué cuesta cada cosa.</div>
        </div>
        <div className="fc-bal">
          <FunnyBill size={48} />
          <b>{bal}</b>
          <span className="l">{status?.free ? "ilimitadas" : "disponibles"}</span>
        </div>
      </div>

      <div className="fc-body">
        {paid && (
          <div className="fc-ok" role="status"><i><Ico d={D.check} s={13} w={3} /></i>Pago recibido. Tus coins aparecen en unos segundos.</div>
        )}

        <div className="cs-hero">
          <div className="cs-l">
            <h2 className="cs-t">Pagas por leads que sirven. <em>Nada más.</em></h2>
            <div className="cs-s">Cada lead de LinkedIn o email verificado gasta 1 coin. Si el lead ya lo tenías, no se cobra.</div>
            {["Ves el coste antes de guardar o verificar", "Las coins no caducan", "Campañas y Unibox, siempre gratis"].map((t) => (
              <div key={t} className="cs-pt"><i><Ico d={D.check} s={12} w={3} /></i>{t}</div>
            ))}
          </div>
          <CoinsVideo />
        </div>

        <div>
          <h2 className="cs-sec">Tienda</h2>
          <div className="cs-sub">Cuantas más compras, más coins de regalo.</div>
          <div className="cs-packs">
            {PACKS_FUNNY.map((p, i) => (
              <button key={p.id} type="button" className={pk === i ? "cs-pack on" : "cs-pack"} aria-pressed={pk === i} onClick={(e) => onPack(e, i, p)}>
                {p.recommended && <span className="cs-pop">Más elegido</span>}
                <span className="cs-price">{euros(p.cents)}<small> €</small></span>
                <span className="cs-per">{eurPorCoin(p)} por coin</span>
                <span className="cs-vis"><PackBills coins={p.coins} tag={p.tag} /></span>
                <span className="amt">{fmtNum(p.coins)}</span>
                <span className="u">coins</span>
                {p.bonus > 0 ? <span className="gift">+{fmtNum(p.bonus)} de regalo</span> : <span className="gift no">Sin regalo</span>}
                {doneI === i
                  ? <span className="buy cs-ok">✓ Añadidas</span>
                  : <span className="buy">{pk === i ? "Comprar" : "Elegir"}</span>}
              </button>
            ))}
          </div>
          <div className="fc-note">Precios sin IVA. Pago único, sin permanencia.</div>
        </div>

        <div className="co-card">
          <h2 className="cs-sec">Qué cuesta cada cosa</h2>
          <div className="cs-sub">Lo que no sirve, no se cobra.</div>
          <div className="cs-costs">
            <div>
              {COSTES_FUNNY.map((c) => {
                const [d, bg, fg] = PAID_ICON[c.key] || [D.user, ...GREY];
                return (
                  <div key={c.key} className="cs-c">
                    <span className="ic" style={{ background: bg, color: fg }}><Ico d={d} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}><b>{c.label}</b></span>
                    <span className="cs-chip"><FunnyBill size={35} />{fmtCoste(c.coins)}</span>
                  </div>
                );
              })}
            </div>
            <div>
              {GRATIS_FUNNY.map((c) => (
                <div key={c.key} className="cs-c">
                  <span className="ic" style={{ background: GREY[0], color: GREY[1] }}><Ico d={FREE_ICON[c.key] || D.check} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b>{c.label}</b></span>
                  <span className="cs-free">Gratis</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
