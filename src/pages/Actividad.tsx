import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useWidget } from "@/hooks/useWidget";
import RetryNotice from "@/components/RetryNotice";
import { isRealMessage } from "@/components/dashboard/TodayMessages";
import { CompanyLogo } from "@/components/leads/CompanyLogo";
import { domainOf, isFreemail } from "@/lib/lead-score";
import { FlCard, FlPageHeader, FlTabs, FlTag } from "@/components/fl/kit";
import { buildFeed, groupByDay, horaCorta, type ActCampaign, type ActItem, type ActKind, type ActMeeting, type ActReply } from "@/lib/actividad";

/* Actividad (18-12-2026): todo lo que ha pasado en la cuenta en los últimos 14 días — respuestas de
   leads, reuniones del calendario y campañas — en un solo hilo por días, con el estilo del diseño. */

const DIAS = 14;
const ICON: Record<ActKind, string> = {
  reply: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z",
  meeting: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  campaign: "M3 11l18-8-8 18-2-8z",
};

type Filtro = "all" | ActKind;

export default function Actividad() {
  const { user } = useAuth();
  const uid = user?.id;
  const [filtro, setFiltro] = useState<Filtro>("all");
  const since = useMemo(() => new Date(Date.now() - DIAS * 86_400_000).toISOString(), []);

  const replies = useWidget<ActReply[]>({
    cacheKey: "act:replies", enabled: !!uid,
    load: () => supabase.from("inbox_messages")
      .select("id, from_email, from_name, subject, body_text, received_at, labels, lead_id, campaign_id")
      .eq("user_id", uid!).eq("is_archived", false)
      .or("lead_id.not.is.null,campaign_id.not.is.null")
      .gte("received_at", since).order("received_at", { ascending: false }).limit(150)
      .then((r) => ({ data: r.error ? null : ((r.data || []) as (ActReply & { body_text: string | null; lead_id: string | null })[]).filter(isRealMessage), error: r.error })),
    deps: [uid],
  });
  const meetings = useWidget<ActMeeting[]>({
    cacheKey: "act:meetings", enabled: !!uid,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    load: () => (supabase as any).from("gcal_meetings")
      .select("id, summary, start_at, attendee_email, attendee_name, partstat, event_status, created_at")
      .eq("user_id", uid!).eq("skip", false).gte("created_at", since).order("created_at", { ascending: false }).limit(80)
      .then((r: { data: ActMeeting[] | null; error: { message: string } | null }) => ({ data: r.error ? [] : (r.data || []), error: null })),
    deps: [uid],
  });
  const campaigns = useWidget<ActCampaign[]>({
    cacheKey: "act:campaigns", enabled: !!uid,
    load: () => supabase.from("campaigns").select("id, name, status, created_at").eq("user_id", uid!).order("created_at", { ascending: false }).limit(200)
      .then((r) => ({ data: (r.data || []) as ActCampaign[], error: r.error })),
    deps: [uid],
  });

  const names = useMemo(() => new Map((campaigns.data || []).map((c) => [c.id, c.name])), [campaigns.data]);
  const feed = useMemo(() => buildFeed(
    replies.data || [], meetings.data || [], (campaigns.data || []).filter((c) => c.created_at >= since),
    (id) => (id ? names.get(id) ?? null : null),
    "/seguimiento", // Seguimiento es para todos desde el 19-12-2026
  ), [replies.data, meetings.data, campaigns.data, names, since, user?.email]);
  const counts = useMemo(() => ({
    reply: feed.filter((f) => f.kind === "reply").length,
    meeting: feed.filter((f) => f.kind === "meeting").length,
    campaign: feed.filter((f) => f.kind === "campaign").length,
  }), [feed]);
  const visibles = filtro === "all" ? feed : feed.filter((f) => f.kind === filtro);
  const groups = groupByDay(visibles);
  const loading = (replies.loading && replies.data === undefined) || (campaigns.loading && campaigns.data === undefined);

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">
      <FlPageHeader
        icon={<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" /></svg>}
        title="Actividad"
        subtitle={`Lo que ha pasado en tus campañas en los últimos ${DIAS} días: quién ha respondido, las reuniones y las campañas nuevas.`}
      />

      <FlTabs<Filtro>
        value={filtro}
        onChange={setFiltro}
        items={[
          { value: "all", label: "Todo", count: feed.length },
          { value: "reply", label: "Respuestas", count: counts.reply },
          { value: "meeting", label: "Reuniones", count: counts.meeting },
          { value: "campaign", label: "Campañas", count: counts.campaign },
        ]}
      />

      {replies.error && <RetryNotice what="las respuestas" error={replies.error} onRetry={replies.reload} stale={replies.data !== undefined} />}

      {loading ? (
        <FlCard className="space-y-3 p-5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-muted/60" />)}</FlCard>
      ) : groups.length === 0 ? (
        <FlCard className="flex flex-col items-center px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" /></svg>
          </span>
          <h2 className="mt-4 text-[20px] font-bold">Aún no hay actividad</h2>
          <p className="mt-1 max-w-[420px] text-[15px] text-[#71717A] dark:text-[#9FA9C2]">Cuando tus leads respondan o agenden una reunión, lo verás aquí al momento.</p>
          <Link to="/campaigns" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1D33FD] px-4 py-2.5 text-[15px] font-semibold text-white shadow-[0_10px_22px_rgba(29,51,253,.28)] hover:brightness-110">Ir a Campañas</Link>
        </FlCard>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.label}>
              <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-[.06em] text-[#71717A] dark:text-[#9FA9C2]">{g.label}</h2>
              <FlCard className="divide-y divide-[#F0F0F4] dark:divide-border">
                {g.items.map((it) => <Row key={it.id} it={it} />)}
              </FlCard>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ it }: { it: ActItem }) {
  const dom = domainOf(it.email);
  const personal = isFreemail(dom);
  return (
    <Link to={it.to} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-[#FAFAFC] dark:hover:bg-secondary/40">
      {it.email ? (
        <CompanyLogo name={it.title} domain={dom} personal={personal} size={36} />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[it.kind]} /></svg>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-semibold text-foreground">{it.title}</span>
          {it.tag && <FlTag tone={it.tone}>{it.tag}</FlTag>}
        </span>
        <span className="mt-0.5 block truncate text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">{it.detail}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2 text-[13px] text-[#71717A] dark:text-[#9FA9C2]">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[#A1A1AA] dark:text-[#7786A8]"><path d={ICON[it.kind]} /></svg>
        {horaCorta(it.at)}
      </span>
    </Link>
  );
}
