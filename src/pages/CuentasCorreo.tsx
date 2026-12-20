// Cuentas de correo (18-12-2026): compra, conexión y gestión de buzones, calcado del diseño
// «Funnyleads-cuentas-de-correo-portal». Mis cuentas = buzones reales; Comprar cuentas = tienda sobre la
// API de Zapmail con pago de Stripe; Dominios = SPF/DKIM/DMARC reales; Pedidos (equipo) = solo admins.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { ACCOUNT_COLS, orderStatusText, shop, type AccountRow } from "@/lib/cuentas-correo";
import MisCuentas, { type OrderLite } from "@/components/cuentas-correo/MisCuentas";
import ComprarCuentas, { type Boot, type OrderFull } from "@/components/cuentas-correo/ComprarCuentas";
import Dominios from "@/components/cuentas-correo/Dominios";
import PedidosEquipo from "@/components/cuentas-correo/PedidosEquipo";
import { D, GoogleIcon, Ico, MsIcon } from "@/components/cuentas-correo/icons";
import FunnyMailVideo from "@/components/cuentas-correo/FunnyMailVideo";
import "@/components/cuentas-correo/cuentas-correo.css";

type Tab = "acc" | "buy" | "dom" | "team";
const IN_PROGRESS = ["review", "queued", "buying_domains", "creating", "connecting", "needs_attention"];

/** embedded: pestaña «FunnyMail» dentro de Cuentas email (19-12-2026). Sin «Mis cuentas» propia (la lista
 *  ya está en la otra pestaña): los pedidos en marcha y la recomendación de Funny van arriba. */
