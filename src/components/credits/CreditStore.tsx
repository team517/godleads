// Tienda de créditos (02-12-2026), según el diseño "Consigue créditos". Ventana centrada (no ocupa toda
// la pantalla): 5 packs en dólares + Enterprise, resumen del pedido y pago con el enlace de Stripe del
// pack. Los créditos los suma el webhook firmado; aquí solo se elige y se va a pagar.
// Créditos ≠ monedas: créditos → procesar leads; monedas → verificar correos y personalizar con IA.
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Crown, ExternalLink, Infinity as InfinityIcon, Layers, Loader2, ShieldCheck, Star, Users, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { PaymentProgress } from "@/components/pricing/PaymentProgress";
import { type PaymentStage } from "@/hooks/usePaymentConfirmation";
import { toast } from "sonner";
import { SparkMark } from "@/components/linkedin/BrandMarks";
import { SparkMark as AppMark } from "@/components/SparkMark";
import { PACKS_CREDITOS, PACK_PRUEBA_CREDITOS, creditPackUrl, esCuentaPruebas, fmtUsd, precioPorMil, type CreditStatus, type PackCreditos } from "@/lib/credits";
import { fmtNum } from "@/lib/coins";
import { cn } from "@/lib/utils";
import goldCoin from "@/assets/credit-coin.webp";

const SALES_URL = "https://calendly.com/onepulso/30min";

/** Montoncito de monedas doradas (más créditos, más monedas). */
export function GoldStack({ n = 2, size = 26 }: { n?: number; size?: number }) {
  const pos = [{ x: 0, y: 0 }, { x: size * 0.32, y: -size * 0.22 }, { x: -size * 0.3, y: -size * 0.3 }, { x: size * 0.05, y: -size * 0.5 }].slice(0, n);
  return (
    <span className="relative inline-flex items-end justify-center" style={{ width: size * 1.8, height: size * 1.55 }} aria-hidden>
      {pos.map((p, i) => (
        <img key={i} src={goldCoin} alt="" draggable={false} className="absolute bottom-0 drop-shadow-[0_3px_5px_rgba(180,120,0,.35)]"
          style={{ width: size, height: size, transform: `translate(${p.x}px, ${p.y}px)`, zIndex: 10 - i }} />
      ))}
    </span>
  );
}

/** Ilustración de la cabecera: monedas doradas con un anillo y destellos. */
function HeroCoins() {
  return (
    <div className="pointer-events-none absolute right-6 top-2 hidden h-[200px] w-[360px] select-none lg:block" aria-hidden>
      <div className="absolute left-1/2 top-1/2 h-36 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-400/30 blur-3xl" />
      <svg className="absolute inset-0" viewBox="0 0 360 200" fill="none">
        <ellipse cx="190" cy="112" rx="168" ry="50" transform="rotate(-14 190 112)" stroke="url(#ring)" strokeWidth="2.5" />
        <defs><linearGradient id="ring" x1="0" x2="360" y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity=".15" /><stop offset=".5" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#c4b5fd" stopOpacity=".5" />
        </linearGradient></defs>
      </svg>
      <img src={goldCoin} alt="" className="absolute left-[92px] top-[86px] w-[104px] -rotate-[14deg] drop-shadow-[0_14px_20px_rgba(150,90,0,.35)]" />
      <img src={goldCoin} alt="" className="absolute left-[214px] top-[80px] w-[100px] rotate-[10deg] drop-shadow-[0_14px_20px_rgba(150,90,0,.35)]" />
      <img src={goldCoin} alt="" className="absolute left-[138px] top-[10px] w-[136px] -rotate-[6deg] drop-shadow-[0_18px_26px_rgba(150,90,0,.4)]" />
      <svg className="absolute left-[78px] top-[20px] h-9 w-9 text-white drop-shadow-[0_0_10px_rgba(255,255,255,.9)]" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c.6 6.5 5.5 11.4 12 12-6.5.6-11.4 5.5-12 12-.6-6.5-5.5-11.4-12-12C6.5 11.4 11.4 6.5 12 0z" /></svg>
      <svg className="absolute left-[56px] top-[64px] h-3.5 w-3.5 text-white/90" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c.6 6.5 5.5 11.4 12 12-6.5.6-11.4 5.5-12 12-.6-6.5-5.5-11.4-12-12C6.5 11.4 11.4 6.5 12 0z" /></svg>
    </div>
  );
}

