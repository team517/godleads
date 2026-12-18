// Panel del equipo (solo admins): saldo de Zapmail, interruptores de la tienda y los pedidos de buzones
// de todos los clientes con sus acciones (aprobar, reintentar, cancelar, dar de baja) y su registro.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { eur, orderStatusText, shop } from "@/lib/cuentas-correo";
import { D, Ico } from "./icons";

type Settings = { sales_enabled: boolean; auto_fulfil: boolean; microsoft_enabled: boolean; prewarmed_enabled: boolean; max_mailboxes_per_order: number; max_daily_spend_usd: number };
type AdminOrder = {
  id: string; status: string; created_at: string; paid_at: string | null; provider: string; pack: string; prewarmed: boolean; mailbox_count: number;
  monthly_cents: number; one_time_cents: number; subscription_status: string | null; last_error: string | null; client: string; domains: string[];
  cost_monthly_usd: number; cost_upfront_usd: number; warm_until: string | null;
};
type Overview = { settings: Settings; zapmail: { ok: boolean; wallet?: number; autoRecharge?: boolean; workspace?: string; error?: string }; spent24h: number; orders: AdminOrder[] };
type Ev = { at: string; kind: string; message: string; spend_usd: number | null; actor: string | null };

const STATUS_COLOR: Record<string, [string, string]> = {
  review: ["#FFF4E5", "#B45309"], needs_attention: ["#FDECEC", "#B42318"], done: ["#E7F6EE", "#0C7A4B"], cancelled: ["#F4F4F7", "#52525B"],
  awaiting_payment: ["#F4F4F7", "#52525B"],
};

