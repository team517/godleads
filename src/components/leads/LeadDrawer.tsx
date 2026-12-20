// Ficha del lead (diseño «Ficha», 18-12-2026): panel lateral de 640 px con banda gris, avatar de
// 80 px, acciones (LinkedIn · Añadir a campaña · ⋯) y pestañas Resumen · Actividad · Compañeros.
// Todo sale de datos reales: columnas del contacto, su historial de envíos y los demás contactos
// de su empresa. Sin «investigación con IA» ni trayectoria: no tenemos esos datos.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, MoreHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { companyOf, contactName, isCompanyKey, scoreLead, SCORE_LEVEL, titleOf, EMPTY_ACTIVITY, type LeadActivity } from "@/lib/lead-score";
import {
  CITY_KEYS, COUNTRY_KEYS, LINKEDIN_KEYS, LOCATION_KEYS, PHONE_KEYS, SECTOR_KEYS, STATE_KEYS,
  leadStatusMeta, linkedinOf, locationOf, phoneOf, sectorOf,
} from "@/components/leads/lead-fields";
import type { ContactRow } from "@/components/leads/ContactsTable";
import { fmtNum } from "@/lib/coins";
import "./leads-diseno.css";

// ── Carcasa ──────────────────────────────────────────────────────────────────

export type SheetTab = { id: string; label: string; content: ReactNode };

/** Panel lateral del diseño. Se cierra con Esc, con la X o pulsando fuera. */
export function LeadSheet({ open, onOpenChange, avatar, name, subtitle, actions, tabs, tab, onTab, noCopy }: {
  open: boolean; onOpenChange: (o: boolean) => void; avatar: ReactNode; name: string; subtitle?: ReactNode; actions?: ReactNode;
  tabs: SheetTab[]; tab: string; onTab: (id: string) => void;
  /** Ficha del buscador: solo para mirar (sin seleccionar, copiar ni menú contextual). */
  noCopy?: boolean;
}) {
  const current = tabs.find((t) => t.id === tab) || tabs[0];
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="lds-overlay fixed inset-0 z-50 bg-[rgba(24,24,27,.08)]" />
        <DialogPrimitive.Content aria-describedby={undefined}
          {...(noCopy ? { onCopy: (e: React.ClipboardEvent) => e.preventDefault(), onCut: (e: React.ClipboardEvent) => e.preventDefault(), onContextMenu: (e: React.MouseEvent) => e.preventDefault() } : {})}
          className={`${noCopy ? "select-none " : ""}lds-drawer fixed bottom-0 right-0 top-0 z-50 w-[min(640px,100%)] overflow-y-auto border-l border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] font-sans text-[#18181B] dark:text-[#EFF1F5] shadow-[-24px_0_60px_rgba(24,24,27,.12)] outline-none`}>
          <div className="relative h-16 bg-[#F4F4F5] dark:bg-[#232939]">
            <DialogPrimitive.Close className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] dark:text-[#9FA9C2] transition-colors hover:bg-white dark:hover:bg-[#161B2A] hover:text-[#18181B] dark:hover:text-[#EFF1F5]" aria-label="Cerrar ficha">
              <X className="h-[18px] w-[18px]" />
            </DialogPrimitive.Close>
          </div>
          <div className="px-5 sm:px-7">
            <div className="relative z-[1] -mt-9 flex flex-wrap items-end gap-4">
              <div className="flex-shrink-0 rounded-full border-4 border-white dark:border-[#293042] bg-white dark:bg-[#161B2A]">{avatar}</div>
              <div className="min-w-0 flex-1 pb-1.5">
                <DialogPrimitive.Title className="truncate text-[21px] font-semibold leading-tight">{name}</DialogPrimitive.Title>
                {subtitle && <div className="truncate text-[15px] text-[#52525B] dark:text-[#B9C0D2]">{subtitle}</div>}
              </div>
              {actions && <div className="flex gap-2 pb-2">{actions}</div>}
            </div>
            <div className="mt-[18px] flex gap-1.5 border-b border-[#ECECEE] dark:border-[#323C52]" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={t.id === current.id} onClick={() => onTab(t.id)}
                  className={`-mb-px border-b-2 px-2.5 pb-3 text-[15px] transition-colors ${t.id === current.id ? "border-[#18181B] dark:border-[#E0E3EB] font-semibold text-[#18181B] dark:text-[#EFF1F5]" : "border-transparent text-[#52525B] dark:text-[#B9C0D2] hover:text-[#18181B] dark:hover:text-[#EFF1F5]"}`}>
                  {t.label}
                </button>
              ))}
            </div>
            <div key={current.id} className="lds-rise pb-7">{current.content}</div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function SheetSection({ title, icon, children, last }: { title?: ReactNode; icon?: ReactNode; children: ReactNode; last?: boolean }) {
  return (
    <div className={`py-[18px] ${last ? "" : "border-b border-[#ECECEE] dark:border-[#323C52]"}`}>
      {title && <div className="flex items-center gap-2 text-[16px] font-semibold">{icon}{title}</div>}
      <div className={title ? "mt-3" : ""}>{children}</div>
    </div>
  );
}