function PackCard({ p, on, onSelect, onBuy, disabled }: { p: PackCreditos; on: boolean; onSelect: () => void; onBuy: () => void; disabled?: boolean }) {
  const stack = p.credits >= 85_000 ? 4 : p.credits >= 25_000 ? 3 : 2;
  return (
    <div role="button" tabIndex={0} aria-label={`Comprar ${p.name}: ${fmtNum(p.credits)} créditos por ${fmtUsd(p.cents / 100)}`}
      onClick={() => { if (!disabled) onBuy(); }} onMouseEnter={onSelect} onFocus={onSelect}
      onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onBuy(); } }}
      className={cn("relative flex cursor-pointer flex-col rounded-[20px] border-2 bg-white/90 p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-300/50 dark:bg-card/80",
        on ? "border-violet-500 shadow-[0_14px_36px_-16px_rgba(124,58,237,.6)]" : "border-violet-100/80 hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md dark:border-border")}>
      {p.recommended && (
        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11.5px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
          <Star className="h-3 w-3 fill-current" /> Recomendado
        </span>
      )}
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10"><GoldStack n={stack} size={20} /></span>
        <div className="min-w-0 pr-2">
          <p className="text-[19px] font-extrabold tracking-tight text-[#16122e] dark:text-foreground">{p.name}</p>
          <p className="text-[13px] leading-snug text-slate-600 dark:text-muted-foreground">{p.blurb}</p>
        </div>
      </div>
      <div className="mt-3 flex items-baseline gap-2 pl-1">
        <span className="text-[30px] font-extrabold tracking-tight text-[#16122e] dark:text-foreground">{fmtUsd(p.cents / 100)}</span>
        <span className="text-[13px] text-slate-500">pago único</span>
      </div>
      <p className="mt-1 flex items-center gap-2 pl-1 text-[17px] font-bold text-[#16122e] dark:text-foreground">
        <img src={goldCoin} alt="" className="h-6 w-6" /> {fmtNum(p.credits)} créditos
      </p>
      <span className="mt-2.5 w-fit rounded-full bg-emerald-50 px-3 py-1 text-[12.5px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
        {fmtUsd(precioPorMil(p))} por cada 1.000
      </span>
      <span className={cn("mt-4 flex h-11 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition-colors",
        on ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-500/30" : "border border-slate-200 bg-white text-[#16122e] dark:border-border dark:bg-background dark:text-foreground")}>
        {on ? <>Comprar <ArrowRight className="h-4 w-4" strokeWidth={2.6} /></> : "Comprar"}
      </span>
    </div>
  );
}

export function CreditStore({ open, onOpenChange, status, refresh, waitingFromReturn = false }: {
  open: boolean; onOpenChange: (v: boolean) => void; status: CreditStatus | null;
  refresh: () => Promise<CreditStatus | null>;
  /** Vuelve de pagar en Stripe (?creditos=ok): se espera a que el servidor sume los créditos. */
  waitingFromReturn?: boolean;
}) {
  const { user } = useAuth();
  const [sel, setSel] = useState<PackCreditos["id"]>("scale");
  // La cuenta de pruebas ve además el pack «Prueba» (0,60 $) para probar los pagos de verdad.
  const packs = esCuentaPruebas(user?.email) ? [PACK_PRUEBA_CREDITOS, ...PACKS_CREDITOS] : PACKS_CREDITOS;
  const pack = packs.find((p) => p.id === sel) || PACKS_CREDITOS[2];
  // Compra: un clic abre Stripe en otra pestaña y esta ventana espera a ver los créditos en el saldo
  // (los suma el webhook firmado; aquí solo se mira). Igual que la tienda de monedas.
  const [esperando, setEsperando] = useState<PackCreditos | "vuelta" | null>(null);
  const [stage, setStage] = useState<PaymentStage>("esperando");
  const base = useRef<number | null>(null);
  // Vuelta de Stripe: el pago ya está hecho → "¡Pago recibido!" al momento. Por detrás se espera a que
  // el servidor sume los créditos (suele ser en segundos) y se avisa con el saldo nuevo.
  const [sumados, setSumados] = useState(false);
  useEffect(() => { if (open && waitingFromReturn) { setEsperando("vuelta"); setStage("listo"); setSumados(false); } }, [open, waitingFromReturn]);
  useEffect(() => { if (!open) { setEsperando(null); setStage("esperando"); } }, [open]);

  // Mientras paga en la otra pestaña: en cuanto el saldo sube, "¡Pago recibido!" (sin pasos intermedios).
  useEffect(() => {
    if (!open || !esperando || esperando === "vuelta" || stage !== "esperando") return;
    let vivo = true;
    const mirar = async () => {
      const st = await refresh();
      if (!vivo || !st) return;
      if (base.current === null) base.current = st.credits;
      if (st.credits >= base.current + esperando.credits) {
        setSumados(true); setStage("listo");
        toast.success(`¡Pago recibido! Ya tienes ${fmtNum(st.credits)} créditos.`);
      }
    };
    void mirar();
    const t = setInterval(() => void mirar(), 2500);
    const onFocus = () => void mirar();
    window.addEventListener("focus", onFocus);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [open, esperando, stage, refresh]);

  // Tras volver de Stripe: comprobación por detrás (hasta 3 min) de que los créditos ya están en el saldo.
  useEffect(() => {
    if (!open || esperando !== "vuelta" || sumados) return;
    let vivo = true;
    let since = Date.now() - 30 * 60_000;
    try { const saved = JSON.parse(localStorage.getItem("fl:credit-buy") || "null"); if (saved?.at) since = Number(saved.at) - 60_000; } catch { /* sin almacenamiento */ }
    const started = Date.now();
    const mirar = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from("credit_purchases").select("credited_at, created_at").order("created_at", { ascending: false }).limit(1);
      const r = data?.[0];
      const ok = !!r?.credited_at && Date.parse(r.created_at) >= since;
      const st = await refresh();
      if (!vivo) return;
      if (ok) {
        setSumados(true);
        try { localStorage.removeItem("fl:credit-buy"); } catch { /* */ }
        if (st) toast.success(`Créditos sumados: ahora tienes ${fmtNum(st.credits)}.`);
      } else if (Date.now() - started > 3 * 60_000) {
        vivo = false;
      }
    };
    void mirar();
    const t = setInterval(() => { if (vivo) void mirar(); }, 2500);
    return () => { vivo = false; clearInterval(t); };
  }, [open, esperando, sumados, refresh]);

  const buy = (p: PackCreditos) => {
    base.current = status?.credits ?? 0;
    try { localStorage.setItem("fl:credit-buy", JSON.stringify({ at: Date.now(), credits: p.credits })); } catch { /* */ }
    setSel(p.id);
    window.open(creditPackUrl(p, user), "_blank", "noopener");
    setStage("esperando"); setSumados(false);
    setEsperando(p);
  };
  const going = !!esperando && stage === "esperando";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-[1180px] gap-0 overflow-y-auto overflow-x-hidden rounded-[28px] border-white/80 bg-gradient-to-br from-[#f3efff] via-[#faf9ff] to-[#f1f4ff] p-0 shadow-[0_30px_80px_-20px_rgba(76,29,149,0.45)] dark:border-border dark:from-violet-950/50 dark:via-background dark:to-background sm:rounded-[28px] [&>button.absolute]:hidden">
        <div className="relative px-5 pb-6 pt-6 sm:px-9 sm:pb-8 sm:pt-7">
          <HeroCoins />
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Cerrar"
            className="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white bg-white/80 text-[#16122e] shadow-sm hover:bg-white dark:border-border dark:bg-card dark:text-foreground">
            <X className="h-5 w-5" />
          </button>

          <div className="relative flex items-center gap-2"><AppMark size={30} boxed /><span className="text-xl font-bold tracking-tight text-[#16122e] dark:text-foreground">Funnyleads</span></div>
          <div className="relative mt-5 max-w-[620px]">
            <DialogTitle className="text-[28px] font-extrabold leading-tight tracking-tight text-[#16122e] dark:text-foreground sm:text-[34px]">Consigue créditos</DialogTitle>
            <DialogDescription className="mt-1.5 text-[15px] leading-relaxed text-slate-600 dark:text-muted-foreground sm:text-base">
              Usa créditos para sacar y procesar leads con Funnyleads desde tus búsquedas de Apollo: <b className="text-[#16122e] dark:text-foreground">1 crédito = 1 lead</b>.
              <span className="mt-1 block text-[13.5px]">No son las monedas: las monedas son para verificar correos y personalizar con IA.</span>
            </DialogDescription>
          </div>
          <div className="relative mt-4 flex flex-wrap gap-2">
            {[[Users, "1 crédito = 1 lead"], [Layers, "Hasta 50.000 leads por búsqueda"], [InfinityIcon, "Créditos que no caducan"]].map(([Icon, t]) => {
              const I = Icon as typeof Users;
              return <span key={t as string} className="inline-flex items-center gap-2 rounded-xl bg-white/85 px-3.5 py-2 text-[13.5px] font-medium text-[#16122e] shadow-sm ring-1 ring-violet-100 dark:bg-card dark:text-foreground dark:ring-border"><I className="h-4 w-4 text-violet-600" /> {t as string}</span>;
            })}
          </div>
          {status && (
            <p className="relative mt-3 flex items-center gap-1.5 text-[13px] text-slate-600 dark:text-muted-foreground">
              <img src={goldCoin} alt="" className="h-4 w-4" /> Tienes <b className="text-[#16122e] dark:text-foreground">{status.free ? "créditos ilimitados" : `${fmtNum(status.credits)} créditos`}</b>
            </p>
          )}

          {esperando ? (
            <section className="relative mt-6 rounded-[20px] border-2 border-violet-100/80 bg-white/95 px-5 py-8 dark:border-border dark:bg-card">
              <PaymentProgress
                stage={stage}
                reopenUrl={esperando === "vuelta" ? null : creditPackUrl(esperando, user)}
                waitingTitle={esperando === "vuelta" ? "Confirmando tu pago…" : "Esperando tu pago en Stripe…"}
                waitingText={esperando === "vuelta"
                  ? "En cuanto Stripe nos lo confirme, los créditos aparecen en tu saldo (suele ser al momento)."
                  : `Completa el pago de ${fmtNum(esperando.credits)} créditos (${fmtUsd(esperando.cents / 100)}) en la pestaña de Stripe. Se suman solos en cuanto se confirme.`}
                doneTitle="¡Pago recibido! Disfruta de tus créditos"
                doneText={sumados && status
                  ? (status.free ? "Tienes créditos ilimitados." : `Ahora tienes ${fmtNum(status.credits)} créditos.`)
                  : "Los estamos sumando a tu saldo: aparecen en unos segundos, no tienes que hacer nada."}
                doneAction={<button type="button" onClick={() => onOpenChange(false)} className="mt-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-[14px] font-semibold text-white">Empezar a usarlos</button>}
              />
              {stage === "esperando" && (
                <p className="mt-3 text-center text-[12.5px] text-muted-foreground">Tu saldo: {status?.free ? "ilimitados" : fmtNum(status?.credits ?? 0)} créditos · <button type="button" className="font-semibold text-violet-700 hover:underline dark:text-violet-300" onClick={() => setEsperando(null)}>Ver los packs</button></p>
              )}
            </section>
          ) : (
          <div className="relative mt-6 grid gap-5 lg:grid-cols-[1fr_320px]">
            <div role="radiogroup" aria-label="Pack de créditos" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {packs.map((p) => <PackCard key={p.id} p={p} on={p.id === sel} onSelect={() => setSel(p.id)} onBuy={() => buy(p)} disabled={!status} />)}
              <div className="flex flex-col rounded-[20px] border-2 border-violet-100/80 bg-white/90 p-4 dark:border-border dark:bg-card/80">
                <div className="flex items-start gap-3">
                  <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><Crown className="h-6 w-6" /></span>
                  <div><p className="text-[19px] font-extrabold tracking-tight text-[#16122e] dark:text-foreground">Enterprise</p>
                    <p className="text-[13px] leading-snug text-slate-600 dark:text-muted-foreground">A medida, con más volumen y soporte dedicado.</p></div>
                </div>
                <p className="mt-3 pl-1 text-[26px] font-extrabold tracking-tight text-[#16122e] dark:text-foreground">Personalizado</p>
                <p className="mt-1 flex items-center gap-2 pl-1 text-[16px] font-bold text-[#16122e] dark:text-foreground"><img src={goldCoin} alt="" className="h-6 w-6" /> Créditos a medida</p>
                <a href={SALES_URL} target="_blank" rel="noreferrer"
                  className="mt-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-100 pt-0 text-[15px] font-semibold text-violet-700 hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-300">
                  Contactar ventas <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-[20px] border-2 border-violet-100/80 bg-white/90 p-5 dark:border-border dark:bg-card/80">
                <p className="text-[19px] font-extrabold tracking-tight text-[#16122e] dark:text-foreground">Resumen del pedido</p>
                <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-slate-200/80 dark:ring-border">
                  <div className="flex items-center justify-between gap-2 bg-white px-3 py-2.5 dark:bg-background">
                    <span className="flex items-center gap-2 font-bold text-[#16122e] dark:text-foreground"><img src={goldCoin} alt="" className="h-5 w-5" /> {pack.name}</span>
                    <span className="text-[14px] text-slate-600 dark:text-muted-foreground">{fmtNum(pack.credits)} créditos</span>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 px-3 py-2.5 dark:bg-muted/40">
                    <span className="text-[14px] text-slate-600 dark:text-muted-foreground">Pago único</span>
                    <span className="text-[17px] font-extrabold text-[#16122e] dark:text-foreground">{fmtUsd(pack.cents / 100)}</span>
                  </div>
                </div>
                <ul className="mt-4 space-y-2.5 text-[14px] text-[#16122e] dark:text-foreground">
                  {[`${fmtNum(pack.credits)} créditos`, `Hasta ${fmtNum(pack.credits)} leads procesados`, "Desde tus búsquedas de Apollo", "Sin fecha de caducidad"].map((t) => (
                    <li key={t} className="flex items-center gap-2.5"><Check className="h-4 w-4 text-violet-600" strokeWidth={3} /> {t}</li>
                  ))}
                </ul>
                <button type="button" onClick={() => buy(pack)} disabled={going || !status}
                  className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-[15.5px] font-semibold text-white shadow-lg shadow-violet-500/35 transition hover:brightness-110 disabled:opacity-70">
                  {going ? <Loader2 className="h-5 w-5 animate-spin" /> : <>Continuar con el pago <ArrowRight className="h-5 w-5" /></>}
                </button>
              </div>
              <div className="flex items-start gap-3 rounded-[20px] border-2 border-violet-100/80 bg-white/90 p-4 dark:border-border dark:bg-card/80">
                <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><ShieldCheck className="h-5 w-5" /></span>
                <div><p className="font-semibold text-[#16122e] dark:text-foreground">Pago seguro y encriptado</p>
                  <p className="text-[13px] leading-snug text-slate-600 dark:text-muted-foreground">Pagas con Stripe. Tus créditos se añaden en cuanto se confirma el pago.</p></div>
              </div>
            </div>
          </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
