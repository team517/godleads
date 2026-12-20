import { useEffect, useMemo, useRef, useState } from "react";
import { readContactsFile, SPREADSHEET_ACCEPT } from "@/lib/spreadsheet";
import { Loader2 } from "lucide-react";
import { emptyRows, RowsEditor, type Row, type RowCheck } from "@/components/channels/RowsEditor";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { liCall, parseLeadsText, publicIdFromUrl, type ColumnKey } from "@/lib/linkedin";
import { cleanCompanyName, cleanEmail, cleanFirstName } from "../../../supabase/functions/_shared/linkedin";
import { formatPhone, looksMobile, normalizePhone } from "../../../supabase/functions/_shared/whatsapp";
import { Ico, IC } from "./design";

const mobileOf = (raw?: string) => { const p = normalizePhone(raw); return p && looksMobile(p) ? p : null; };

const COL_LABEL: Record<ColumnKey, string> = { url: "Perfil de LinkedIn", first_name: "Nombre", last_name: "Apellido", full_name: "Nombre completo", company_name: "Empresa", title: "Cargo", email: "Correo", phone: "Móvil" };

type LeadList = { id: string; name: string; total: number; with_url: number; kind?: "list" | "finder" };
type Source = "list" | "csv" | "rows";

const LI_COLUMNS = [
  { key: "url", label: "Perfil de LinkedIn", placeholder: "linkedin.com/in/laura-martin", required: true, inputMode: "url" as const, className: "w-[30%]" },
  { key: "name", label: "Nombre", placeholder: "Laura Martín" },
  { key: "company", label: "Empresa", placeholder: "Transportes Iberia" },
  { key: "email", label: "Correo", placeholder: "opcional", inputMode: "email" as const },
  { key: "phone", label: "Móvil", placeholder: "opcional", inputMode: "tel" as const },
];
const checkLiRow = (r: Row): RowCheck => {
  if (!Object.values(r).some((v) => (v || "").trim())) return null;
  if (!publicIdFromUrl(r.url)) return { ok: false, reason: (r.url || "").trim() ? "No es un enlace de perfil (linkedin.com/in/…)" : "Falta el enlace del perfil" };
  if ((r.email || "").trim() && !cleanEmail(r.email)) return { ok: false, reason: "El correo no es válido" };
  if ((r.phone || "").trim() && !mobileOf(r.phone)) return { ok: false, reason: "El móvil no es válido (o es un fijo)" };
  return { ok: true, note: `/in/${publicIdFromUrl(r.url)}` };
};
type AddResult = { received: number; added: number; invalid: number; duplicates: number; in_other_campaigns: number };

// Las tres formas de traer leads, como las tarjetas del diseño (LinkedInLeads).
const SOURCES: { k: Source; t: string; sub: string; d: string; bg: string }[] = [
  { k: "list", t: "Una lista de Funnyleads", sub: "Tus listas con LinkedIn y los leads que guardaste del buscador", d: IC.list, bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)" },
  { k: "csv", t: "Subir CSV o Excel", sub: "Con la URL de LinkedIn de cada lead (o pega los enlaces)", d: IC.upload, bg: "linear-gradient(135deg,#6A1BFD,#D001FB)" },
  { k: "rows", t: "Escribirlos a mano", sub: "Uno a uno, con el enlace de su perfil", d: IC.edit, bg: "linear-gradient(135deg,#0A66C2,#03C8F0)" },
];