export function DetailGrid({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="grid gap-x-[18px] gap-y-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" }}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <div className="text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">{it.label}</div>
          <div className="mt-[3px] break-words text-[15px] font-medium text-[#18181B] dark:text-[#EFF1F5]">{it.value}</div>
        </div>
      ))}
    </div>
  );
}

export function LinkedinButton({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Ver en LinkedIn" title="Ver en LinkedIn"
      className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[14px] font-bold text-[#0A66C2] dark:text-[#74B5F6] transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">in</a>
  );
}

/** Barras del diseño (3, 6/10/14 px) + etiqueta. */
export function LevelBars({ bars, color = "#16A34A" }: { bars: number; color?: string }) {
  return (
    <span className="flex items-end gap-0.5" aria-hidden>
      {[6, 10, 14].map((h, i) => <span key={h} className="block w-[3px]" style={{ height: h, background: i < bars ? color : "var(--dk-b-e4e4e7)" }} />)}
    </span>
  );
}

// ── Ficha de un contacto propio ──────────────────────────────────────────────

export type DrawerLead = ContactRow & { list_id?: string | null; lead_lists?: { name: string } | null; created_at?: string };

type SentRow = { id: string; subject: string; status: string; sent_at: string | null; created_at: string; opened_at: string | null; replied_at: string | null; bounced_at: string | null; campaign_id: string | null };

const MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const WEEKS = 26;
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: new Date(iso).getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });

/** Rejilla de 26 semanas × 3 filas (envíos · aperturas · respuestas) a partir de los correos reales. */
export function activityGrid(rows: Pick<SentRow, "sent_at" | "created_at" | "opened_at" | "replied_at" | "status">[], now = new Date()) {
  const end = new Date(now); end.setHours(23, 59, 59, 999);
  const weekMs = 7 * 864e5;
  const start = end.getTime() - WEEKS * weekMs;
  const cells = [new Array(WEEKS).fill(0), new Array(WEEKS).fill(0), new Array(WEEKS).fill(0)];
  const put = (row: number, iso: string | null) => {
    if (!iso) return;
    const t = Date.parse(iso);
    if (!(t > start && t <= end.getTime())) return;
    cells[row][Math.min(WEEKS - 1, Math.floor((t - start) / weekMs))]++;
  };
  for (const r of rows) {
    if (r.status === "sent" || r.status === "bounced") put(0, r.sent_at || r.created_at);
    put(1, r.opened_at);
    put(2, r.replied_at);
  }
  // Etiquetas de mes repartidas como en el diseño (seis, de la más antigua a la actual).
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(end); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(MES[d.getMonth()]); }
  return { cells, months };
}

const CELL_BG = (row: number, n: number) => (n === 0 ? "var(--dk-b-efeff1)" : row === 2 ? "var(--dk-b-4ade80)" : n > 1 || row === 1 ? "var(--dk-b-86efac)" : "var(--dk-b-bbf7d0)");

