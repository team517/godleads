import { Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { FL_TABLE, FlCard, FlKpi, FlPageHeader, FlSegment } from "@/components/fl/kit";
import { FlLineChart } from "@/components/fl/FlLineChart";
import { supabase } from "@/integrations/supabase/client";
import { bounceRatePct, cachedOr } from "@/lib/campaign-metrics";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import EmptyShowcase from "@/components/EmptyShowcase";
import RetryNotice from "@/components/RetryNotice";
import { useWidget } from "@/hooks/useWidget";
import { num } from "@/lib/widget-state";
import { sumPoints, toDayPoints, type DailyRpcRow, type DayPoint } from "@/lib/daily-rows";
import { campaignStatRows, fetchCampaignBreakdown, globalReplyRate, sumFieldFor, totalsFor, type CampaignBreakdown } from "@/lib/campaign-totals";
import CampaignPicker, { type PickerCampaign } from "@/components/stats/CampaignPicker";
import { useEffect, useMemo, useState } from "react";

type Summary = { sent?: unknown; contacted?: unknown; bounced?: unknown; opened?: unknown; replied?: unknown; failed?: unknown };

const DAYS = 14;

/** Campañas elegidas en Estadísticas: se recuerdan por usuario en este navegador. */
const pickKey = (uid: string) => "op_stats_campaigns:" + uid;
function readPick(uid: string | undefined): string[] {
  if (!uid) return [];
  try {
    const v = JSON.parse(localStorage.getItem(pickKey(uid)) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch { return []; }
}
function savePick(uid: string | undefined, ids: string[]) {
  if (!uid) return;
  try { localStorage.setItem(pickKey(uid), JSON.stringify(ids)); } catch { /* sin almacenamiento: sólo esta visita */ }
}

/* Estadísticas: dos widgets independientes (resumen y gráfica diaria). Cada uno es UNA RPC que cuenta
   en el servidor (exacto, sin el tope de 1000 filas de PostgREST), se pinta al instante desde la caché
   de la última visita y se refresca detrás. Si una RPC falla o tarda (statement_timeout de 8 s, token
   caducado) sólo ESA tarjeta lo dice y ofrece reintentar: la página nunca se queda en blanco ni en el
   spinner por culpa de un widget. */
export default function Stats() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const summary = useWidget<Summary>({
    cacheKey: "stats:summary",
    enabled: !!user,
    load: () => cachedOr(supabase as any, "user_email_stats", () => (supabase as any).rpc("user_email_stats")),
    deps: [user?.id],
  });
  // Cifras de cada campaña (las mismas de la tabla de Campañas): los totales son su suma.
  const breakdownW = useWidget<CampaignBreakdown | null>({
    cacheKey: "stats:campaign-breakdown",
    enabled: !!user,
    load: () => fetchCampaignBreakdown(supabase as any, user!.id),
    deps: [user?.id],
  });
  const campaignsW = useWidget<PickerCampaign[]>({
    cacheKey: "stats:campaign-list",
    enabled: !!user,
    load: () => (supabase as any).from("campaigns").select("id, name, status").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(1000),
    deps: [user?.id],
  });

  // Segmentar por campañas (13-10-2026): sin ninguna elegida = todas (la vista global de siempre).
  const [picked, setPicked] = useState<string[]>(() => readPick(user?.id));
  useEffect(() => { setPicked(readPick(user?.id)); }, [user?.id]);
  const campaigns = useMemo(() => campaignsW.data || [], [campaignsW.data]);
  // Una campaña borrada desde la última visita deja de contar en la selección.
  const selected = useMemo(() => {
    if (!campaignsW.data) return picked;
    const ok = new Set(campaigns.map((c) => c.id));
    return picked.filter((id) => ok.has(id));
  }, [picked, campaigns, campaignsW.data]);
  const filtered = selected.length > 0;
  const pickId = [...selected].sort().join(",");
  const choose = (ids: string[]) => { setPicked(ids); savePick(user?.id, ids); };

  const dailyW = useWidget<DailyRpcRow[]>({
    cacheKey: filtered ? "stats:daily:" + pickId : "stats:daily",
    enabled: !!user,
    load: () => filtered
      ? (supabase as any).rpc("campaigns_daily_sends", { p_campaign_ids: selected, p_days: DAYS })
      : cachedOr(supabase as any, `user_daily_sends:${DAYS}`, () => (supabase as any).rpc("user_daily_sends", { p_days: DAYS })),
    deps: [user?.id, pickId],
  });

  const s = summary.data || {};
  // Enviados, contactados, respondidos y rebotados: suma de las campañas (las elegidas). Mientras no
  // llega (o si falla), el resumen de siempre. Abiertos y fallidos: del resumen en la vista global y
  // de las campañas elegidas al filtrar.
  const b = breakdownW.data ?? null;
  const t = totalsFor(b, selected);
  const sent = t ? t.sent : filtered ? 0 : num(s.sent);
  const bounced = t ? t.bounced : filtered ? 0 : num(s.bounced);
  const stats = {
    sent,
    contacted: t ? t.contacted : filtered ? 0 : num(s.contacted),
    bounced,
    delivered: Math.max(0, sent - bounced),
    opened: filtered ? sumFieldFor(b, selected, "opened") : num(s.opened),
    replied: t ? t.replied : filtered ? 0 : num(s.replied),
    failed: filtered ? sumFieldFor(b, selected, "sender_bounced") : num(s.failed),
  };
  const daily: DayPoint[] = toDayPoints(dailyW.data);
  const nameOf = useMemo(() => new Map(campaigns.map((c) => [c.id, c.name])), [campaigns]);
  const perCampaign = useMemo(
    () => campaignStatRows(b, selected).filter((r) => nameOf.has(r.id)).sort((x, y) => y.contacted - x.contacted),
    [b, selected, nameOf],
  );

  const pieData = [
    { name: "Entregados", value: stats.delivered || 1, color: "#06B6D4" },
    { name: "Respondidos", value: stats.replied, color: "#16A34A" },
    { name: "Rebotados", value: stats.bounced, color: "#7C3AED" },
    { name: "Fallidos", value: stats.failed, color: "#EAB308" },
  ];

  // Tasa global = media de los % de la columna «Respondidos» de Campañas (decisión del dueño).
  const replyRate = globalReplyRate(t);

  const pct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;
  const fmt = (n: number) => n.toLocaleString("es");
  // Las siete cifras, como las tarjetas de Analítica del diseño (leads ≠ correos, con su nota).
  const kpis = [
    { label: "Leads contactados", value: fmt(stats.contacted), dot: "#1D33FD", note: "personas únicas" },
    { label: "Enviados", value: fmt(stats.sent), dot: "#2563EB", note: "correos, con follow-ups" },
    { label: "Respuestas", value: fmt(stats.replied), dot: "#16A34A", note: "recibidas" },
    { label: "Tasa de respuesta", value: pct(replyRate), dot: "#22C55E", note: t && t.ratedCampaigns ? `media de ${t.ratedCampaigns} ${t.ratedCampaigns === 1 ? "campaña" : "campañas"}` : "por lead contactado", title: "Media de la columna «Respondidos» de Campañas" },
    { label: "Entregados", value: fmt(stats.delivered), dot: "#06B6D4", note: stats.sent ? `${pct((stats.delivered / stats.sent) * 100)} de los enviados` : "de los enviados" },
    { label: "Rebotes", value: fmt(stats.bounced), dot: "#7C3AED", note: stats.sent + stats.bounced ? `${pct(bounceRatePct(stats.bounced, stats.sent))} de los intentos` : "de los intentos" },
    { label: "Fallidos", value: fmt(stats.failed), dot: "#EAB308", note: "no salieron del buzón" },
  ];
  const [tab, setTab] = useState<"campanas" | "distribucion">("campanas");

  const totalWindow = sumPoints(daily, "envios");
  const totalReplies = sumPoints(daily, "respuestas");
  const totalNuevos = sumPoints(daily, "nuevos");
  const totalFollowups = sumPoints(daily, "followups");

  // Sin nada que enseñar todavía (ni caché ni carga): esqueleto, no spinner de página entera.
  const summaryPending = filtered
    ? breakdownW.data === undefined && breakdownW.loading
    : summary.data === undefined && summary.loading;
  const dailyPending = dailyW.data === undefined && dailyW.loading;
  const summaryFailed = filtered
    ? breakdownW.data === undefined && !!breakdownW.error
    : summary.data === undefined && !!summary.error;
  const dailyFailed = dailyW.data === undefined && !!dailyW.error;

  const header = (
    <FlPageHeader
      icon={<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v18h18M8 17V10M13 17V6M18 17v-4" /></svg>}
      title="Analítica"
      subtitle={filtered
        ? (selected.length === 1
          ? <>Sólo la campaña <b className="font-semibold text-foreground">{nameOf.get(selected[0])}</b></>
          : <>Sólo {selected.length} campañas elegidas</>)
        : "El rendimiento de todas tus campañas: envíos, respuestas y entregabilidad."}
    />
  );

  // Sin ningún envío todavía (las DOS cargas fueron bien): la pantalla vacía del diseño.
  const allZero = !filtered && summary.data !== undefined && !summary.error && dailyW.data !== undefined && !dailyW.error
    && stats.sent === 0 && daily.every((p) => !p.envios && !p.respuestas && !p.nuevos && !p.followups);
  if (allZero) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyShowcase
          variant="analytics"
          title="Aún no hay datos en Analítica"
          text="Lanza tu primera campaña y empieza a ver aquí el rendimiento de tus emails, leads y oportunidades."
          cta={{ label: "Crear campaña", onClick: () => navigate("/campaigns") }}
        />
      </div>
    );
  }

  const dayTip = (p: DayPoint) => {
    const dayRate = p.envios > 0 ? (Math.min(p.respuestas, p.envios) / p.envios) * 100 : null;
    return (
      <>
        <p className="mb-1 font-semibold capitalize">{p.full}</p>
        <p className="font-semibold text-[#1D33FD] dark:text-[#7B87F7]">{fmt(p.envios)} {p.envios === 1 ? "envío" : "envíos"}</p>
        <p className="text-[#71717A] dark:text-[#9FA9C2]">· {fmt(p.nuevos)} leads nuevos</p>
        <p className="text-[#71717A] dark:text-[#9FA9C2]">· {fmt(p.followups)} follow-ups</p>
        {p.respuestas > 0 && <p className="text-[#16A34A] dark:text-[#7BEDA5]">{p.respuestas} {p.respuestas === 1 ? "respuesta" : "respuestas"}</p>}
        <p className="mt-1 border-t border-[#ECECEE] dark:border-[#323C52] pt-1 font-semibold text-[#0C7A4B] dark:text-[#74F1BC]">Tasa de respuesta: {dayRate === null ? "—" : pct(dayRate)}</p>
      </>
    );
  };

  return (
    <div className="flex flex-col">
      {header}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {campaigns.length > 0 && <CampaignPicker campaigns={campaigns} selected={selected} onChange={choose} className="w-full sm:w-auto sm:min-w-[220px]" />}
        <span className="text-[14px] text-[#71717A] dark:text-[#9FA9C2]">Últimos {DAYS} días en la gráfica · totales desde el inicio</span>
      </div>

      {!filtered && summary.error && (
        <RetryNotice what="el resumen" error={summary.error} onRetry={summary.reload} stale={summary.data !== undefined} className="mt-4" />
      )}
      {breakdownW.error && (filtered || !summary.error) && (
        <RetryNotice what="las cifras de las campañas" error={breakdownW.error} onRetry={breakdownW.reload} stale={breakdownW.data !== undefined} className="mt-4" />
      )}
      {summaryFailed ? (
        <FlCard className="mt-[18px] p-8 text-center text-[15px] text-muted-foreground">Resumen no disponible ahora mismo.</FlCard>
      ) : (
        <div className="mt-[18px] grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(138px,1fr))]" aria-busy={summaryPending}>
          {kpis.map((k) => <FlKpi key={k.label} {...k} busy={summaryPending} />)}
        </div>
      )}

      <div className="mt-4 rounded-[18px] border border-[#E4E4E7] bg-card px-[26px] py-[22px] dark:border-border">
        <div className="flex items-start">
          <div>
            <div className="text-[18px] font-semibold">Rendimiento</div>
            <div className="mt-0.5 text-[15px] text-[#52525B] dark:text-muted-foreground">Envíos y respuestas por día · últimos {DAYS} días</div>
          </div>
          {!dailyFailed && !dailyPending && (
            <div className="ml-auto hidden text-right text-[13.5px] text-[#71717A] dark:text-[#9FA9C2] sm:block">
              {fmt(totalNuevos)} leads nuevos · {fmt(totalFollowups)} follow-ups
            </div>
          )}
        </div>
        {dailyW.error && (
          <RetryNotice what="la gráfica diaria" error={dailyW.error} onRetry={dailyW.reload} stale={dailyW.data !== undefined} className="mt-3" />
        )}
        {dailyFailed ? (
          <div className="flex h-[200px] items-center justify-center text-[15px] text-muted-foreground">Gráfica no disponible ahora mismo.</div>
        ) : dailyPending ? (
          <div className="mt-[18px] h-[190px] animate-pulse rounded-xl bg-muted/50" />
        ) : (
          <div className="mt-[18px] grid gap-10 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
            <FlLineChart data={daily} dataKey="envios" color="#1D33FD" label="Enviados" total={fmt(totalWindow)} tooltip={dayTip} />
            <FlLineChart data={daily} dataKey="respuestas" color="#16A34A" label="Respuestas" total={fmt(totalReplies)} fill tooltip={dayTip} />
          </div>
        )}
      </div>

      {!summaryFailed && (
        <>
          <div className="mt-[22px]">
            <FlSegment<"campanas" | "distribucion">
              value={perCampaign.length > 1 ? tab : "distribucion"}
              onChange={setTab}
              items={[...(perCampaign.length > 1 ? [{ value: "campanas" as const, label: "Por campaña" }] : []), { value: "distribucion" as const, label: "Distribución" }]}
            />
          </div>
          {perCampaign.length > 1 && tab === "campanas" ? (
            <div className={`mt-3 ${FL_TABLE.wrap}`}>
              <table className={`${FL_TABLE.table} min-w-[720px]`}>
                <thead>
                  <tr>
                    <th className={FL_TABLE.th}>Campaña</th>
                    <th className={`${FL_TABLE.th} text-right`}>Contactados</th>
                    <th className={`${FL_TABLE.th} text-right`}>Enviados</th>
                    <th className={`${FL_TABLE.th} text-right`}>Respuestas</th>
                    <th className={`${FL_TABLE.th} text-right`}>Tasa de respuesta</th>
                    <th className={`${FL_TABLE.th} text-right`}>Rebotes</th>
                  </tr>
                </thead>
                <tbody>
                  {perCampaign.map((r) => (
                    <tr key={r.id} className="last:[&>td]:border-0 hover:bg-[#FAFAFC] dark:hover:bg-secondary/40">
                      <td className={`${FL_TABLE.td} max-w-[300px] font-semibold`}>
                        <button type="button" className="block max-w-full truncate text-left hover:text-[#1D33FD] dark:hover:text-[#7B87F7]" title="Ver sólo esta campaña" onClick={() => choose([r.id])}>{nameOf.get(r.id)}</button>
                      </td>
                      <td className={`${FL_TABLE.td} text-right tabular-nums`}>{fmt(r.contacted)}</td>
                      <td className={`${FL_TABLE.td} text-right tabular-nums`}>{fmt(r.sent)}</td>
                      <td className={`${FL_TABLE.td} text-right tabular-nums`}>{fmt(r.replied)}</td>
                      <td className={`${FL_TABLE.td} text-right font-semibold tabular-nums text-[#1D33FD] dark:text-[#7B87F7]`}>{r.pct === null ? "—" : pct(r.pct)}</td>
                      <td className={`${FL_TABLE.td} text-right tabular-nums`}>{fmt(r.bounced)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <FlCard className="mt-3 grid items-center gap-6 p-6 sm:grid-cols-[260px_1fr]">
              {summaryPending ? (
                <div className="h-[220px] animate-pulse rounded-xl bg-muted/50 sm:col-span-2" />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie data={pieData} cx="50%" cy="50%" innerRadius={62} outerRadius={92} dataKey="value" paddingAngle={3} stroke="hsl(var(--card))">
                        {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                      </Pie>
                      <Tooltip contentStyle={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 12, fontSize: 13 }} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="space-y-3">
                    {pieData.map((item) => (
                      <div key={item.name} className="flex items-center justify-between border-b border-[#F4F4F5] pb-3 text-[15px] last:border-0 dark:border-border/60">
                        <span className="flex items-center gap-2.5"><span className="h-[9px] w-[9px] rounded-[2px]" style={{ background: item.color }} />{item.name}</span>
                        <span className="font-semibold tabular-nums">{fmt(item.value)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </FlCard>
          )}
        </>
      )}
    </div>
  );
}