const usd = (v: number) => (Number(v) || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PedidosEquipo() {
  const [data, setData] = useState<Overview | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    const r = await shop<Overview & { ok: boolean; error?: string }>("admin_overview").catch(() => null);
    if (!r?.ok) { toast.error(r?.error || "No se pudo cargar"); return; }
    setData(r);
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const setSetting = async (patch: Partial<Settings>) => {
    const r = await shop<{ ok: boolean; settings?: Settings }>("admin_settings", { patch }).catch(() => null);
    if (!r?.ok) { toast.error("No se pudo guardar"); return; }
    setData((d) => (d && r.settings ? { ...d, settings: r.settings } : d));
  };

  const act = async (o: AdminOrder, op: string) => {
    if (op === "remove") {
      const ok = await confirm({
        title: "¿Dar de baja estos buzones?",
        description: `Zapmail borrará los ${o.mailbox_count} buzones de ${o.client} al renovar y dejan de enviar ya. No se puede deshacer desde aquí.`,
        confirmText: "Dar de baja", destructive: true,
      });
      if (!ok) return;
    }
    if (op === "approve") {
      const ok = await confirm({
        title: "¿Montar este pedido en Zapmail?",
        description: `Se gastará del saldo de Zapmail unos ${usd(o.cost_upfront_usd)} $ ahora (dominios y primer mes) y unos ${usd(o.cost_monthly_usd)} $ al mes. Es una compra real.`,
        confirmText: "Aprobar y montar",
      });
      if (!ok) return;
    }
    setBusy(o.id);
    const r = await shop<{ ok: boolean; error?: string }>("admin_order", { id: o.id, op }).catch(() => ({ ok: false, error: "Error de red" }));
    setBusy(null);
    if (!r.ok) { toast.error(r.error || "No se pudo"); return; }
    toast.success("Hecho");
    void load();
    if (open === o.id) void showEvents(o.id, true);
  };

  const showEvents = async (id: string, keep = false) => {
    if (open === id && !keep) { setOpen(null); return; }
    setOpen(id); setEvents(null);
    const r = await shop<{ ok: boolean; events?: Ev[] }>("admin_events", { id }).catch(() => null);
    setEvents(r?.events || []);
  };

  if (!data) return <div className="mc-body"><div className="mc-card mc-shim" style={{ height: 240 }} /></div>;
  const s = data.settings, z = data.zapmail;
  const sw = (k: keyof Settings, label: string, sub: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid #ECECF2", borderRadius: 14, padding: "12px 14px" }}>
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{label}</b><span style={{ fontSize: 12.5, color: "#71717A" }}>{sub}</span></span>
      <button type="button" className={s[k] ? "ag-sw on" : "ag-sw off"} onClick={() => setSetting({ [k]: !s[k] } as Partial<Settings>)} aria-label={label}><i /></button>
    </div>
  );

  return (
    <div className="mc-body">
      <div className="mc-stats">
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: z.ok ? "#E7F6EE" : "#FDECEC", color: z.ok ? "#16A34A" : "#B42318" }}><Ico d={D.wallet} s={15} /></span>Saldo en Zapmail</span>
          <b>{z.ok ? `${usd(z.wallet ?? 0)} $` : "—"}</b>
          <span style={{ fontSize: 13, color: z.ok && (z.wallet ?? 0) < 50 ? "#B42318" : "#52525B" }}>
            {z.ok ? `${z.workspace || ""} · recarga automática ${z.autoRecharge ? "sí" : "no"}${(z.wallet ?? 0) < 50 ? " · recárgalo en Zapmail" : ""}` : `API: ${z.error}`}
          </span>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "#F1EEFF", color: "#6A1BFD" }}><Ico d={D.card} s={15} /></span>Gastado hoy</span>
          <b>{usd(data.spent24h)} $</b>
          <span style={{ fontSize: 13, color: "#52525B" }}>tope: {s.max_daily_spend_usd} $ cada 24 h</span>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "#FFF4E5", color: "#F97316" }}><Ico d={D.box} s={15} /></span>Por revisar</span>
          <b>{data.orders.filter((o) => o.status === "review" || o.status === "needs_attention").length}</b>
          <span style={{ fontSize: 13, color: "#52525B" }}>pagados o con aviso</span>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "#E7F6EE", color: "#16A34A" }}><Ico d={D.check} s={15} /></span>Ingresos al mes</span>
          <b>{eur(data.orders.filter((o) => ["active", "trialing", "past_due"].includes(o.subscription_status || "") && o.status !== "cancelled").reduce((t, o) => t + o.monthly_cents, 0))}</b>
          <span style={{ fontSize: 13, color: "#52525B" }}>de pedidos activos</span>
        </div>
      </div>

      <div className="mc-card" style={{ padding: "18px 20px" }}>
        <b style={{ fontSize: 17 }}>Tienda</b>
        <div className="mc-grid2">
          {sw("sales_enabled", "Venta abierta", "Los clientes pueden comprar y pagar")}
          {sw("auto_fulfil", "Montar solo tras el pago", "Si está apagado, cada pedido pagado espera tu «Aprobar»")}
          {sw("microsoft_enabled", "Microsoft 365", "Solo si tu cuenta de Zapmail permite elegir proveedor por dominio")}
          {sw("prewarmed_enabled", "Pre-calentadas", "Planes pre-calentados de Zapmail (39 $ el primer mes por dominio)")}
        </div>
      </div>

      <div className="mc-card" style={{ overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px" }}>
          <b style={{ fontSize: 17 }}>Pedidos de buzones</b>
          <button type="button" className="fa-b" style={{ marginLeft: "auto" }} onClick={() => void load()}><Ico d={D.refresh} s={14} />Actualizar</button>
        </div>
        {data.orders.length === 0 && <div style={{ padding: "20px 18px", color: "#71717A", borderTop: "1px solid #F1F1F6" }}>Aún no hay pedidos.</div>}
        {data.orders.map((o) => {
          const c = STATUS_COLOR[o.status] || ["#EEF0FF", "#1D33FD"];
          const margin = o.monthly_cents / 100 - o.cost_monthly_usd * 0.93;
          return (
            <div key={o.id}>
              <div className="mc-admin-row">
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: "block" }}>{o.client}</b>
                  <span style={{ fontSize: 12.5, color: "#8A8A96" }}>{o.mailbox_count} buzones · {o.provider}{o.prewarmed ? " · pre-calentadas" : ""} · {new Date(o.created_at).toLocaleDateString("es-ES")}</span>
                </span>
                <span className="mc-hide-sm" style={{ fontSize: 13 }}>{eur(o.monthly_cents)}/mes<br /><span style={{ color: margin >= 0 ? "#0C7A4B" : "#B42318" }}>margen ≈ {margin.toFixed(0)} €</span></span>
                <span className="mc-hide-sm" style={{ fontSize: 12.5, color: "#52525B", overflow: "hidden", textOverflow: "ellipsis" }} title={o.domains.join(", ")}>{o.domains.slice(0, 2).join(", ")}{o.domains.length > 2 ? ` +${o.domains.length - 2}` : ""}</span>
                <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span className="mc-chip" style={{ background: c[0], color: c[1], alignSelf: "flex-start" }}>{o.status === "review" ? "Por aprobar" : orderStatusText(o.status)}</span>
                  {o.subscription_status && o.subscription_status !== "active" && <span style={{ fontSize: 12, color: "#B42318" }}>Stripe: {o.subscription_status}</span>}
                </span>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  {o.status === "review" && <button type="button" className="fa-b p" disabled={busy === o.id} onClick={() => act(o, "approve")}>Aprobar</button>}
                  {o.status === "needs_attention" && <button type="button" className="fa-b p" disabled={busy === o.id} onClick={() => act(o, "retry")}>Reintentar</button>}
                  {["review", "needs_attention", "queued"].includes(o.status) && <button type="button" className="fa-b" disabled={busy === o.id} onClick={() => act(o, "cancel")}>Cancelar</button>}
                  {["creating", "connecting", "warming", "done", "needs_attention"].includes(o.status) && <button type="button" className="fa-b warn" disabled={busy === o.id} onClick={() => act(o, "remove")}>Dar de baja</button>}
                  <button type="button" className="fa-b" onClick={() => showEvents(o.id)}>{open === o.id ? "Ocultar" : "Registro"}</button>
                </span>
              </div>
              {o.last_error && o.status === "needs_attention" && <div className="mc-note err" style={{ margin: "0 18px 10px" }}>{o.last_error}</div>}
              {open === o.id && (
                <div style={{ margin: "0 18px 14px", border: "1px solid #ECECF2", borderRadius: 12, padding: "8px 12px", maxHeight: 280, overflow: "auto", fontSize: 13 }}>
                  {!events && <span className="mc-spin" />}
                  {events?.map((e, i) => (
                    <div key={i} style={{ display: "flex", gap: 10, padding: "5px 0", borderBottom: "1px solid #F4F4F8" }}>
                      <span style={{ color: "#8A8A96", whiteSpace: "nowrap" }}>{new Date(e.at).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                      <span style={{ flex: 1 }}>{e.message}{e.spend_usd ? <b> · {usd(Number(e.spend_usd))} $</b> : null}</span>
                      <span style={{ color: "#A1A1AA" }}>{e.actor}</span>
                    </div>
                  ))}
                  {events && !events.length && <span style={{ color: "#71717A" }}>Sin registro.</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
