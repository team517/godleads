// «Mis cuentas»: los buzones reales del cliente (calcado del diseño CuentasCorreo).
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  accountState, accountStats, healthOf, orderStatusText, providerLabel, providerOf, readyText, SHOP, type AccountRow,
} from "@/lib/cuentas-correo";
import { D, FUNNY_ICON, GoogleIcon, Ico, MsIcon, ProvIcon } from "./icons";

type Filter = "all" | "g" | "m" | "warm" | "pause";
const PAGE = 100;

export type OrderLite = { id: string; status: string; mailbox_count: number; provider: string; created_at: string };

export default function MisCuentas(props: {
  rows: AccountRow[] | null; setRows: (fn: (r: AccountRow[]) => AccountRow[]) => void;
  recommendation: { mailboxes: number; campaign: string | null; target: number } | null;
  activeOrders: OrderLite[]; onBuy: () => void; onOpenOrder: (id: string) => void;
}) {
  const { rows, setRows, recommendation, activeOrders, onBuy, onOpenOrder } = props;
  const navigate = useNavigate();
  const [fl, setFl] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [menu, setMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const stats = useMemo(() => accountStats(rows || []), [rows]);
  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows || []).filter((a) => {
      const p = providerOf(a.smtp_host), st = accountState(a).state;
      if (fl === "g" && p !== "google") return false;
      if (fl === "m" && p !== "microsoft") return false;
      if (fl === "warm" && st !== "warm") return false;
      if (fl === "pause" && st !== "pause") return false;
      return !t || a.email.toLowerCase().includes(t) || `${a.first_name || ""} ${a.last_name || ""}`.toLowerCase().includes(t);
    });
  }, [rows, fl, q]);

  const flip = async (a: AccountRow) => {
    const pausing = !a.sending_paused_at;
    const value = pausing ? new Date().toISOString() : null;
    setBusy((b) => new Set(b).add(a.id));
    setRows((r) => r.map((x) => (x.id === a.id ? { ...x, sending_paused_at: value } : x)));
    const { error } = await supabase.from("email_accounts").update({ sending_paused_at: value } as any).eq("id", a.id);
    setBusy((b) => { const n = new Set(b); n.delete(a.id); return n; });
    if (error) {
      setRows((r) => r.map((x) => (x.id === a.id ? { ...x, sending_paused_at: a.sending_paused_at } : x)));
      toast.error("No se pudo cambiar el buzón");
      return;
    }
    toast.success(pausing ? `${a.email} en pausa: no enviará campañas` : `${a.email} vuelve a enviar`);
  };

  const filters: [Filter, string][] = [["all", "Todas"], ["g", "Google"], ["m", "Microsoft"], ["warm", "Calentando"], ["pause", "Pausadas"]];

  return (
    <div className="mc-body">
      <div className="mc-stats">
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)" }}><Ico d={D.mail} s={15} /></span>Buzones activos</span>
          <b>{rows ? stats.active.toLocaleString("es-ES") : "—"}</b>
          <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--dk-f-52525b)", flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><GoogleIcon s={14} />{stats.google} Google</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><MsIcon s={12} />{stats.microsoft} Microsoft</span>
            {stats.other > 0 && <span>{stats.other} SMTP</span>}
          </span>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)" }}><Ico d={D.send} s={15} /></span>Capacidad diaria</span>
          <b>{rows ? stats.capacity.toLocaleString("es-ES") : "—"}</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-52525b)" }}>emails al día · límite seguro</span>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-16a34a)" }}><Ico d={D.shield} s={15} /></span>Salud media</span>
          <b>{stats.health == null ? "—" : `${stats.health} %`}</b>
          <div className="mc-bar"><i style={{ width: `${stats.health ?? 0}%`, background: "linear-gradient(90deg,var(--dk-b-22c55e),var(--dk-b-16a34a))" }} /></div>
        </div>
        <div className="mc-stat">
          <span className="l"><span className="mc-ico" style={{ background: "var(--dk-b-fff4e5)", color: "var(--dk-f-f97316)" }}><Ico d={D.flame} s={15} /></span>Calentando</span>
          <b>{rows ? stats.warming : "—"}</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-52525b)" }}>{readyText(stats.readyAt)}</span>
        </div>
      </div>

      {activeOrders.map((o) => (
        <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 14, borderRadius: 18, padding: "12px 18px", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)" }}>
          <span className="mc-spin" style={{ flex: "none" }} />
          <div style={{ flex: 1, fontSize: 14.5, color: "var(--dk-f-27272a)" }}><b>Pedido en marcha: {o.mailbox_count} buzones.</b> {orderStatusText(o.status)}.</div>
          <button type="button" className="fa-b" onClick={() => onOpenOrder(o.id)}>Ver el pedido</button>
        </div>
      ))}

      {recommendation && (
        <div style={{ display: "flex", alignItems: "center", gap: 14, borderRadius: 18, padding: "14px 18px", background: "linear-gradient(90deg,var(--dk-b-f4f2ff),var(--dk-b-eef6ff))", border: "1px solid var(--dk-l-e1dcff)", flexWrap: "wrap" }}>
          <img src={FUNNY_ICON} alt="" style={{ width: 40, height: 40, borderRadius: 12, boxShadow: "0 8px 18px var(--dk-s-1d33fd40)" }} />
          <div style={{ flex: 1, minWidth: 220, fontSize: 14.5, lineHeight: 1.5, color: "var(--dk-f-27272a)" }}>
            <b>Funny te recomienda {recommendation.mailboxes} buzones más.</b>{" "}
            Con ellos {recommendation.campaign ? `«${recommendation.campaign}» y tus otras campañas llegan` : "tus campañas llegan"} a {recommendation.target.toLocaleString("es-ES")} envíos al día sin pasar el límite seguro de ninguna cuenta.
          </div>
          <button type="button" className="fa-b p" onClick={onBuy}><Ico d={D.cart} s={15} w={2.2} />Comprarlos</button>
        </div>
      )}

      <div className="mc-card" style={{ overflow: "visible" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", flexWrap: "wrap" }}>
          <b style={{ fontSize: 17 }}>Tus buzones</b>
          <div className="mc-seg" style={{ marginLeft: 8 }}>
            {filters.map(([k, t]) => <button key={k} type="button" className={fl === k ? "on" : ""} onClick={() => { setFl(k); setLimit(PAGE); }}>{t}</button>)}
          </div>
          <label className="mc-search">
            <Ico d={D.search} s={15} w={1.9} />
            <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Buscar buzón o dominio" aria-label="Buscar buzón o dominio" />
          </label>
        </div>
        <div className="mc-row h">
          <span>BUZÓN</span><span className="mc-hide-sm mc-hide-md">PROVEEDOR</span><span>ESTADO</span><span className="mc-hide-sm">SALUD</span><span className="mc-hide-sm">ENVÍOS HOY</span><span>ACTIVA</span><span className="mc-hide-sm" />
        </div>
        {!rows && Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="mc-row"><span className="mc-shim" style={{ height: 18 }} /><span className="mc-shim mc-hide-sm mc-hide-md" style={{ height: 14 }} /><span className="mc-shim" style={{ height: 14 }} /><span className="mc-hide-sm" /><span className="mc-hide-sm" /><span /><span className="mc-hide-sm" /></div>
        ))}
        {rows && visible.length === 0 && (
          <div style={{ padding: "28px 18px", textAlign: "center", color: "var(--dk-f-71717a)", fontSize: 14.5, borderTop: "1px solid var(--dk-l-f1f1f6)" }}>
            {rows.length === 0 ? <>Aún no tienes buzones. <button type="button" className="fa-b p" style={{ marginLeft: 8 }} onClick={onBuy}>Comprar cuentas</button></> : "Ningún buzón coincide con el filtro."}
          </div>
        )}
        {visible.slice(0, limit).map((a) => {
          const p = providerOf(a.smtp_host);
          const st = accountState(a);
          const h = healthOf(a);
          const on = !a.sending_paused_at;
          const lim = Math.max(1, a.daily_limit || 0);
          const sent = on ? a.sent_today || 0 : 0;
          const S = st.state === "pause" ? ["Pausada", "var(--dk-b-f4f4f7)", "var(--dk-f-52525b)"] : st.state === "off" ? ["Sin conexión", "var(--dk-b-fdecec)", "var(--dk-f-b42318)"]
            : st.state === "warm" ? [`Calentando · ${st.warmPct} %`, "var(--dk-b-fff4e5)", "var(--dk-f-b45309)"] : ["Activa", "var(--dk-b-e7f6ee)", "var(--dk-f-0c7a4b)"];
          const name = [a.first_name, a.last_name].filter(Boolean).join(" ");
          return (
            <div key={a.id} className="mc-row">
              <span style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <span className="mc-logo"><ProvIcon p={p} s={19} /></span>
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.email}</b>
                  <span style={{ display: "block", fontSize: 12.5, color: "var(--dk-f-8a8a96)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name ? `${name} · ` : ""}{a.email.split("@")[1]}</span>
                </span>
              </span>
              <span className="mc-hide-sm mc-hide-md" style={{ fontSize: 13.5, color: "var(--dk-f-3f3f46)" }}>{providerLabel(p)}</span>
              <span style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <span className="mc-chip" style={{ background: S[1], color: S[2], alignSelf: "flex-start" }}>{S[0]}</span>
                {st.state === "warm" && <div className="mc-bar" style={{ width: 110 }}><i style={{ width: `${st.warmPct}%`, background: "linear-gradient(90deg,var(--dk-b-f59e0b),var(--dk-b-f97316))" }} /></div>}
              </span>
              <span className="mc-hide-sm" style={{ fontWeight: 800, color: h == null || st.state === "warm" ? "var(--dk-f-a1a1aa)" : h >= 95 ? "var(--dk-f-16a34a)" : h >= 85 ? "var(--dk-f-b45309)" : "var(--dk-f-dc2626)" }}>
                {h == null || st.state === "warm" ? "—" : `${h} %`}
              </span>
              <span className="mc-hide-sm" style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13, color: "var(--dk-f-52525b)" }}>
                {sent}/{a.daily_limit || 0}
                <div className="mc-bar"><i style={{ width: `${Math.min(100, Math.round((sent / lim) * 100))}%`, background: "linear-gradient(90deg,var(--dk-b-1d33fd),var(--dk-b-6a1bfd))" }} /></div>
              </span>
              <span>
                <button type="button" className={on ? "ag-sw on" : "ag-sw off"} disabled={busy.has(a.id)} onClick={() => flip(a)} aria-label={on ? `Pausar ${a.email}` : `Activar ${a.email}`} title={on ? "Activa: envía campañas" : "Pausada: no envía campañas (sigue recibiendo y calentando)"}><i /></button>
              </span>
              <span className="mc-hide-sm" style={{ position: "relative", display: "flex" }}>
                <button type="button" onClick={() => setMenu(menu === a.id ? null : a.id)} aria-label={`Más opciones de ${a.email}`} style={{ border: 0, background: "transparent", color: "var(--dk-f-a1a1aa)", cursor: "pointer", display: "flex", padding: 4 }}>
                  <Ico d={D.dots} s={18} w={3} />
                </button>
                {menu === a.id && (
                  <div className="mc-menu" ref={menuRef}>
                    <button type="button" onClick={() => { setMenu(null); navigate("/email-accounts"); }}>Ver en Cuentas email</button>
                    <button type="button" onClick={() => { setMenu(null); navigator.clipboard?.writeText(a.email).then(() => toast.success("Dirección copiada")).catch(() => {}); }}>Copiar la dirección</button>
                  </div>
                )}
              </span>
            </div>
          );
        })}
        {visible.length > limit && (
          <div style={{ padding: "12px 18px", borderTop: "1px solid var(--dk-l-f1f1f6)", textAlign: "center" }}>
            <button type="button" className="fa-b" onClick={() => setLimit((l) => l + PAGE * 3)}>Ver {Math.min(PAGE * 3, visible.length - limit)} más de {visible.length - limit}</button>
          </div>
        )}
      </div>
      <div style={{ fontSize: 12.5, color: "var(--dk-f-8a8a96)" }}>
        Capacidad: {SHOP.safePerMailboxDay} emails al día por buzón activo. «Activa» apagado = el buzón no envía campañas; sigue recibiendo respuestas y calentando.
      </div>
    </div>
  );
}
