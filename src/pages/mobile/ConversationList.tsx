import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { listDate, type Conversation, type LeadStatus, type MobileFilters } from "@/lib/mobile-inbox";
import { companyLabel } from "@/components/unibox/ContactIdentity";
import { Avatar, Spark, StatusPill, Waves } from "./ui";
import { EmptyIllustration } from "./EmptyIllustration";

interface Props {
  items: Conversation[];
  statusOf: (c: Conversation) => LeadStatus;
  filters: MobileFilters;
  activeFilterCount: number;
  loading: boolean;
  /** La primera carga lleva ya unos segundos: se dice con calma debajo de los esqueletos. */
  slow?: boolean;
  refreshing: boolean;
  onSearch: (q: string) => void;
  onTab: (t: "primary" | "others") => void;
  onOpenFilters: () => void;
  onOpen: (c: Conversation) => void;
  onRefresh: () => Promise<void> | void;
  /** Aviso opcional arriba de la lista (activar notificaciones). */
  banner?: ReactNode;
  /** Others se pagina en el servidor: queda más hacia atrás. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => unknown;
  /** Others no se pudo cargar: se dice en su pestaña (Primary sigue con lo suyo). */
  othersError?: string | null;
  /** Sin leer en cada pestaña (el número del selector y el subtítulo). */
  unreadByTab?: { primary: number; others: number };
  /** Interesados que aún no has leído: el aviso de Funny de arriba. */
  hotLeads?: number;
  onShowHot?: () => void;
}

const CHUNK = 60;