export default function CuentasCorreo({ embedded = false, onShowAccounts, switcher }: { embedded?: boolean; onShowAccounts?: () => void; switcher?: ReactNode } = {}) {
  const { user } = useAuth();
  // Solo en desarrollo: se marca antes de pintar las pestañas para que ninguna llame al servidor real.
  if (import.meta.env.DEV && !user && window.location.pathname.startsWith("/_diseno/")) (globalThis as { __MC_DEMO__?: boolean }).__MC_DEMO__ = true;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTabState] = useState<Tab>(() => {
    const allowed: Tab[] = embedded ? ["buy", "dom", "team"] : ["acc", "buy", "dom", "team"];
    const want = params.get("tab") as Tab | null;
    return want && allowed.includes(want) ? want : params.get("pedido") || embedded ? "buy" : "acc";
  });
  const [rows, setRowsState] = useState<AccountRow[] | null>(null);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [orders, setOrders] = useState<OrderFull[]>([]);
  const [orderView, setOrderView] = useState<string | null>(params.get("pedido"));

  const setTab = (t: Tab) => {
    setTabState(t);
    const next = new URLSearchParams(params);
    next.set("tab", t); next.delete("pago");
    if (t !== "buy") next.delete("pedido");
    setParams(next, { replace: true });
  };
  const setRows = useCallback((fn: (r: AccountRow[]) => AccountRow[]) => setRowsState((r) => fn(r || [])), []);

  const loadAccounts = useCallback(async () => {
    if (!user) return;
    const all: AccountRow[] = [];
    for (let off = 0; off < 10000; off += 1000) {
      const { data, error } = await (supabase as any).from("email_accounts_safe").select(ACCOUNT_COLS).eq("user_id", user.id).order("created_at", { ascending: false }).range(off, off + 999);
      if (error) { toast.error("No se pudieron cargar tus buzones"); break; }
      all.push(...((data || []) as AccountRow[]));
      if (!data || data.length < 1000) break;
    }
    setRowsState(all);
  }, [user]);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("mailbox_orders")
      .select("id, status, provider, pack, prewarmed, mailbox_count, monthly_cents, one_time_cents, checkout_url, created_at, add_to_campaigns, domains")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
    setOrders((data || []) as OrderFull[]);
  }, [user]);

  useEffect(() => { void loadAccounts(); void loadOrders(); }, [loadAccounts, loadOrders]);
  // Solo en desarrollo: /_diseno/app/buzones sin sesión enseña los datos del diseño.
  useEffect(() => {
    if (!import.meta.env.DEV || user || !window.location.pathname.startsWith("/_diseno/")) return;
    void import("@/components/cuentas-correo/demo").then((d) => { setRowsState(d.DEMO_ROWS); setBoot(d.DEMO_BOOT); });
  }, [user]);
  useEffect(() => {
    if (!user) return;
    shop<Boot & { ok: boolean }>("bootstrap").then((b) => { if (b?.ok) setBoot(b); }).catch(() => {});
  }, [user]);

  // Vuelta de Stripe.
  useEffect(() => {
    const pago = params.get("pago");
    if (pago === "ok") toast.success("¡Pago recibido! Ya estamos con tu pedido.");
    if (pago === "cancelado") toast.message("Pago cancelado: tu pedido sigue guardado por si quieres terminarlo.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mientras haya un pedido en marcha, se refresca solo (y los buzones, cuando se conectan).
  const active = useMemo(() => orders.filter((o) => IN_PROGRESS.includes(o.status) || (o.status === "awaiting_payment" && o.id === orderView)), [orders, orderView]);
  useEffect(() => {
    if (!active.length) return;
    const t = setInterval(() => { void loadOrders(); }, 10000);
    return () => clearInterval(t);
  }, [active.length, loadOrders]);
  const connecting = orders.some((o) => o.status === "connecting");
  useEffect(() => {
    if (!connecting) return;
    const t = setInterval(() => { void loadAccounts(); }, 30000);
    return () => clearInterval(t);
  }, [connecting, loadAccounts]);

  const domainsCount = useMemo(() => new Set((rows || []).map((r) => r.email.split("@")[1])).size, [rows]);
  const currentOrder = orderView ? orders.find((o) => o.id === orderView) || null : null;
  const lite: OrderLite[] = orders.filter((o) => IN_PROGRESS.includes(o.status)).slice(0, 3);

  const tabs: [Tab, string, string][] = [
    ...(embedded ? [] : [["acc", "Mis cuentas", rows ? String(rows.length) : ""] as [Tab, string, string]]),
    ["buy", "Comprar cuentas", ""],
    ["dom", "Dominios", rows ? String(domainsCount) : ""],
    ...(boot?.isAdmin ? [["team", "Pedidos (equipo)", ""] as [Tab, string, string]] : []),
  ];

  return (
    <div className="mc-page">
      <div className="mc-pad">
        {switcher && <div className="mc-switch">{switcher}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <img src="/brand/funny-app-icon.webp" alt="" width={48} height={48} style={{ width: 48, height: 48, borderRadius: 14, boxShadow: "0 10px 22px var(--dk-s-1d33fd2e)", border: "1px solid var(--dk-l-ececf3)", flex: "none", display: "block" }} />
          <div style={{ flex: 1, minWidth: 260 }}>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-.02em", display: "flex", alignItems: "center", gap: 10 }}>
              FunnyMail
              <span style={{ display: "inline-flex", gap: 6, alignItems: "center", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 999, padding: "4px 10px" }}><GoogleIcon s={16} /><MsIcon s={14} /></span>
            </h1>
            <div style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", marginTop: 2 }}>Compra, conecta y gestiona los buzones desde los que envía Funny. Nosotros nos encargamos del DNS y del calentamiento.</div>
          </div>
          <button type="button" className="ag-ghost" style={{ padding: "10px 14px" }} onClick={() => (onShowAccounts ? onShowAccounts() : navigate("/email-accounts"))}><Ico d={D.link} s={16} w={1.9} />Conectar cuenta propia</button>
          <button type="button" className="ag-btn" onClick={() => { setOrderView(null); setTab("buy"); }}><Ico d={D.cart} s={16} w={2.2} />Comprar cuentas</button>
        </div>
        <div className="mc-tabs" role="tablist">
          {tabs.map(([k, t, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "mc-tab on" : "mc-tab"} onClick={() => setTab(k)}>
              {t}{n ? <span>{n}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {embedded && tab === "buy" && !orderView && (
        <div className="mc-pad" style={{ paddingBottom: 4 }}>
          <div className="fm-hero">
            <div className="fm-hl">
              <h2 className="fm-ht">Buzones listos para enviar. <em>Sin tocar el DNS.</em></h2>
              <div className="fm-hs">Eliges cuántos, con tu nombre y tu dominio. Nosotros los creamos, configuramos SPF, DKIM y DMARC, los calentamos y los conectamos a tus campañas.</div>
              {["Google Workspace o Microsoft 365, como tus leads", "DNS y calentamiento incluidos", "Pago mensual: cancelas cuando quieras"].map((t) => (
                <div key={t} className="fm-hp"><i><Ico d={D.check} s={12} w={3} /></i>{t}</div>
              ))}
            </div>
            <FunnyMailVideo />
          </div>
        </div>
      )}
      {embedded && tab === "buy" && !orderView && (lite.length > 0 || boot?.recommendation) && (
        <div className="mc-pad" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 0, paddingBottom: 0 }}>
          {lite.map((o) => (
            <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 14, borderRadius: 18, padding: "12px 18px", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)" }}>
              <span className="mc-spin" style={{ flex: "none" }} />
              <div style={{ flex: 1, fontSize: 14.5, color: "var(--dk-f-27272a)" }}><b>Pedido en marcha: {o.mailbox_count} buzones.</b> {orderStatusText(o.status)}.</div>
              <button type="button" className="fa-b" onClick={() => { setOrderView(o.id); setTab("buy"); }}>Ver el pedido</button>
            </div>
          ))}
          {boot?.recommendation && (
            <div style={{ display: "flex", alignItems: "center", gap: 14, borderRadius: 18, padding: "14px 18px", background: "linear-gradient(90deg,var(--dk-b-f4f2ff),var(--dk-b-eef6ff))", border: "1px solid var(--dk-l-e1dcff)", flexWrap: "wrap", fontSize: 14.5, lineHeight: 1.5, color: "var(--dk-f-27272a)" }}>
              <b>Funny te recomienda {boot.recommendation.mailboxes} buzones más.</b>
              <span style={{ flex: 1, minWidth: 220 }}>Con ellos {boot.recommendation.campaign ? `«${boot.recommendation.campaign}» y tus otras campañas llegan` : "tus campañas llegan"} a {boot.recommendation.target.toLocaleString("es-ES")} envíos al día sin pasar el límite seguro de ninguna cuenta.</span>
            </div>
          )}
        </div>
      )}
      {tab === "acc" && (
        <MisCuentas rows={rows} setRows={setRows} recommendation={boot?.recommendation || null} activeOrders={lite}
          onBuy={() => { setOrderView(null); setTab("buy"); }} onOpenOrder={(id) => { setOrderView(id); setTab("buy"); }} />
      )}
      {tab === "buy" && (
        <ComprarCuentas boot={boot} order={currentOrder} onGoAcc={() => (embedded && onShowAccounts ? onShowAccounts() : setTab("acc"))}
          onNewOrder={() => { setOrderView(null); const n = new URLSearchParams(params); n.delete("pedido"); n.delete("pago"); setParams(n, { replace: true }); }}
          onCancelled={() => void loadOrders()} />
      )}
      {tab === "dom" && <Dominios />}
      {tab === "team" && boot?.isAdmin && <PedidosEquipo />}
    </div>
  );
}