function Heatmap({ rows }: { rows: SentRow[] }) {
  const { cells, months } = useMemo(() => activityGrid(rows), [rows]);
  const ROW = ["Envíos", "Aperturas", "Respuestas"];
  return (
    <>
      <div className="mt-3 flex justify-between text-[12.5px] text-[#71717A] dark:text-[#9FA9C2]">{months.map((m, i) => <span key={`${m}${i}`}>{m}</span>)}</div>
      <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}>
        {cells.flatMap((row, r) => row.map((n, w) => (
          <span key={`${r}-${w}`} className="block aspect-square rounded-[3px]" style={{ background: CELL_BG(r, n) }}
            title={`${ROW[r]}: ${n} · semana ${w + 1} de ${WEEKS}`} />
        )))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-[#52525B] dark:text-[#B9C0D2]">
        <span className="flex items-center gap-1.5"><span className="block h-2.5 w-2.5 rounded-[3px] bg-[#EFEFF1] dark:bg-[#232939]" />Sin actividad</span>
        <span className="flex items-center gap-1.5"><span className="block h-2.5 w-2.5 rounded-[3px] bg-[#BBF7D0] dark:bg-[#234930]" />Envío o apertura</span>
        <span className="flex items-center gap-1.5"><span className="block h-2.5 w-2.5 rounded-[3px] bg-[#4ADE80]" />Respuesta</span>
      </div>
    </>
  );
}

export function StatusPill({ status }: { status: string | null | undefined }) {
  const m = leadStatusMeta(status);
  return <span className="inline-flex whitespace-nowrap rounded-md px-1.5 py-px text-[11.5px] font-semibold" style={{ color: m.fg, background: m.bg }}>{m.label}</span>;
}

export function VerifiedPill({ v }: { v: string | null | undefined }) {
  if (v === "valid") return <span className="rounded-md bg-[#E7F6EE] dark:bg-[#284335] px-1.5 py-px text-[11.5px] font-semibold text-[#0C7A4B] dark:text-[#74F1BC]">Verificado</span>;
  if (v === "risky") return <span className="rounded-md bg-[#FEF3C7] dark:bg-[#4D441E] px-1.5 py-px text-[11.5px] font-semibold text-[#B45309] dark:text-[#F6AB73]">Arriesgado</span>;
  if (v === "invalid") return <span className="rounded-md bg-[#FEE2E2] dark:bg-[#4C1F1F] px-1.5 py-px text-[11.5px] font-semibold text-[#B91C1C] dark:text-[#EC7F7F]">Inválido</span>;
  return null;
}

const KNOWN = new Set([...LOCATION_KEYS, ...CITY_KEYS, ...STATE_KEYS, ...COUNTRY_KEYS, ...LINKEDIN_KEYS, ...PHONE_KEYS, ...SECTOR_KEYS,
  "first_name", "first name", "nombre", "firstname", "name", "last_name", "last name", "apellido", "apellidos", "lastname",
  "title", "cargo", "job_title", "job title", "puesto", "position", "headline", "role", "email"]);

export function ContactDrawer({ lead, activity: activityProp, onClose, onAddToCampaign, onDelete, onOpenLead, onOpenCompany }: {
  lead: DrawerLead | null;
  activity?: Omit<LeadActivity, "lead_id">;
  onClose: () => void;
  onAddToCampaign: (ids: string[]) => void;
  onDelete?: (lead: DrawerLead) => void;
  onOpenLead?: (lead: DrawerLead) => void;
  onOpenCompany?: (domain: string) => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState("resumen");
  const [sent, setSent] = useState<SentRow[] | null>(null);
  const [campNames, setCampNames] = useState<Map<string, string>>(new Map());
  const [mates, setMates] = useState<DrawerLead[] | null>(null);
  const id = lead?.id;
  const company = lead ? companyOf(lead) : null;

  useEffect(() => { setTab("resumen"); }, [id]);
  // La lista sólo trae la actividad de los leads de la página. Si abres otro (un compañero de la
  // empresa, por ejemplo), se pide la suya aquí: si no, saldría «Aún no le has escrito» sin serlo.
  const [ownActivity, setOwnActivity] = useState<{ id: string; act: Omit<LeadActivity, "lead_id"> } | null>(null);
  useEffect(() => {
    if (!user || !id || activityProp) return;
    let off = false;
    (async () => {
      const { data, error } = await (supabase as any).rpc("lead_activity", { p_ids: [id] });
      if (off || error) return;
      const a = ((data || []) as LeadActivity[])[0];
      if (!a) { setOwnActivity({ id, act: EMPTY_ACTIVITY }); return; }
      const { lead_id: _omit, ...rest } = a;
      setOwnActivity({ id, act: { ...rest, sent: +rest.sent, opened: +rest.opened, replied: +rest.replied, bounced: +rest.bounced, failed: +rest.failed, campaigns: +rest.campaigns } });
    })();
    return () => { off = true; };
  }, [user, id, activityProp]);
  const activity = activityProp ?? (ownActivity && ownActivity.id === id ? ownActivity.act : undefined);

  // Historial real de correos a este contacto.
  useEffect(() => {
    if (!id) return;
    if (!user) { setSent([]); return; }
    let off = false;
    setSent(null);
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from("sent_emails")
        .select("id, subject, status, sent_at, created_at, opened_at, replied_at, bounced_at, campaign_id")
        .eq("user_id", user.id).eq("lead_id", id).order("created_at", { ascending: false }).limit(300);
      if (off) return;
      const rows = (data || []) as SentRow[];
      setSent(rows);
      const ids = Array.from(new Set(rows.map((r) => r.campaign_id).filter(Boolean))) as string[];
      if (ids.length) {
        const { data: cs } = await supabase.from("campaigns").select("id, name").in("id", ids);
        if (!off) setCampNames(new Map((cs || []).map((c) => [c.id, c.name])));
      }
    })();
    return () => { off = true; };
  }, [user, id]);

  // Compañeros: los demás contactos de la cuenta con el mismo dominio de empresa.
  useEffect(() => {
    if (!user || !id || !company?.domain || company.personal) { setMates([]); return; }
    let off = false;
    setMates(null);
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("search_my_leads", { p_q: `@${company.domain}`, p_limit: 60, p_offset: 0 });
      if (off) return;
      if (error || !Array.isArray(data)) { setMates([]); return; }
      setMates(data.filter((r: DrawerLead) => r.id !== id && r.email.toLowerCase().endsWith(`@${company.domain}`))
        .map((r: DrawerLead & { list_name?: string | null }) => ({ ...r, lead_lists: r.list_name ? { name: r.list_name } : null })));
    })();
    return () => { off = true; };
  }, [user, id, company?.domain, company?.personal]);

  if (!lead || !company) return <LeadSheet open={false} onOpenChange={() => onClose()} avatar={null} name="" tabs={[{ id: "x", label: "", content: null }]} tab="x" onTab={() => {}} />;

  const name = contactName(lead);
  const title = titleOf(lead);
  const li = linkedinOf(lead);
  const act = activity || EMPTY_ACTIVITY;
  const score = scoreLead(lead, act);
  const lvl = SCORE_LEVEL[score.level];
  const camps = activity?.campaign_names || (lead.campaigns || []).map((c) => c.name);
  const first = name.split(" ")[0];

  // «Situación»: un resumen escrito con lo que ha pasado de verdad con el contacto.
  const facts: string[] = [];
  if (camps.length) facts.push(`${first} está en ${camps.length === 1 ? "la campaña" : `${camps.length} campañas:`} ${camps.join(", ")}.`);
  if (act.sent) {
    const parts = [`Le has enviado ${fmtNum(act.sent)} correo${act.sent === 1 ? "" : "s"}`];
    if (act.opened) parts.push(`${act.opened === act.sent ? "los ha abierto todos" : `ha abierto ${fmtNum(act.opened)}`}`);
    facts.push(`${parts.join(" y ")}${act.last_sent_at ? ` (el último, el ${fmtDay(act.last_sent_at)})` : ""}.`);
  } else facts.push(`Aún no le has escrito desde Funnyleads.`);
  if (act.replied) facts.push(`Respondió${act.last_replied_at ? ` el ${fmtDay(act.last_replied_at)}` : ""}: buen momento para seguir la conversación en la Unibox.`);
  if (act.bounced) facts.push(`Su correo rebotó${act.last_bounced_at ? ` el ${fmtDay(act.last_bounced_at)}` : ""}.`);
  if (act.unsubscribed) facts.push("Se dio de baja: no le volveremos a escribir.");

  const loc = locationOf(lead), phone = phoneOf(lead), sector = sectorOf(lead);
  const details: { label: string; value: ReactNode }[] = [
    { label: "Email", value: <span className="inline-flex flex-wrap items-center gap-1.5">{lead.email}<VerifiedPill v={lead.verification_status} /></span> },
    { label: "Empresa", value: <span className="flex items-center gap-1.5"><CompanyLogo name={company.name || "?"} domain={company.domain} personal={company.personal} size={18} />{company.name || "—"}</span> },
    ...(phone ? [{ label: "Teléfono", value: phone }] : []),
    { label: "Puntuación", value: <span className="flex items-center gap-1.5" title={`${score.score} de 100`}><LevelBars bars={lvl.bars} color={score.level === "low" ? "#F59E0B" : "#16A34A"} />{lvl.label}</span> },
    ...(loc ? [{ label: "Ubicación", value: loc }] : []),
    ...(title ? [{ label: "Cargo", value: title }] : []),
    { label: "Estado", value: <StatusPill status={lead.status} /> },
    ...(lead.lead_lists?.name ? [{ label: "Lista", value: lead.lead_lists.name }] : []),
    ...(sector ? [{ label: "Sector", value: sector }] : []),
  ];
  const extra = Object.entries(lead.custom_fields || {})
    .filter(([k, v]) => !KNOWN.has(k.trim().toLowerCase()) && !isCompanyKey(k) && v != null && String(v).trim() && typeof v !== "object")
    .slice(0, 24);

  const resumen = (
    <>
      <SheetSection title="Situación" icon={<span className="block h-2 w-2 rounded-full bg-[#1D33FD]" aria-hidden />}>
        <p className="text-[15px] leading-[1.55] text-[#3F3F46] dark:text-[#C9CFDD]">{facts.join(" ")}</p>
      </SheetSection>
      <SheetSection title="Detalles"><DetailGrid items={details} /></SheetSection>
      {extra.length > 0 && (
        <SheetSection title="Otros datos">
          <DetailGrid items={extra.map(([k, v]) => ({ label: k, value: String(v) }))} />
        </SheetSection>
      )}
      <SheetSection title="Actividad reciente" last>
        {sent === null ? <div className="lds-ghost mt-3 h-[92px] rounded-lg bg-[#F4F4F5] dark:bg-[#232939]" /> : <Heatmap rows={sent} />}
      </SheetSection>
    </>
  );

  const actividad = (
    <div className="pt-2">
      {sent === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-[#A1A1AA] dark:text-[#7786A8]" /></div>
      ) : sent.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">Aún no le has escrito desde Funnyleads.</p>
      ) : (
        <ul>
          {sent.map((s) => {
            const tags: { t: string; fg: string; bg: string }[] = [];
            if (s.replied_at) tags.push({ t: "Respondió", fg: "var(--dk-f-0c7a4b)", bg: "var(--dk-b-e7f6ee)" });
            if (s.opened_at) tags.push({ t: "Abierto", fg: "var(--dk-f-1d33fd)", bg: "var(--dk-b-eef0ff)" });
            if (s.bounced_at || s.status === "bounced") tags.push({ t: "Rebotó", fg: "var(--dk-f-b91c1c)", bg: "var(--dk-b-fee2e2)" });
            if (s.status === "failed") tags.push({ t: "No se envió", fg: "var(--dk-f-b45309)", bg: "var(--dk-b-fef3c7)" });
            if (s.status === "pending" || s.status === "scheduled" || s.status === "queued") tags.push({ t: "Programado", fg: "var(--dk-f-52525b)", bg: "var(--dk-b-f4f4f5)" });
            return (
              <li key={s.id} className="flex gap-3 border-b border-[#ECECEE] dark:border-[#323C52] py-3.5 last:border-0">
                <span className="w-[74px] flex-shrink-0 pt-0.5 text-[13px] text-[#71717A] dark:text-[#9FA9C2]">{fmtDay(s.sent_at || s.created_at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{s.subject || "(sin asunto)"}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-[#71717A] dark:text-[#9FA9C2]">
                    {s.campaign_id && campNames.get(s.campaign_id) && <span className="mr-1">{campNames.get(s.campaign_id)}</span>}
                    {tags.map((t) => <span key={t.t} className="rounded-md px-1.5 py-px text-[11.5px] font-semibold" style={{ color: t.fg, background: t.bg }}>{t.t}</span>)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const companeros = (
    <div className="pt-2">
      {company.personal ? (
        <p className="py-10 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">Es un correo personal: no hay empresa con la que agruparlo.</p>
      ) : mates === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-[#A1A1AA] dark:text-[#7786A8]" /></div>
      ) : mates.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">No tienes más contactos de {company.name || company.domain}.</p>
      ) : (
        <ul>
          {mates.map((m) => {
            const mn = contactName(m), mt = titleOf(m);
            return (
              <li key={m.id}>
                <button type="button" onClick={() => onOpenLead?.(m)} className="flex w-full items-center gap-3 border-b border-[#ECECEE] dark:border-[#323C52] py-3 text-left transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
                  <ContactAvatar name={mn} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{mn}</span>
                    <span className="block truncate text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">{mt || m.email}</span>
                  </span>
                  <StatusPill status={m.status} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <LeadSheet open={!!lead} onOpenChange={(o) => { if (!o) onClose(); }}
      avatar={<ContactAvatar name={name} size={80} />}
      name={name}
      subtitle={[title, company.personal ? "" : company.name].filter(Boolean).join(" @ ") || lead.email}
      actions={<>
        {li && <LinkedinButton url={li} />}
        <button type="button" className="lds-btn-primary h-[38px] px-3.5" onClick={() => onAddToCampaign([lead.id])}>Añadir a campaña</button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Más opciones" className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[#52525B] dark:text-[#B9C0D2] transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]"><MoreHorizontal className="h-[18px] w-[18px]" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => { void navigator.clipboard?.writeText(lead.email); toast.success("Email copiado"); }}>Copiar email</DropdownMenuItem>
            {company.domain && !company.personal && onOpenCompany && <DropdownMenuItem onClick={() => onOpenCompany(company.domain!)}>Ver contactos de {company.name}</DropdownMenuItem>}
            {onDelete && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onDelete(lead)}>Eliminar contacto</DropdownMenuItem></>}
          </DropdownMenuContent>
        </DropdownMenu>
      </>}
      tab={tab} onTab={setTab}
      tabs={[
        { id: "resumen", label: "Resumen", content: resumen },
        { id: "actividad", label: "Actividad", content: actividad },
        { id: "companeros", label: "Compañeros", content: companeros },
      ]}
    />
  );
}

// ── Añadir a campaña ─────────────────────────────────────────────────────────

const CAMP_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  active: { label: "Activa", fg: "var(--dk-f-0c7a4b)", bg: "var(--dk-b-e7f6ee)" },
  paused: { label: "Pausada", fg: "var(--dk-f-b45309)", bg: "var(--dk-b-fef3c7)" },
  draft: { label: "Borrador", fg: "var(--dk-f-52525b)", bg: "var(--dk-b-f4f4f5)" },
  completed: { label: "Terminada", fg: "var(--dk-f-52525b)", bg: "var(--dk-b-f4f4f5)" },
};

/** Elige una campaña y mete en ella los contactos (campaign_leads; los que ya estaban se saltan). */
export function AddToCampaignDialog({ leadIds, onOpenChange, onDone }: { leadIds: string[] | null; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const { user } = useAuth();
  const [camps, setCamps] = useState<{ id: string; name: string; status: string }[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = !!leadIds && leadIds.length > 0;

  useEffect(() => {
    if (!open || !user) return;
    setPick(null);
    let off = false;
    void supabase.from("campaigns").select("id, name, status").eq("user_id", user.id).order("created_at", { ascending: false }).limit(300)
      .then(({ data }) => { if (!off) setCamps((data || []) as { id: string; name: string; status: string }[]); });
    return () => { off = true; };
  }, [open, user]);

  const chosen = camps?.find((c) => c.id === pick) || null;
  const n = leadIds?.length || 0;

  const add = async () => {
    if (!chosen || !leadIds) return;
    setBusy(true);
    let added = 0, failed = 0;
    for (let i = 0; i < leadIds.length; i += 500) {
      const batch = leadIds.slice(i, i + 500);
      const { error } = await supabase.from("campaign_leads").upsert(
        batch.map((lead_id) => ({ campaign_id: chosen.id, lead_id })),
        { onConflict: "campaign_id,lead_id", ignoreDuplicates: true },
      );
      if (error) failed += batch.length; else added += batch.length;
    }
    setBusy(false);
    if (failed) toast.error(`No se pudieron añadir ${fmtNum(failed)} de ${fmtNum(n)} contactos. Vuelve a intentarlo.`);
    else toast.success(`${fmtNum(added)} contacto${added === 1 ? "" : "s"} en «${chosen.name}»`, { description: "Los que ya estaban en la campaña no se duplican." });
    onOpenChange(false);
    onDone?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md font-sans">
        <DialogHeader>
          <DialogTitle>Añadir {n === 1 ? "1 contacto" : `${fmtNum(n)} contactos`} a una campaña</DialogTitle>
          <DialogDescription>Elige la campaña. Los que ya estén en ella no se duplican.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[320px] overflow-y-auto rounded-[12px] border border-[#E4E4E7] dark:border-[#323C52]">
          {camps === null ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[#A1A1AA] dark:text-[#7786A8]" /></div>
          ) : camps.length === 0 ? (
            <p className="px-4 py-8 text-center text-[14px] text-[#71717A] dark:text-[#9FA9C2]">Aún no tienes campañas. Crea una en Campañas y vuelve aquí.</p>
          ) : camps.map((c) => {
            const st = CAMP_STATUS[c.status] || { label: c.status, fg: "var(--dk-f-52525b)", bg: "var(--dk-b-f4f4f5)" };
            return (
              <button key={c.id} type="button" onClick={() => setPick(c.id)} aria-pressed={pick === c.id}
                className={`flex w-full items-center gap-3 border-b border-[#F1F1F3] dark:border-[#323C52] px-4 py-3 text-left text-[15px] transition-colors last:border-0 ${pick === c.id ? "bg-[#F7F8FF] dark:bg-[#111625]" : "hover:bg-[#FAFAFA] dark:hover:bg-[#111625]"}`}>
                <span className={`flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px] ${pick === c.id ? "border-[#1D33FD] dark:border-[#5C6BF5]" : "border-[#D4D4D8] dark:border-[#323C52]"}`}>
                  {pick === c.id && <span className="block h-2 w-2 rounded-full bg-[#1D33FD]" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="rounded-md px-1.5 py-px text-[11.5px] font-semibold" style={{ color: st.fg, background: st.bg }}>{st.label}</span>
              </button>
            );
          })}
        </div>
        {chosen?.status === "active" && <p className="text-[13.5px] text-[#B45309] dark:text-[#F6AB73]">La campaña está activa: empezará a escribirles según su programación.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="lds-btn" onClick={() => onOpenChange(false)}>Cancelar</button>
          <button type="button" className="lds-btn-primary" disabled={!chosen || busy} onClick={() => void add()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Añadir a campaña
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