export function ConversationList(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(CHUNK);
  const endRef = useRef<HTMLDivElement>(null);

  // Al cambiar de pestaña o de filtros, arriba del todo y otra vez por tramos.
  useEffect(() => {
    setLimit(CHUNK);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [p.filters.tab, p.filters.status, p.filters.accountId, p.filters.campaignId, p.filters.unreadOnly, p.filters.importantOnly, p.filters.folderId]);

  // Al acercarse al final: primero se montan más filas de las ya cargadas; cuando ya están todas,
  // en Others se pide la página siguiente al servidor (sólo sin filtros ni búsqueda: con un filtro
  // que casi no casa, bajaría el buzón entero solo; entonces va con el botón "Cargar más").
  // El observador lee lo último por una ref y sólo se crea de nuevo al cambiar de pestaña o al
  // pasar de "hay algo que cargar" a "no hay": antes se recreaba en cada pintada (cada refresco
  // traía filas nuevas) y, con el final a la vista, pedía otra página en cada refresco.
  const filtering = !!p.filters.search.trim() || p.activeFilterCount > 0;
  const autoMore = !!p.hasMore && !p.loadingMore && !filtering && !!p.onLoadMore;
  const latest = useRef({ itemsLen: p.items.length, limit, autoMore, onLoadMore: p.onLoadMore });
  latest.current = { itemsLen: p.items.length, limit, autoMore, onLoadMore: p.onLoadMore };
  const active = p.items.length > limit || (!!p.hasMore && !filtering && !!p.onLoadMore);
  const listShown = p.items.length > 0 || !!p.hasMore;
  useEffect(() => {
    const el = endRef.current;
    if (!el || !active) return;
    const io = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return;
      const s = latest.current;
      if (s.itemsLen > s.limit) setLimit((l) => Math.min(s.itemsLen, l + CHUNK));
      else if (s.autoMore) void s.onLoadMore?.();
    }, { root: scrollRef.current, rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [active, listShown, p.filters.tab]);

  /* Tirar hacia abajo para actualizar (en la app instalada no hay botón de recargar). */
  const pull = useRef<{ y: number; active: boolean }>({ y: 0, active: false });
  const [pullPx, setPullPx] = useState(0);
  const [pulling, setPulling] = useState(false);
  const TRIGGER = 72;
  const onTouchStart = (e: React.TouchEvent) => {
    if ((scrollRef.current?.scrollTop || 0) <= 0) pull.current = { y: e.touches[0].clientY, active: true };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!pull.current.active) return;
    const d = e.touches[0].clientY - pull.current.y;
    if (d <= 0) { setPullPx(0); return; }
    setPullPx(Math.min(110, d * 0.5));
  };
  const onTouchEnd = async () => {
    if (!pull.current.active) return;
    pull.current.active = false;
    if (pullPx >= TRIGGER * 0.75) {
      setPulling(true);
      setPullPx(56);
      try { await p.onRefresh(); } finally { setPulling(false); setPullPx(0); }
    } else {
      setPullPx(0);
    }
  };

  const tab = p.filters.tab;
  const shown = p.items.length > limit ? p.items.slice(0, limit) : p.items;

  const unread = p.unreadByTab || { primary: 0, others: 0 };
  const showHot = tab === "primary" && !!p.hotLeads && !!p.onShowHot && !filtering;

  return (
    <div className="flex h-full flex-col">
      {/* Cabecera: logo, título y lo que tienes pendiente */}
      <div className="flex items-center gap-[11px] px-[18px] pb-3.5 pt-[calc(14px+env(safe-area-inset-top))]">
        <img src="/favicon.svg" alt="" width={38} height={38} className="-ml-1 h-[38px] w-[38px] shrink-0" />
        <div className="min-w-0">
          <h1 className="text-[26px] font-extrabold leading-none tracking-[-0.03em] text-[#18181B]">Unibox</h1>
          <p className="mt-1 truncate text-[13px] text-[#71717A]">
            {unread.primary + unread.others > 0 ? `${unread.primary + unread.others} sin leer` : "Todo leído"}
            {p.items.length > 0 && !p.loading ? ` · ${p.items.length} ${tab === "primary" ? "de campañas" : "en otros"}` : ""}
          </p>
        </div>
      </div>

      {/* Aviso de Funny: interesados sin leer */}
      {showHot && (
        <button type="button" onClick={p.onShowHot}
          className="m-press m-ring mx-4 mb-3.5 flex items-center gap-[11px] rounded-[18px] px-3.5 py-[11px] text-left">
          <span className="m-gradient flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] text-white" style={{ boxShadow: "none" }}>
            <Spark size={18} />
          </span>
          <span className="min-w-0 flex-1 text-[13.5px] leading-[1.35] text-[#3F3F46]">
            <b className="text-[#18181B]">{p.hotLeads === 1 ? "1 interesado sin leer." : `${p.hotLeads} interesados sin leer.`}</b> Respóndeles antes de que se enfríen.
          </span>
          <span className="flex shrink-0 items-center text-[13px] font-bold text-[#1D33FD]">Ver<ChevronRight className="h-4 w-4" strokeWidth={2.4} /></span>
        </button>
      )}

      {/* Buscador + filtros */}
      <div className="flex items-center gap-2.5 px-4">
        <label className="m-field flex h-[46px] min-w-0 flex-1 items-center gap-[9px] rounded-[15px] px-3.5">
          <Search className="h-[19px] w-[19px] shrink-0 text-[#71717A]" strokeWidth={2} />
          <input
            value={p.filters.search}
            onChange={(e) => p.onSearch(e.target.value)}
            placeholder="Buscar personas o empresas"
            inputMode="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-[#18181B] outline-none placeholder:text-[#A1A1AA]"
          />
          {p.filters.search && (
            <button type="button" aria-label="Borrar búsqueda" onClick={() => p.onSearch("")}
              className="m-press flex h-6 w-6 items-center justify-center rounded-full bg-[#E6E6EF] text-[#71717A]">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </label>
        <button type="button" aria-label="Filtrar" onClick={p.onOpenFilters}
          className={`m-press relative flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[15px] ${p.activeFilterCount > 0 ? "m-gradient text-white" : "m-field text-[#18181B]"}`}>
          <SlidersHorizontal className="h-[20px] w-[20px]" strokeWidth={2} />
          {p.activeFilterCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-white px-1 text-[11px] font-extrabold text-[#1D33FD] shadow-[0_0_0_2px_#1D33FD]">
              {p.activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Campañas / Otros */}
      <div className="mx-4 mt-3 flex gap-1 rounded-[14px] bg-[#F1F1F6] p-1 text-[14.5px]" role="tablist">
        {(["primary", "others"] as const).map((t) => {
          const on = tab === t;
          const n = unread[t];
          return (
            <button key={t} type="button" role="tab" aria-selected={on} onClick={() => p.onTab(t)}
              className={`m-press flex h-[38px] flex-1 items-center justify-center gap-[7px] rounded-[11px] transition-colors ${on ? "bg-white font-bold text-[#18181B] shadow-[0_2px_8px_rgba(11,11,30,.08)]" : "font-semibold text-[#52525B]"}`}>
              {t === "primary" ? "De campañas" : "Otros"}
              {n > 0 && (
                <span className={`rounded-full px-[7px] py-px text-[12px] ${on ? "bg-[#EEF0FF] text-[#1D33FD]" : "text-[#A1A1AA]"}`}>{n > 99 ? "99+" : n}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Lista */}
      <div
        ref={scrollRef}
        className="m-scroll relative mt-3 min-h-0 flex-1"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div className="m-ptr flex items-end justify-center overflow-hidden" style={{ height: pullPx }}>
          <span className={`mb-3 h-6 w-6 rounded-full border-[2.5px] border-[#C9CBF5] border-t-[#1D33FD] ${pulling || p.refreshing ? "m-spin" : ""}`}
            style={{ transform: pulling ? undefined : `rotate(${pullPx * 4}deg)`, opacity: Math.min(1, pullPx / 40) }} />
        </div>
        {p.banner}
        {tab === "others" && p.othersError && (
          <div className="mx-3 mb-3 rounded-[14px] border border-[#FAD3DB] bg-white px-4 py-3 text-[14px] text-[#B4233C]">
            No se pudo cargar «Otros»: {p.othersError}
          </div>
        )}

        {p.loading && p.items.length === 0 ? (
          <div className="mx-3 overflow-hidden rounded-[22px] border border-[#ECECF4] bg-white">
            {p.slow && (
              <p className="px-4 pb-1 pt-3 text-center text-[13.5px] text-[#71717A]" role="status">
                Tardando más de lo normal… Seguimos cargando tus conversaciones.
              </p>
            )}
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3 border-b border-[#F1F1F6] px-3.5 py-[13px] last:border-b-0">
                <span className="m-skeleton h-[46px] w-[46px] shrink-0 rounded-[14px]" />
                <div className="flex-1 space-y-2.5 pt-1">
                  <span className="m-skeleton block h-3.5 w-1/2 rounded" />
                  <span className="m-skeleton block h-3.5 w-4/5 rounded" />
                  <span className="m-skeleton block h-3 w-full rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : p.items.length === 0 && !p.hasMore ? (
          <EmptyState tab={tab} searching={filtering} />
        ) : (
          <div className="px-3 pb-6">
            <div className="overflow-hidden rounded-[22px] border border-[#ECECF4] bg-white shadow-[0_6px_20px_rgba(11,11,30,.04)]">
              {shown.map((c) => (
                <Row key={c.key} c={c} status={p.statusOf(c)} onOpen={p.onOpen} />
              ))}
            </div>
            <div ref={endRef} className="h-px" />
            {p.hasMore && shown.length >= p.items.length && (
              <div className="flex justify-center py-3">
                {p.loadingMore ? (
                  <span className="m-spin h-6 w-6 rounded-full border-[2.5px] border-[#C9CBF5] border-t-[#1D33FD]" />
                ) : (
                  <button type="button" onClick={() => p.onLoadMore?.()}
                    className="m-press rounded-[11px] border border-[#E6E6EF] bg-white px-4 py-2 text-[14px] font-semibold text-[#1D33FD]">
                    Cargar más antiguos
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const Row = memo(function Row({ c, status, onOpen }: { c: Conversation; status: LeadStatus; onOpen: (c: Conversation) => void }) {
  const unread = c.unreadIds.length > 0;
  const company = companyLabel(c.email);
  // ✦ cuando el estado lo puso Funny (el clasificador) y no tú a mano.
  const byFunny = status !== "lead" && status === c.derivedStatus;
  const text = c.preview || c.subject;
  return (
    <button type="button" onClick={() => onOpen(c)}
      className="m-row m-press relative flex w-full gap-3 border-b border-[#F1F1F6] px-3.5 py-[13px] text-left last:border-b-0 active:bg-[#F7F7FB]">
      <span className="relative shrink-0">
        <span className="block overflow-hidden rounded-[14px]"><Avatar name={c.name} email={c.email} size={46} /></span>
        {unread && <span className="absolute -left-[3px] -top-[3px] h-[13px] w-[13px] rounded-full shadow-[0_0_0_2.5px_#fff]" style={{ background: "linear-gradient(135deg,#1D33FD,#6A1BFD)" }} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className={`min-w-0 shrink truncate text-[15.5px] text-[#18181B] ${unread ? "font-extrabold" : "font-semibold"}`}>{c.name}</span>
          {company && <span className="min-w-0 shrink-[2] truncate text-[13px] text-[#8A8A96]">· {company}</span>}
          <span className={`ml-auto shrink-0 pl-1 text-[12.5px] ${unread ? "font-bold text-[#1D33FD]" : "font-medium text-[#A1A1AA]"}`}>{listDate(c.receivedAt)}</span>
        </span>
        {/* El asunto sólo si dice algo nuevo: las respuestas a campaña llevan todas el mismo «Re: …». */}
        {c.preview && c.subject && !/^(re|rv|aw|fw|fwd|reenviado)\s*:/i.test(c.subject.trim()) && (
          <span className={`mt-[3px] block truncate text-[14px] ${unread ? "font-semibold text-[#18181B]" : "text-[#3F3F46]"}`}>{c.subject}</span>
        )}
        <span className={`mt-[3px] line-clamp-2 text-[14px] leading-[1.38] [overflow-wrap:anywhere] ${unread ? "text-[#3F3F46]" : "text-[#71717A]"}`}>
          {text}
        </span>
        <span className="mt-[7px] flex gap-1.5">
          <StatusPill status={status} spark={byFunny} />
          {c.important && <span className="inline-flex h-[22px] items-center rounded-[7px] bg-[#FFF4E5] px-2 text-[12px] font-bold text-[#B45309]">★ Importante</span>}
        </span>
      </span>
    </button>
  );
});

function EmptyState({ tab, searching }: { tab: "primary" | "others"; searching: boolean }) {
  return (
    <div className="m-fade-in relative flex min-h-full flex-col items-center px-6 pb-10 pt-[9vh] text-center">
      <Waves className="absolute inset-x-0 bottom-0 h-[38%] w-full" />
      <EmptyIllustration className="relative w-full max-w-[330px]" />
      <h2 className="relative mt-8 text-[22px] font-extrabold tracking-[-0.02em] text-[#18181B]">{searching ? "Nada por aquí" : "Aún no hay respuestas"}</h2>
      <p className="relative mt-2 max-w-[290px] text-[15.5px] leading-[1.45] text-[#71717A]">
        {tab === "primary"
          ? (searching ? "Prueba con otra búsqueda o quita algún filtro. También puedes mirar en «Otros»." : "Cuando alguien conteste a tus campañas, aparecerá aquí.")
          : searching ? "Prueba con otra búsqueda o mira en «De campañas»." : "Aquí llega el correo que no es de ninguna campaña."}
      </p>
    </div>
  );
}
