import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, Folder, Mail, Search, Send } from "lucide-react";
import { LEAD_STATUSES, type Conversation, type LeadStatus, type MobileFilters } from "@/lib/mobile-inbox";
import type { Campaign, Folder as FolderRow } from "./useMobileInbox";

interface Props {
  open: boolean;
  onClose: () => void;
  filters: MobileFilters;
  onChange: (patch: Partial<MobileFilters>) => void;
  counts: Record<LeadStatus, { total: number; unread: number }>;
  conversations: Conversation[];
  accountEmails: Record<string, string>;
  campaigns: Campaign[];
  folders: FolderRow[];
  /** Cuántas conversaciones se ven con estos filtros (el botón de abajo). */
  resultCount: number;
}

/* «Filtrar»: hoja que sube desde abajo (diseño «Unibox · móvil»). Los cambios se aplican al momento. */
export function FilterDrawer(p: Props) {
  const [mounted, setMounted] = useState(p.open);
  const [shown, setShown] = useState(false);
  const [section, setSection] = useState<{ inboxes: boolean; campaigns: boolean }>({ inboxes: false, campaigns: false });
  const [inboxQuery, setInboxQuery] = useState("");

  useEffect(() => {
    if (p.open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), 280);
    return () => window.clearTimeout(t);
  }, [p.open]);

  // Buzones y campañas que tienen respuestas (con cuántas), de más a menos.
  const inboxes = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of p.conversations) if (c.tab === p.filters.tab) n.set(c.accountId, (n.get(c.accountId) || 0) + 1);
    return [...n.entries()].map(([id, count]) => ({ id, count, email: p.accountEmails[id] || "…" }))
      .sort((a, b) => b.count - a.count || a.email.localeCompare(b.email));
  }, [p.conversations, p.accountEmails, p.filters.tab]);
  const campaignList = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of p.conversations) if (c.campaignId && c.tab === p.filters.tab) n.set(c.campaignId, (n.get(c.campaignId) || 0) + 1);
    const names = new Map(p.campaigns.map((c) => [c.id, c.name]));
    return [...n.entries()].map(([id, count]) => ({ id, count, name: names.get(id) || "Campaña" }))
      .sort((a, b) => b.count - a.count);
  }, [p.conversations, p.campaigns, p.filters.tab]);

  // Arrastrar hacia abajo (desde el asa) para cerrar.
  const [dragY, setDragY] = useState(0);
  const [startY, setStartY] = useState<number | null>(null);

  if (!mounted) return null;
  const f = p.filters;
  const inboxLabel = f.accountId ? (p.accountEmails[f.accountId] || "Buzón") : "Todos los buzones";
  const campaignLabel = f.campaignId ? (campaignList.find((c) => c.id === f.campaignId)?.name || p.campaigns.find((c) => c.id === f.campaignId)?.name || "Campaña") : "Todas las campañas";
  const q = inboxQuery.trim().toLowerCase();
  const inboxesShown = (q ? inboxes.filter((i) => i.email.toLowerCase().includes(q)) : inboxes).slice(0, 80);
  const anyFilter = !!(f.status || f.accountId || f.campaignId || f.unreadOnly || f.importantOnly || f.folderId);
  const clear = () => p.onChange({ status: null, accountId: null, campaignId: null, unreadOnly: false, importantOnly: false, folderId: null });

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Filtrar">
      <div className={`m-backdrop absolute inset-0 transition-opacity duration-300 ${shown ? "opacity-100" : "opacity-0"}`} onClick={p.onClose} />
      <div
        className="m-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[88%] max-w-[520px] flex-col rounded-t-[28px] bg-[#FAFAFC]"
        style={{
          transform: shown ? `translateY(${Math.max(0, dragY)}px)` : "translateY(105%)",
          transition: startY === null ? "transform 300ms cubic-bezier(.2,.8,.2,1)" : "none",
        }}
      >
        {/* Asa + cabecera */}
        <div className="shrink-0 touch-none px-5 pb-1 pt-2.5"
          onTouchStart={(e) => setStartY(e.touches[0].clientY)}
          onTouchMove={(e) => { if (startY !== null) setDragY(e.touches[0].clientY - startY); }}
          onTouchEnd={() => { const d = dragY; setStartY(null); setDragY(0); if (d > 80) p.onClose(); }}>
          <div className="mx-auto h-[5px] w-10 rounded-full bg-[#DADAE6]" />
          <div className="mt-3 flex items-center">
            <h2 className="flex-1 text-[22px] font-extrabold tracking-[-0.02em] text-[#18181B]">Filtrar</h2>
            {anyFilter && (
              <button type="button" onClick={clear} className="m-press rounded-[10px] px-2 py-1.5 text-[14px] font-bold text-[#1D33FD]">Borrar todo</button>
            )}
          </div>
        </div>

        <div className="m-scroll min-h-0 flex-1 px-5 pb-3 pt-2">
          {/* Estado */}
          <p className="mb-2 text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[#A1A1AA]">
            Estado <span className="font-semibold normal-case tracking-normal">· {f.tab === "primary" ? "de campañas" : "otros"}</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {LEAD_STATUSES.map((s) => {
              const active = f.status === s.id;
              const c = p.counts[s.id];
              return (
                <button key={s.id} type="button" aria-pressed={active} onClick={() => p.onChange({ status: active ? null : s.id })}
                  className={`m-press flex h-[46px] min-w-0 items-center gap-1.5 rounded-[14px] pl-2.5 pr-2.5 text-left ${active ? "m-ring" : "border border-[#E6E6EF] bg-white"}`}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                  <span className={`min-w-0 flex-1 truncate text-[12.5px] tracking-[-0.015em] ${active ? "font-bold text-[#18181B]" : "font-semibold text-[#3F3F46]"}`}>{s.label}</span>
                  <span className={`shrink-0 text-[12px] font-bold ${active ? "text-[#1D33FD]" : c.unread > 0 ? "text-[#6A1BFD]" : "text-[#A1A1AA]"}`}>{c.total}</span>
                </button>
              );
            })}
          </div>

          {/* Buzón y campaña */}
          <Collapsible
            icon={<Mail className="h-[18px] w-[18px]" strokeWidth={2} />}
            caption="Buzón"
            label={inboxLabel}
            active={!!f.accountId}
            open={section.inboxes}
            onToggle={() => setSection((s) => ({ ...s, inboxes: !s.inboxes }))}
          >
            {inboxes.length > 8 && (
              <label className="mx-1 mb-2 flex h-10 items-center gap-2 rounded-[10px] border border-[#E6E6EF] bg-white px-3">
                <Search className="h-4 w-4 text-[#71717A]" />
                <input value={inboxQuery} onChange={(e) => setInboxQuery(e.target.value)} placeholder="Buscar buzón…"
                  autoCapitalize="none" autoCorrect="off" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#A1A1AA]" />
              </label>
            )}
            <Option label="Todos los buzones" selected={!f.accountId} onClick={() => p.onChange({ accountId: null })} />
            {inboxesShown.map((i) => (
              <Option key={i.id} label={i.email} count={i.count} selected={f.accountId === i.id} onClick={() => p.onChange({ accountId: i.id })} />
            ))}
          </Collapsible>
          <Collapsible
            icon={<Send className="h-[17px] w-[17px]" strokeWidth={2} />}
            caption="Campaña"
            label={campaignLabel}
            active={!!f.campaignId}
            open={section.campaigns}
            onToggle={() => setSection((s) => ({ ...s, campaigns: !s.campaigns }))}
          >
            <Option label="Todas las campañas" selected={!f.campaignId} onClick={() => p.onChange({ campaignId: null })} />
            {campaignList.map((c) => (
              <Option key={c.id} label={c.name} count={c.count} selected={f.campaignId === c.id} onClick={() => p.onChange({ campaignId: c.id })} />
            ))}
          </Collapsible>

          {/* Interruptores */}
          <div className="mt-3 overflow-hidden rounded-[16px] border border-[#E6E6EF] bg-white">
            <Toggle label="Solo sin leer" on={f.unreadOnly} onClick={() => p.onChange({ unreadOnly: !f.unreadOnly })} />
            <div className="mx-3.5 h-px bg-[#F1F1F6]" />
            <Toggle label="Solo importantes" on={f.importantOnly} onClick={() => p.onChange({ importantOnly: !f.importantOnly })} />
          </div>

          {/* Carpetas */}
          {p.folders.length > 0 && (
            <>
              <p className="mb-2 mt-4 text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[#A1A1AA]">Carpetas</p>
              <div className="flex flex-wrap gap-2">
                {p.folders.map((fo) => {
                  const on = f.folderId === fo.id;
                  return (
                    <button key={fo.id} type="button" aria-pressed={on} onClick={() => p.onChange({ folderId: on ? null : fo.id })}
                      className={`m-press flex h-[36px] max-w-full items-center gap-1.5 rounded-full px-3.5 text-[13.5px] ${on ? "m-ring font-bold text-[#18181B]" : "border border-[#E6E6EF] bg-white font-semibold text-[#3F3F46]"}`}>
                      <Folder className="h-[15px] w-[15px] shrink-0" style={{ color: fo.color || "#6A1BFD" }} />
                      <span className="truncate">{fo.name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="shrink-0 border-t border-[#ECECF4] px-5 pb-[calc(14px+env(safe-area-inset-bottom))] pt-3">
          <button type="button" onClick={p.onClose}
            className="m-press m-gradient h-[52px] w-full rounded-[16px] text-[16px] font-bold text-white">
            {p.resultCount === 1 ? "Ver 1 conversación" : `Ver ${p.resultCount.toLocaleString("es-ES")} conversaciones`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} className="m-press flex h-[50px] w-full items-center px-3.5 text-left">
      <span className="flex-1 text-[15px] font-semibold text-[#18181B]">{label}</span>
      <span className="relative h-[28px] w-[46px] rounded-full transition-colors" style={{ background: on ? "linear-gradient(90deg,#1D33FD,#6A1BFD)" : "#E4E4EC" }}>
        <span className="absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_5px_rgba(11,11,30,.2)] transition-[left] duration-200" style={{ left: on ? 21 : 3 }} />
      </span>
    </button>
  );
}

function Collapsible({ icon, caption, label, active, open, onToggle, children }: {
  icon: ReactNode; caption: string; label: string; active?: boolean; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div className={`mt-3 overflow-hidden rounded-[16px] bg-white ${active ? "m-ring" : "border border-[#E6E6EF]"}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="m-press flex h-[54px] w-full items-center gap-3 pl-3 pr-3.5 text-left">
        <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[10px] bg-[#F1EEFF] text-[#6A1BFD]">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11.5px] font-bold text-[#A1A1AA]">{caption}</span>
          <span className="block truncate text-[15px] font-semibold text-[#18181B]">{label}</span>
        </span>
        <ChevronDown className={`h-[18px] w-[18px] shrink-0 text-[#71717A] transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="m-fade-in max-h-[260px] overflow-y-auto border-t border-[#F1F1F6] px-1.5 py-2">{children}</div>}
    </div>
  );
}

function Option({ label, count, selected, onClick }: { label: string; count?: number; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`m-press flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2.5 text-left ${selected ? "bg-[#EEF0FF]" : "active:bg-[#F4F4F8]"}`}>
      <span className={`min-w-0 flex-1 truncate text-[14.5px] ${selected ? "font-bold text-[#1D33FD]" : "text-[#18181B]"}`}>{label}</span>
      {typeof count === "number" && <span className="shrink-0 text-[12.5px] text-[#71717A]">{count}</span>}
      {selected && <Check className="h-4 w-4 shrink-0 text-[#1D33FD]" strokeWidth={2.6} />}
    </button>
  );
}
