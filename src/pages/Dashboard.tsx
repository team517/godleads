import { Link } from "react-router-dom";
import { FL_BTN_PRIMARY, FL_BTN_SECONDARY, FlCard, FlKpi, FlPageHeader, FlTag } from "@/components/fl/kit";
import { campaignTag } from "@/lib/actividad";
import { openChatbot } from "@/lib/chatbot-events";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { BUSCADOR_PATH } from "@/components/layout/AppSidebar";
import { supabase } from "@/integrations/supabase/client";
import { cachedOr } from "@/lib/campaign-metrics";
import { useAuth } from "@/contexts/AuthContext";
import TodayMessages from "@/components/dashboard/TodayMessages";
import RetryNotice from "@/components/RetryNotice";
import { useWidget } from "@/hooks/useWidget";
import { num } from "@/lib/widget-state";
import { fetchCampaignTotals, fetchLeadsInCampaigns, globalReplyRate, type CampaignTotals } from "@/lib/campaign-totals";

type Summary = { sent?: unknown; contacted?: unknown; replied?: unknown };
type CampaignRow = { id: string; name: string; status: string; created_at?: string };

/* Dashboard: cuatro widgets independientes (resumen de envíos, leads, cuentas, campañas recientes).
   Cada uno se pinta al instante desde la caché de la última visita y se refresca detrás; si uno falla
   (statement_timeout, token caducado, red) sólo él lo dice y ofrece reintentar — los demás se ven. */
