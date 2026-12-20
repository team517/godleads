// LinkedIn (18-12-2026): «Campañas de LinkedIn» (diseño LinkedIn): cuentas conectadas con su uso de hoy,
// la tarjeta en directo y la tabla de campañas con pestañas por estado y filtro por cuenta.
import { useMemo, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { LiAccount, LiCampaign } from "@/lib/linkedin";
import { AccountAvatar, accountHealth } from "./LinkedInAccountCard";
import { emptyStats, type LiStats } from "./stats";
import { Chip, Ico, IC, LiImg, nf, pct1 } from "./design";
import { LinkedInLive, type LiveEvent } from "./LinkedInLive";

export type DayUsage = { invite: number; message: number; visit: number; inviteWeek: number; follow: number; followWeek: number };
type Tab = "all" | LiCampaign["status"] | "follow";

export const STATUS_VIEW: Record<LiCampaign["status"], { label: string; fg: string }> = {
  active: { label: "Activa", fg: "var(--dk-f-16a34a)" },
  paused: { label: "En pausa", fg: "var(--dk-f-d97706)" },
  completed: { label: "Completada", fg: "var(--dk-f-1d33fd)" },
  draft: { label: "Borrador", fg: "var(--dk-f-71717a)" },
};

export function LinkedInList({ accounts, usage, campaigns, stats, flows, followIds, connecting, onCreate, onOpen, onConnect, onAccounts, onFollowers, onPause, onDelete, liveEvents, notice }: {
  accounts: LiAccount[]; usage: Record<string, DayUsage>;
  campaigns: LiCampaign[]; stats: Map<string, LiStats>;
  /** Por campaña: nombre del workflow y si tiene invitación. */
  flows: Map<string, { name: string; invite: boolean }>;
  followIds: Set<string>;
  connecting?: boolean;
  onCreate: () => void; onOpen: (c: LiCampaign) => void; onConnect: () => void; onAccounts: () => void; onFollowers?: () => void;
  onPause: (c: LiCampaign) => void; onDelete: (c: LiCampaign) => void;
  liveEvents?: LiveEvent[] | null;
  /** Avisos de administración (clave de la plataforma, cuentas sin asignar…). */
  notice?: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [accF, setAccF] = useState<string>("all");
  const perAccount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of campaigns) if (c.account_id) m.set(c.account_id, (m.get(c.account_id) || 0) + 1);
    return m;
  }, [campaigns]);
  const byAcc = campaigns.filter((c) => accF === "all" || c.account_id === accF);
  const inTab = (c: LiCampaign, k: Tab) => k === "all" || (k === "follow" ? followIds.has(c.id) : c.status === k);
  const list = byAcc.filter((c) => inTab(c, tab));
  const tabs: [Tab, string][] = [["all", "Todas"], ["active", "Activas"], ["paused", "En pausa"], ["draft", "Borradores"], ["completed", "Completadas"]];
  if (campaigns.some((c) => followIds.has(c.id))) tabs.push(["follow", "Seguidores"]);
  const first = (a: LiAccount) => (a.name || a.username || "Cuenta").split(/\s+/)[0];

  return (
    <div className="lkd-view lkd-pad" style={{ padding: "28px 36px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em", display: "flex", alignItems: "center", gap: 10 }}><LiImg size={28} />Campañas de LinkedIn</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 2 }}>Todas tus campañas, cuentas y resultados en un sitio</div>
        </div>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          {onFollowers && <button type="button" className="lkd-ghost" onClick={onFollowers}><Ico d={IC.follow} size={16} />Seguidores</button>}
          <button type="button" className="lkd-ghost" onClick={onAccounts}><Ico d={IC.users} size={16} />Cuentas</button>
          <button type="button" className="lkd-btn" onClick={onCreate}><Ico d={IC.plus} size={17} sw={2.4} />Crear campaña</button>
        </span>
      </div>

      {notice}

      <div style={{ display: "flex", gap: 18, marginTop: 20, flexWrap: "wrap", alignItems: "stretch" }}>
        <div style={{ flex: "1 1 420px", minWidth: 0, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 22, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <b style={{ fontSize: 16 }}>Cuentas conectadas</b>
            <button type="button" className="lkd-add" style={{ marginLeft: "auto", padding: "6px 10px", fontSize: 13 }} onClick={onConnect} disabled={connecting}>
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ico d={IC.plus} size={14} />}Añadir cuenta
            </button>
          </div>
          {accounts.length === 0 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, border: "1.5px dashed var(--dk-l-e4e4ef)", borderRadius: 16, padding: "14px 14px" }}>
              <LiImg size={36} radius={8} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 15 }}>Todavía no has conectado tu cuenta</b>
                <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>Puedes preparar campañas ya; para lanzarlas, conéctala. Tu contraseña no se guarda.</span>
              </span>
              <button type="button" className="lkd-btn" style={{ padding: "9px 14px", fontSize: 14 }} onClick={onConnect} disabled={connecting}>Conectar LinkedIn</button>
            </div>
          ) : accounts.map((a) => {
            const h = accountHealth(a);
            const u = usage[a.id];
            const nC = perAccount.get(a.id) || 0;
            return (
              <button key={a.id} type="button" className="lkd-acc" onClick={onAccounts} aria-label={`Cuenta ${a.name || ""}: ver topes y horario`}>
                <AccountAvatar account={a} size={42} badge />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ display: "block", fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.name || "Cuenta de LinkedIn"}</b>
                  <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{a.is_premium === true ? "Premium" : a.is_premium === false ? "Cuenta gratuita" : "LinkedIn"} · {nC} {nC === 1 ? "campaña" : "campañas"}</span>
                </span>
                <span style={{ textAlign: "right", fontSize: 13, color: "var(--dk-f-71717a)" }}><b style={{ display: "block", fontSize: 15, color: "var(--dk-f-18181b)" }}>{u?.invite || 0} / {a.daily_invites}</b>invitaciones hoy</span>
                <Chip tone={h.tone}>{h.label}</Chip>
              </button>
            );
          })}
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: "var(--dk-f-52525b)" }}>
            <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ico d={IC.shield} /></span>
            {accounts.length ? "Modo seguro activo en todas las cuentas" : "Modo seguro: ritmo humano y topes diarios en cada cuenta"}
          </div>
        </div>
        <div style={{ flex: "1 1 420px", minWidth: 0 }}><LinkedInLive events={liveEvents} /></div>
      </div>

      <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 22, marginTop: 18, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "4px 18px 0", borderBottom: "1px solid var(--dk-l-ececf2)", flexWrap: "wrap" }} role="tablist" aria-label="Estado de las campañas">
          {tabs.map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`lkd-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
              {t}<span>{byAcc.filter((c) => inTab(c, k)).length}</span>
            </button>
          ))}
          {accounts.length > 0 && (
            <span style={{ marginLeft: "auto", display: "flex", gap: 6, padding: "8px 0", flexWrap: "wrap" }}>
              {[["all", "Todas las cuentas"] as const, ...accounts.map((a) => [a.id, first(a)] as const)].map(([k, t]) => (
                <button key={k} type="button" className={`lkd-cat${accF === k ? " on" : ""}`} style={{ padding: "6px 12px", fontSize: 13 }} aria-pressed={accF === k} onClick={() => setAccF(k)}>{t}</button>
              ))}
            </span>
          )}
        </div>
        <div className="lkd-hide-m" style={{ display: "flex", gap: 14, padding: "10px 16px", fontSize: 12, fontWeight: 700, letterSpacing: ".05em", color: "var(--dk-f-71717a)", background: "var(--dk-b-fbfbfd)" }}>
          <span style={{ flex: 2.2 }}>CAMPAÑA</span><span style={{ flex: 1.4 }}>PROGRESO</span><span style={{ flex: 0.9 }}>INVITACIONES</span><span style={{ flex: 0.9 }}>ACEPTACIÓN</span><span style={{ flex: 0.9 }}>RESPUESTAS</span><span style={{ width: 34 }} />
        </div>
        {list.length === 0 ? (
          campaigns.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8, padding: "44px 20px" }}>
              <LiImg size={44} radius={10} />
              <b style={{ fontSize: 18, marginTop: 6 }}>Crea tu primera campaña de LinkedIn</b>
              <span style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", maxWidth: 460 }}>Elige un workflow ya probado (visita, invitación con nota y mensajes si acepta), añade tus leads y lánzala.</span>
              <button type="button" className="lkd-btn" style={{ marginTop: 8 }} onClick={onCreate}><Ico d={IC.plus} size={17} sw={2.4} />Crear campaña</button>
            </div>
          ) : (
            <div style={{ padding: "30px 20px", textAlign: "center", fontSize: 14.5, color: "var(--dk-f-71717a)" }}>No hay campañas con este filtro.</div>
          )
        ) : list.map((c) => {
          const s = stats.get(c.id) || emptyStats(c.id);
          const acc = accounts.find((a) => a.id === c.account_id);
          const sv = STATUS_VIEW[c.status];
          const f = flows.get(c.id);
          const done = s.total - s.queued;
          const prog = s.total ? Math.round((done / s.total) * 100) : 0;
          const launched = !!c.launched_at;
          const progTxt = !launched ? (s.total ? `Sin lanzar · ${nf(s.total)} leads` : "Sin lanzar") : s.total ? `${nf(done)} de ${nf(s.total)} leads` : "Sin leads";
          const inv = launched && f?.invite ? nf(s.invites_sent) : "—";
          const acc_ = launched && f?.invite && s.invited ? pct1(s.accepted, s.invited) : "—";
          const rep = launched ? nf(s.replied) : "—";
          return (
            <div key={c.id} role="button" tabIndex={0} className="lkd-lrow" onClick={() => onOpen(c)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(c); }}>
              <span style={{ flex: 2.2, minWidth: 0, display: "flex", alignItems: "center", gap: 10 }}>
                {acc ? <AccountAvatar account={acc} size={30} /> : <LiImg size={30} radius={15} />}
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: "block", fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</b>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: sv.fg, fontWeight: 700, maxWidth: "100%" }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: sv.fg, flex: "none" }} />{sv.label}
                    <span style={{ color: "var(--dk-f-71717a)", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>· {f?.name || "Desde cero"}{!acc ? " · sin cuenta" : ""}</span>
                  </span>
                </span>
              </span>
              <span style={{ flex: 1.4, minWidth: 0 }} className="lkd-hide-m">
                <span style={{ display: "block", height: 7, borderRadius: 99, background: "var(--dk-b-eeeef5)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${prog}%`, borderRadius: 99, background: "linear-gradient(90deg, var(--dk-b-0a66c2), var(--dk-b-1d33fd))" }} /></span>
                <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{progTxt}</span>
              </span>
              <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{inv}</span>
              <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{acc_}</span>
              <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{rep}</span>
              <span style={{ width: 34, display: "flex", justifyContent: "center" }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Opciones de ${c.name}`} style={{ border: 0, background: "transparent", color: "var(--dk-f-a1a1aa)", display: "flex", padding: 4, borderRadius: 8 }}><Ico d={IC.dots} size={20} sw={3} /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onOpen(c)}>{launched ? "Ver campaña" : "Seguir editando"}</DropdownMenuItem>
                    {c.status === "active" && <DropdownMenuItem onClick={() => onPause(c)}>Pausar</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => onDelete(c)} className="text-destructive focus:text-destructive">Eliminar</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