/** Elegir de dónde vienen los leads y añadirlos a la campaña (paso «Leads» y «Añadir leads»). */
export function LeadsSourcePanel({ campaignId, onAdded, onCancel }: { campaignId: string; onAdded: () => void; onCancel?: () => void }) {
  const [src, setSrc] = useState<Source>("list");
  const [rows, setRows] = useState<Row[]>(() => emptyRows(5));
  const rowsValid = useMemo(() => rows.filter((r) => checkLiRow(r)?.ok), [rows]);
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [listId, setListId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (lists) return;
    liCall<{ lists: LeadList[] }>("lead_lists").then((r) => setLists(r.lists)).catch(() => setLists([]));
  }, [lists]);

  const parsedAll = useMemo(() => parseLeadsText(text), [text]);
  const parsed = parsedAll.rows;
  const valid = useMemo(() => new Set(parsed.map((r) => publicIdFromUrl(r.url)).filter(Boolean)).size, [parsed]);
  const invalidLines = useMemo(() => parsed.filter((r) => !publicIdFromUrl(r.url)).length + parsedAll.skipped, [parsed, parsedAll.skipped]);
  const noProfileColumn = parsedAll.withHeader && !parsedAll.columns.url;
  // Así quedarán (nombre de pila y empresa limpios, como en la nota de la invitación).
  const preview = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url)).slice(0, 5).map((r) => {
    const first = cleanFirstName(r.first_name) || cleanFirstName((r.full_name || "").split(" ")[0]);
    return { id: publicIdFromUrl(r.url)!, first, last: r.last_name || (r.first_name ? "" : (r.full_name || "").split(" ").slice(1).join(" ")), company: cleanCompanyName(r.company_name), title: r.title || "", email: cleanEmail(r.email) || "", phone: mobileOf(r.phone) };
  }), [parsed]);
  const withEmail = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url) && cleanEmail(r.email)).length, [parsed]);
  const withPhone = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url) && mobileOf(r.phone)).length, [parsed]);

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast.error("El archivo pasa de 20 MB. Divídelo en varios."); return; }
    try { setText(await readContactsFile(f)); setSrc("csv"); }
    catch (e) { toast.error((e as Error).message); }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const picked = lists?.find((l) => `${l.kind || "list"}:${l.id}` === listId);
      const payload = src === "list" ? (picked?.kind === "finder" ? { campaign_id: campaignId, finder_list_id: picked.id } : { campaign_id: campaignId, list_id: picked?.id })
        : src === "rows" ? { campaign_id: campaignId, rows: rowsValid.map((r) => ({ url: r.url, full_name: (r.name || "").trim() || undefined, company_name: (r.company || "").trim() || undefined, email: (r.email || "").trim() || undefined, phone: (r.phone || "").trim() || undefined })) }
        : { campaign_id: campaignId, rows: parsed };
      const r = await liCall<AddResult>("add_leads", payload);
      const extra = [
        r.duplicates ? `${r.duplicates} ya estaban` : "",
        r.in_other_campaigns ? `${r.in_other_campaigns} ya están en otra campaña` : "",
        r.invalid ? `${r.invalid} sin enlace de perfil válido` : "",
      ].filter(Boolean).join(" · ");
      toast.success(`${r.added.toLocaleString("es-ES")} leads añadidos`, { description: extra || undefined });
      setText(""); setListId(null); setRows(emptyRows(5));
      onAdded();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = src === "list" ? !!listId : src === "rows" ? rowsValid.length > 0 : valid > 0;
  const n = src === "csv" ? valid : src === "rows" ? rowsValid.length : null;

  return (
    <div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }} role="radiogroup" aria-label="De dónde vienen los leads">
        {SOURCES.map((o) => (
          <button key={o.k} type="button" role="radio" aria-checked={src === o.k} className={`lkd-pick${src === o.k ? " on" : ""}`} onClick={() => setSrc(o.k)}>
            <span className="lkd-ic" style={{ background: o.bg, width: 40, height: 40 }}><Ico d={o.d} size={19} sw={2} /></span>
            <span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 15.5 }}>{o.t}</b><span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{o.sub}</span></span>
            <span className="rd" />
          </button>
        ))}
      </div>

      <div style={{ marginTop: 14 }}>
        {src === "list" && (
          lists === null ? (
            <div style={{ display: "flex", justifyContent: "center", padding: 24 }}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : lists.length === 0 ? (
            <div style={{ border: "1.5px dashed var(--dk-l-e4e4ef)", borderRadius: 16, padding: 18, fontSize: 14, color: "var(--dk-f-71717a)", textAlign: "center", background: "var(--dk-b-ffffff)" }}>
              Ninguna de tus listas trae el enlace de LinkedIn de cada lead. Guarda leads desde el buscador de Contactos o sube un CSV o Excel con una columna <b style={{ color: "var(--dk-f-18181b)" }}>linkedin_url</b>.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 300, overflow: "auto", paddingRight: 2 }}>
              {lists.map((l) => { const key = `${l.kind || "list"}:${l.id}`; return (
                <button key={key} type="button" className={`lkd-pick${listId === key ? " on" : ""}`} style={{ padding: "11px 14px" }} onClick={() => setListId(key)}>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <b style={{ display: "block", fontSize: 14.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l.name}</b>
                    <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{l.kind === "finder" ? `Guardados del buscador · ${Number(l.total).toLocaleString("es-ES")} leads con LinkedIn` : `${Number(l.with_url).toLocaleString("es-ES")} con LinkedIn de ${Number(l.total).toLocaleString("es-ES")} leads`}</span>
                  </span>
                  <span className="rd" style={{ marginLeft: 0 }} />
                </button>
              ); })}
            </div>
          )
        )}

        {src === "csv" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <textarea className="lkd-ta" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Enlaces o CSV"
              placeholder={"Un enlace por línea:\nhttps://www.linkedin.com/in/laura-martin-123\nhttps://www.linkedin.com/in/pedro-gil\n\n…o sube un CSV o Excel con columnas linkedin_url, first_name, last_name, company_name, title, email"}
              style={{ minHeight: 140, fontSize: 13, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }} />
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <input ref={fileRef} type="file" accept={SPREADSHEET_ACCEPT} className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" className="lkd-add" onClick={() => fileRef.current?.click()}><Ico d={IC.upload} size={15} />Subir CSV o Excel</button>
              {text.trim() && !noProfileColumn && (
                <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}><b style={{ color: "var(--dk-f-18181b)" }}>{valid.toLocaleString("es-ES")}</b> perfiles válidos{invalidLines > 0 ? ` · ${invalidLines} sin enlace de perfil válido` : ""}</span>
              )}
            </div>
            {noProfileColumn && (
              <div style={{ display: "flex", gap: 8, background: "var(--dk-b-fff4e5)", color: "var(--dk-f-92400e)", borderRadius: 12, padding: "10px 12px", fontSize: 13 }}>
                <Ico d={IC.alert} size={15} style={{ flex: "none", marginTop: 1 }} /> No encuentro la columna con el enlace al perfil de cada persona (linkedin.com/in/…). Llámala <b>linkedin_url</b> o comprueba que el archivo la trae.
              </div>
            )}
            {Object.keys(parsedAll.columns).length > 0 && !noProfileColumn && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {(Object.entries(parsedAll.columns) as [ColumnKey, string][]).map(([k, col]) => (
                  <span key={k} className="lkd-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", fontWeight: 600 }}>✓ {COL_LABEL[k]}: {col}</span>
                ))}
              </div>
            )}
            {preview.length > 0 && (
              <div style={{ overflow: "hidden", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 14, background: "var(--dk-b-ffffff)" }}>
                <table style={{ width: "100%", fontSize: 12.5, borderCollapse: "collapse" }}>
                  <thead style={{ background: "var(--dk-b-fbfbfd)", color: "var(--dk-f-71717a)", textAlign: "left", fontSize: 11.5, letterSpacing: ".05em" }}>
                    <tr><th style={TH}>NOMBRE</th><th style={TH}>EMPRESA</th>{parsedAll.columns.email && <th style={TH} className="lkd-hide-m">CORREO</th>}{parsedAll.columns.phone && <th style={TH} className="lkd-hide-m">MÓVIL</th>}<th style={TH} className="lkd-hide-m">PERFIL</th></tr>
                  </thead>
                  <tbody>
                    {preview.map((p) => (
                      <tr key={p.id} style={{ borderTop: "1px solid var(--dk-l-f0f0f5)" }}>
                        <td style={TD}>{[p.first, p.last].filter(Boolean).join(" ") || "—"}{p.title && <span style={{ display: "block", fontSize: 11, color: "var(--dk-f-71717a)" }}>{p.title}</span>}</td>
                        <td style={TD}>{p.company || "—"}</td>
                        {parsedAll.columns.email && <td style={TD} className="lkd-hide-m">{p.email || "—"}</td>}
                        {parsedAll.columns.phone && <td style={TD} className="lkd-hide-m">{p.phone ? formatPhone(p.phone) : "—"}</td>}
                        <td style={{ ...TD, color: "var(--dk-f-71717a)" }} className="lkd-hide-m">/in/{p.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(valid > preview.length || parsedAll.columns.email || parsedAll.columns.phone) && (
                  <p style={{ margin: 0, borderTop: "1px solid var(--dk-l-f0f0f5)", background: "var(--dk-b-fbfbfd)", padding: "6px 10px", fontSize: 11.5, color: "var(--dk-f-71717a)" }}>
                    {valid > preview.length ? `…y ${(valid - preview.length).toLocaleString("es-ES")} más` : ""}
                    {parsedAll.columns.email ? `${valid > preview.length ? " · " : ""}${withEmail.toLocaleString("es-ES")} con correo` : ""}
                    {parsedAll.columns.phone ? `${valid > preview.length || parsedAll.columns.email ? " · " : ""}${withPhone.toLocaleString("es-ES")} con móvil` : ""}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {src === "rows" && (
          <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 16, padding: 12 }}>
            <RowsEditor columns={LI_COLUMNS} rows={rows} onChange={setRows} check={checkLiRow} />
            <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--dk-f-71717a)" }}>
              <b style={{ color: "var(--dk-f-18181b)" }}>{rowsValid.length}</b> listo{rowsValid.length === 1 ? "" : "s"} para añadir. El correo solo hace falta si el workflow tiene emails.
            </p>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
        {onCancel && <button type="button" className="lkd-ghost" onClick={onCancel}>Cancelar</button>}
        <button type="button" className="lkd-add" onClick={() => void submit()} disabled={!canSubmit || busy} style={{ borderColor: "var(--dk-l-1d33fd)", color: "var(--dk-f-1d33fd)" }}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={IC.plus} size={15} sw={2.2} />}
          {n ? `Añadir ${n.toLocaleString("es-ES")} lead${n === 1 ? "" : "s"}` : src === "list" ? "Añadir la lista" : "Añadir leads"}
        </button>
      </div>
    </div>
  );
}

const TH = { padding: "7px 10px", fontWeight: 700 } as const;
const TD = { padding: "7px 10px", verticalAlign: "top" } as const;

export function LeadsImportDialog({ open, onOpenChange, campaignId, onAdded }: {
  open: boolean; onOpenChange: (o: boolean) => void; campaignId: string; onAdded: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="lkd-page flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col gap-0 overflow-y-auto rounded-[22px] border-[#E6E6EF] dark:border-[#323C52] bg-[#FAFAFA] dark:bg-[#111625] p-6">
        <DialogTitle style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.02em" }}>Añadir leads</DialogTitle>
        <DialogDescription style={{ fontSize: 14, color: "var(--dk-f-71717a)", marginTop: 4, marginBottom: 16 }}>
          Cada lead necesita el enlace de su perfil (linkedin.com/in/…). Quitamos duplicados y a quien ya está en otra campaña tuya.
        </DialogDescription>
        {open && <LeadsSourcePanel campaignId={campaignId} onAdded={() => { onAdded(); onOpenChange(false); }} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