export default function Dashboard() {
  const { user } = useAuth();
  const uid = user?.id;

  // Enviados/contactados/respuestas salen de la MISMA RPC exacta que Estadísticas (cuenta
  // server-side, sin el tope de 1000 filas). Así el Dashboard y Estadísticas siempre cuadran.
  const summary = useWidget<Summary>({
    cacheKey: "dash:summary", enabled: !!uid,
    load: () => cachedOr(supabase as any, "user_email_stats", () => (supabase as any).rpc("user_email_stats")),
    deps: [uid],
  });
  // Totales globales = suma de las campañas (las mismas cifras de la tabla de Campañas).
  const totals = useWidget<CampaignTotals | null>({
    cacheKey: "dash:campaign-totals", enabled: !!uid,
    load: () => fetchCampaignTotals(supabase as any, uid!),
    deps: [uid],
  });
  // "Cuentas ACTIVAS" = buzones conectados, no todas las filas de la tabla.
  const accounts = useWidget<number>({
    cacheKey: "dash:accounts", enabled: !!uid,
    load: () => supabase.from("email_accounts").select("id", { count: "exact", head: true }).eq("user_id", uid!).eq("status", "connected")
      .then((r) => ({ data: r.error ? null : (r.count || 0), error: r.error })),
    deps: [uid],
  });
  // "Leads totales" = los que están en campañas (la suma de la columna de Campañas), no los sueltos.
  const leads = useWidget<number>({
    cacheKey: "dash:campaign-leads", enabled: !!uid,
    load: () => fetchLeadsInCampaigns(supabase, uid!),
    deps: [uid],
  });
  // Sólo lo que se pinta (nombre y estado). Antes pedía también campaign_leads(count) y
  // sent_emails(count) embebidos, que no se enseñaban y costaban 1,2 s de media (picos de 7,5 s).
  const campaigns = useWidget<CampaignRow[]>({
    cacheKey: "dash:campaigns", enabled: !!uid,
    load: () => supabase.from("campaigns").select("id, name, status, created_at").eq("user_id", uid!).order("created_at", { ascending: false }).limit(5)
      .then((r) => ({ data: (r.data || []) as CampaignRow[], error: r.error })),
    deps: [uid],
  });

  const s = summary.data || {};
  const t = totals.data ?? null;
  const stats = { sent: t ? t.sent : num(s.sent), contacted: t ? t.contacted : num(s.contacted), replied: t ? t.replied : num(s.replied) };
  // Tasa = media de los % de la columna «Respondidos» de Campañas (decisión del dueño).
  const responseRate = globalReplyRate(t).toFixed(1);

  const pending = (w: { data: unknown; loading: boolean }) => w.data === undefined && w.loading;
  const failedNoData = (w: { data: unknown; error: string | null }) => w.data === undefined && !!w.error;

  // Como las métricas del diseño: etiqueta con icono del color de la cifra y cifra grande.
  const fmt = (n: number) => n.toLocaleString("es");
  const kpis = [
    { label: "Correos enviados", value: fmt(stats.sent), dot: "#2563EB", note: "con follow-ups", w: summary },
    { label: "Leads contactados", value: fmt(stats.contacted), dot: "#1D33FD", note: "personas únicas", w: summary },
    { label: "Tasa de respuesta", value: `${responseRate.replace(".", ",")}%`, dot: "#16A34A", note: `${fmt(stats.replied)} respuestas`, w: summary },
    { label: "Leads totales", value: fmt(leads.data ?? 0), dot: "#6A1BFD", note: "en tus campañas", w: leads },
    { label: "Cuentas activas", value: fmt(accounts.data ?? 0), dot: "#06B6D4", note: "buzones conectados", w: accounts },
  ];
  const { profile } = useProfile();
  const { isAdmin } = useSubscription();
  const canFind = isAdmin || !!profile.lead_finder_enabled;
  const firstName = ((profile.full_name as string | null | undefined) || "").trim().split(/\s+/)[0];
  const hora = new Date().getHours();
  const saludo = hora < 13 ? "Buenos días" : hora < 21 ? "Buenas tardes" : "Buenas noches";

  const failures = [
    { what: "el resumen de envíos", w: summary },
    { what: "el total de leads", w: leads },
    { what: "las cuentas activas", w: accounts },
  ].filter((f) => f.w.error);

  return (
    <div className="space-y-6">
      <FlPageHeader
        title={firstName ? `${saludo}, ${firstName}` : saludo}
        subtitle="Esto es lo que está pasando en tus campañas."
        actions={(
          <>
            <Link to={canFind ? BUSCADOR_PATH : "/leads"} className={FL_BTN_SECONDARY}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5" /></svg>
              Buscar leads
            </Link>
            <Link to="/campaigns" state={{ crear: true }} className={FL_BTN_PRIMARY}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Nueva campaña
            </Link>
          </>
        )}
      />

      {failures.length > 0 && (
        <div className="space-y-1 rounded-2xl border border-[#ECECF2] bg-card px-4 py-3 dark:border-border">
          {failures.map((f) => (
            <RetryNotice key={f.what} what={f.what} error={f.w.error} onRetry={f.w.reload} stale={f.w.data !== undefined} />
          ))}
        </div>
      )}

      <div data-tour="dash-stats" className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
        {kpis.map((k) => (
          <FlKpi key={k.label} label={k.label} dot={k.dot} note={k.note} busy={pending(k.w)} value={failedNoData(k.w) ? "—" : k.value} />
        ))}
      </div>

      <button
        type="button"
        onClick={() => openChatbot()}
        className="group flex w-full items-center gap-4 rounded-2xl bg-[#0B0B1E] px-5 py-4 text-left text-white transition hover:bg-black dark:hover:bg-[#E9ECF1]"
      >
        <img src="/brand/funny-icono-app.webp" alt="" className="h-11 w-11 shrink-0 rounded-[13px]" />
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold">Pregúntale a Funny</span>
          <span className="block truncate text-[14px] text-white/70">«¿Qué campaña responde mejor?», «Prepárame una secuencia para agencias», «¿Por qué rebotan mis correos?»</span>
        </span>
        <span className="hidden shrink-0 rounded-full bg-white dark:bg-[#161B2A] px-4 py-2 text-[14px] font-semibold text-[#0B0B1E] dark:text-[#8F8FD6] transition group-hover:translate-x-0.5 sm:block">Preguntar →</span>
      </button>

      <div className="grid gap-6 lg:grid-cols-2">
        <TodayMessages />

        <FlCard className="flex flex-col">
          <div className="flex items-center px-5 pb-3 pt-5">
            <span className="text-[18px] font-semibold">Campañas recientes</span>
            <Link to="/campaigns" className="ml-auto text-[14px] font-semibold text-[#1D33FD] dark:text-[#7B87F7] hover:underline">Ver todas →</Link>
          </div>
          {campaigns.error && (
            <RetryNotice what="las campañas" error={campaigns.error} onRetry={campaigns.reload} stale={campaigns.data !== undefined} className="mx-5 mb-3" />
          )}
          {pending(campaigns) ? (
            <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-muted/60" />)}</div>
          ) : failedNoData(campaigns) ? null : (campaigns.data || []).length === 0 ? (
            <div className="flex flex-col items-center px-5 pb-8 pt-4 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg>
              </span>
              <p className="mt-3 text-[15px] font-semibold">Aún no tienes campañas</p>
              <p className="mt-0.5 text-[14px] text-[#71717A] dark:text-[#9FA9C2]">Crea la primera y Funny te ayuda con el texto.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#F0F0F4] border-t border-[#F0F0F4] dark:divide-border dark:border-border">
              {(campaigns.data || []).map((c) => {
                const st = campaignTag(c.status);
                return (
                  <Link key={c.id} to="/campaigns" className="flex items-center gap-3 px-5 py-3.5 transition-colors last:rounded-b-2xl hover:bg-[#FAFAFC] dark:hover:bg-secondary/40">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{c.name}</span>
                    <FlTag tone={st.tone} dot={c.status === "active"}>{st.tag}</FlTag>
                  </Link>
                );
              })}
            </div>
          )}
        </FlCard>
      </div>
    </div>
  );
}
