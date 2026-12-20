// Guardar leads del buscador (19-12-2026): 1 Funny Coin por lead nuevo (los que ya tienes, gratis).
// Van a carpetas propias («Guardados») que se usan en las campañas de LinkedIn.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, FolderPlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { shortLinkedin } from "@/components/leads/lead-fields";
import { fmtNum, useCoinStatus } from "@/lib/coins";
import { COSTE_LEAD_LINKEDIN } from "../../../supabase/functions/_shared/funny-coins";

export type FinderFolder = { id: string; name: string; created_at: string; count: number };

/** Carpetas del usuario con cuántos leads tiene cada una (RLS: solo las suyas). */
export async function loadFolders(): Promise<FinderFolder[]> {
  const { data: lists } = await (supabase as any).from("finder_lists").select("id, name, created_at").order("created_at", { ascending: false });
  const out: FinderFolder[] = [];
  for (const l of (lists || []) as Omit<FinderFolder, "count">[]) {
    const { count } = await (supabase as any).from("finder_saved_leads").select("id", { count: "exact", head: true }).eq("list_id", l.id);
    out.push({ ...l, count: count || 0 });
  }
  return out;
}

/** Diálogo «Guardar N leads»: carpeta nueva o existente, y lo que cuesta. */
export function SaveLeadsDialog({ open, count, defaultName, onClose, onConfirm }: {
  open: boolean; count: number; defaultName: string; onClose: () => void;
  onConfirm: (dest: { list_id?: string; list_name?: string }) => Promise<void>;
}) {
  const [folders, setFolders] = useState<FinderFolder[] | null>(null);
  const [pick, setPick] = useState<string>("new");
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const { status } = useCoinStatus(open);
  const cost = count * COSTE_LEAD_LINKEDIN;

  useEffect(() => {
    if (!open) return;
    setName(defaultName.slice(0, 120)); setPick("new"); setFolders(null);
    void loadFolders().then(setFolders).catch(() => setFolders([]));
  }, [open, defaultName]);

  const short = !!status && !status.free && status.coins < cost;
  const go = async () => {
    if (pick === "new" && !name.trim()) { toast.error("Ponle nombre a la carpeta"); return; }
    setBusy(true);
    try { await onConfirm(pick === "new" ? { list_name: name.trim() } : { list_id: pick }); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-[460px] rounded-[18px] p-6 font-sans">
        <DialogTitle className="text-[20px] font-semibold tracking-[-.01em]">Guardar {fmtNum(count)} {count === 1 ? "lead" : "leads"}</DialogTitle>
        <DialogDescription className="text-[14.5px] text-[#71717A] dark:text-[#9FA9C2]">
          Te quedas su perfil de LinkedIn para usarlo en tus campañas de LinkedIn. Cuesta {COSTE_LEAD_LINKEDIN} coin por lead; los que ya tenías no se cobran.
        </DialogDescription>

        <div className="mt-2 space-y-2">
          <label className={`flex cursor-pointer items-center gap-3 rounded-[12px] border px-3.5 py-3 ${pick === "new" ? "border-[#1D33FD] dark:border-[#5C6BF5] bg-[#F5F6FF] dark:bg-[#111625]" : "border-[#E4E4E7] dark:border-[#323C52]"}`}>
            <input type="radio" name="finder-folder" checked={pick === "new"} onChange={() => setPick("new")} className="accent-[#1D33FD]" />
            <FolderPlus className="h-4 w-4 text-[#52525B] dark:text-[#B9C0D2]" />
            <input value={name} onChange={(e) => { setName(e.target.value); setPick("new"); }} maxLength={120} placeholder="Nombre de la carpeta"
              className="h-8 min-w-0 flex-1 rounded-[8px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-2.5 text-[14px] outline-none focus:border-[#1D33FD]/50 dark:focus:border-[rgba(92,107,245,0.5)]" aria-label="Nombre de la carpeta nueva" />
          </label>
          {folders === null ? (
            <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-[#71717A] dark:text-[#9FA9C2]" /></div>
          ) : folders.length > 0 && (
            <div className="max-h-[190px] space-y-2 overflow-y-auto pr-0.5">
              {folders.map((f) => (
                <label key={f.id} className={`flex cursor-pointer items-center gap-3 rounded-[12px] border px-3.5 py-2.5 ${pick === f.id ? "border-[#1D33FD] dark:border-[#5C6BF5] bg-[#F5F6FF] dark:bg-[#111625]" : "border-[#E4E4E7] dark:border-[#323C52]"}`}>
                  <input type="radio" name="finder-folder" checked={pick === f.id} onChange={() => setPick(f.id)} className="accent-[#1D33FD]" />
                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{f.name}</span>
                  <span className="text-[13px] text-[#71717A] dark:text-[#9FA9C2]">{fmtNum(f.count)}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between rounded-[12px] bg-[#FAFAFA] dark:bg-[#111625] px-3.5 py-2.5 text-[14px]">
          <span className="text-[#52525B] dark:text-[#B9C0D2]">Coste</span>
          <span className="font-semibold">
            {status?.free ? "Gratis en tu cuenta" : `Hasta ${fmtNum(cost)} coins`}
            {status && !status.free && <span className="ml-1.5 font-normal text-[#71717A] dark:text-[#9FA9C2]">· tienes {fmtNum(status.coins)}</span>}
          </span>
        </div>
        {short && <p className="text-[13.5px] text-[#B42318] dark:text-[#EE847C]">No te llegan las coins para todos. Compra un pack o elige menos leads.</p>}

        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="lds-btn px-4 py-2" onClick={onClose} disabled={busy}>Cancelar</button>
          <button type="button" className="lds-btn-primary px-4 py-2" onClick={go} disabled={busy || count === 0}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={2.4} />}Guardar
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type SavedLead = { id: string; full_name: string | null; title: string | null; company_name: string | null; location: string | null; linkedin_url: string };

/** Hoja «Guardados»: carpetas y sus leads con el LinkedIn; desde aquí se va a LinkedIn. */
export function SavedLeadsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [folders, setFolders] = useState<FinderFolder[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [leads, setLeads] = useState<SavedLead[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setFolders(null); setLeads(null);
    void loadFolders().then((f) => { setFolders(f); setSel((cur) => (cur && f.some((x) => x.id === cur) ? cur : f[0]?.id ?? null)); }).catch(() => setFolders([]));
  }, [open]);
  useEffect(() => {
    if (!open || !sel) { setLeads(null); return; }
    setLeads(null);
    void (supabase as any).from("finder_saved_leads").select("id, full_name, title, company_name, location, linkedin_url")
      .eq("list_id", sel).order("created_at", { ascending: false }).limit(1000)
      .then(({ data }: { data: SavedLead[] | null }) => setLeads(data || []));
  }, [open, sel]);

  const removeFolder = async (f: FinderFolder) => {
    if (!window.confirm(`¿Borrar la carpeta «${f.name}» y sus ${f.count} leads? Las coins no se devuelven.`)) return;
    const { error } = await (supabase as any).from("finder_lists").delete().eq("id", f.id);
    if (error) { toast.error("No se pudo borrar"); return; }
    const rest = (folders || []).filter((x) => x.id !== f.id);
    setFolders(rest); setSel(rest[0]?.id ?? null);
  };
  const current = folders?.find((f) => f.id === sel) || null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[86vh] max-w-[640px] overflow-y-auto rounded-[18px] p-6 font-sans">
      <DialogTitle className="text-[20px] font-semibold tracking-[-.01em]">Leads guardados</DialogTitle>
      <DialogDescription className="text-[14.5px] text-[#71717A] dark:text-[#9FA9C2]">Tus leads del buscador, listos para campañas de LinkedIn.</DialogDescription>
      {folders === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-[#71717A] dark:text-[#9FA9C2]" /></div>
      ) : folders.length === 0 ? (
        <p className="py-10 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">Aún no has guardado ningún lead. Marca los que quieras en los resultados y pulsa «Guardar».</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {folders.map((f) => (
              <button key={f.id} type="button" onClick={() => setSel(f.id)}
                className={`rounded-full border px-3 py-1.5 text-[13.5px] ${sel === f.id ? "border-[#1D33FD] dark:border-[#5C6BF5] bg-[#EEF0FF] dark:bg-[#1D234E] font-medium text-[#1D33FD] dark:text-[#7B87F7]" : "border-[#E4E4E7] dark:border-[#323C52] text-[#3F3F46] dark:text-[#C9CFDD] hover:bg-[#FAFAFA] dark:hover:bg-[#111625]"}`}>
                {f.name} <span className="opacity-70">· {fmtNum(f.count)}</span>
              </button>
            ))}
          </div>
          {current && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="lds-btn-primary px-3.5 py-2 text-[14px]" onClick={() => { onClose(); navigate("/linkedin"); }}>Usar en una campaña de LinkedIn</button>
              <button type="button" className="lds-btn px-3 py-2 text-[14px]" onClick={() => removeFolder(current)}><Trash2 className="h-4 w-4" />Borrar carpeta</button>
            </div>
          )}
          {current && <p className="text-[13px] text-[#71717A] dark:text-[#9FA9C2]">En LinkedIn: crea o abre una campaña › Añadir leads › «Una lista de Funnyleads» › elige «{current.name}».</p>}
          {leads === null ? (
            <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[#71717A] dark:text-[#9FA9C2]" /></div>
          ) : (
            <ul className="divide-y divide-[#ECECEE] dark:divide-[#323C52] rounded-[12px] border border-[#E4E4E7] dark:border-[#323C52]">
              {leads.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{l.full_name || "—"}</span>
                    <span className="block truncate text-[13px] text-[#71717A] dark:text-[#9FA9C2]">{[l.title, l.company_name].filter(Boolean).join(" · ") || "—"}</span>
                  </span>
                  <a href={l.linkedin_url} target="_blank" rel="noopener noreferrer" className="max-w-[45%] truncate text-[13px] text-[#3F3F46] dark:text-[#C9CFDD] underline decoration-[#A1A1AA] dark:decoration-[#7786A8] underline-offset-2 hover:text-[#1D33FD] dark:hover:text-[#7B87F7]">{shortLinkedin(l.linkedin_url)}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </DialogContent>
    </Dialog>
  );
}
