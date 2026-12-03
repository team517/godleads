// Cuenta extra de WhatsApp / LinkedIn (03-12-2026). Sale dentro de la ventana de conectar cuando el plan
// ya no da para más: se añade a la suscripción (15 $/mes) con un clic y se sigue conectando.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { CUENTA_EXTRA_USD, type Plazas } from "@/lib/channel-seats";

const TXT = {
  whatsapp: { uno: "número de WhatsApp", varios: "números de WhatsApp", otro: "otro número", color: "#25D366" },
  linkedin: { uno: "cuenta de LinkedIn", varios: "cuentas de LinkedIn", otro: "otra cuenta", color: "#0A66C2" },
} as const;

export function ExtraSeatOffer({ seats, buy, onBought }: {
  seats: Plazas;
  buy: () => Promise<{ seats: Plazas }>;
  onBought: (seats: Plazas) => void;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const t = TXT[seats.canal];
  const incl = `${seats.included} ${seats.included === 1 ? t.uno : t.varios}`;

  const go = async () => {
    setBusy(true);
    try {
      const r = await buy();
      toast.success(`Listo: ya puedes conectar ${t.otro}`, { description: `Se ha añadido a tu suscripción (${CUENTA_EXTRA_USD} $/mes).` });
      onBought(r.seats);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4 py-1">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: t.color }}><Sparkles className="h-5 w-5" /></span>
        <div>
          <h3 className="text-[16px] font-extrabold text-foreground">Ya usas {seats.limit === 1 ? `tu ${t.uno}` : `tus ${seats.limit} ${t.varios}`}</h3>
          <p className="mt-0.5 text-[13.5px] leading-snug text-muted-foreground">
            Tu plan incluye {incl}{seats.extra ? ` y tienes ${seats.extra} extra` : ""}. {seats.can_buy ? `Puedes añadir ${t.otro} cuando quieras.` : "Para conectar más necesitas una suscripción activa."}
          </p>
        </div>
      </div>

      {seats.can_buy ? (
        <>
          <div className="flex items-center justify-between rounded-2xl border border-border/60 bg-muted/30 px-4 py-3">
            <div className="text-[13.5px] font-semibold text-foreground">{t.otro[0].toUpperCase() + t.otro.slice(1)} más</div>
            <div className="text-right"><span className="text-[20px] font-extrabold text-foreground">{CUENTA_EXTRA_USD} $</span><span className="text-[12.5px] text-muted-foreground"> /mes</span></div>
          </div>
          <button type="button" onClick={() => void go()} disabled={busy}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white transition hover:brightness-110 disabled:opacity-60" style={{ background: t.color }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Añadir {t.otro} · {CUENTA_EXTRA_USD} $/mes
          </button>
          <p className="text-[12px] leading-snug text-muted-foreground">
            Se suma a tu suscripción con tu método de pago de siempre. Hoy solo se cobra la parte que queda de este periodo, y la factura aparece en Ajustes → Plan → Facturación. Si desconectas la cuenta, dejas de pagarla.
          </p>
        </>
      ) : (
        <button type="button" onClick={() => navigate("/settings?tab=plan")}
          className="h-11 w-full rounded-xl bg-primary text-[15px] font-bold text-primary-foreground hover:brightness-110">Ver planes</button>
      )}
    </div>
  );
}
