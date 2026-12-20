import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { Users, UserPlus, Loader2, Trash2, Pencil, ArrowLeft, Building2, Upload, Copy, Check, FlaskConical, FileBarChart, Send, KeyRound, FileText, PauseCircle, PlayCircle } from "lucide-react";
import ReportTestDialog from "@/components/reports/ReportTestDialog";
import MyReportsCard from "@/components/reports/MyReportsCard";
import { extractLogoColor } from "@/lib/logoColor";
import { ComposeEmailDialog } from "@/components/ComposeEmailDialog";
import { credentialsEmailDraft } from "@/lib/onboarding";
import { passwordPageUrl, sendPasswordLink } from "@/lib/password-link";

const CREDENTIALS_FROM = "team@onepulso.online"; // fixed sender for credential emails

const SECTIONS = [
  { path: "/dashboard", label: "Dashboard" },
  { path: "/email-accounts", label: "Cuentas Email" },
  { path: "/campaigns", label: "Campañas" },
  { path: "/leads", label: "Leads" },
  { path: "/unibox", label: "Unibox" },
  { path: "/stats", label: "Estadísticas" },
  { path: "/deliverability", label: "Entregabilidad" },
  { path: "/ai-prompts", label: "Agentes" },
];
const DEFAULT_ROUTES = ["/dashboard", "/email-accounts", "/campaigns", "/leads", "/unibox"];

type Client = {
  id: string; email: string; full_name: string | null; company_name: string | null;
  allowed_routes: string[] | null; logo_url: string | null; brand_color: string | null;
  created_at: string;
  paused_by_admin_at?: string | null;
  report_enabled?: boolean; report_from_account_id?: string | null; report_low_contacts_threshold?: number | null;
  report_to_email?: string | null;
  ai_reply_enabled?: boolean; ai_reply_prompt?: string | null; ai_reply_calendar_url?: string | null; ai_reply_mode?: string | null;
};

async function callAdmin(payload: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-users`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify(payload),
  });
  return resp.json();
}

// Load a bundled PNG, DOWNSCALE it (jsPDF embeds images uncompressed, so a big logo
// would bloat the PDF to megabytes), and return a small data URI + its width/height ratio.
async function loadPngDataUrl(url: string, maxW = 340): Promise<{ dataUrl: string; ratio: number } | null> {
  try {
    const blob = await (await fetch(url)).blob();
    const src = await new Promise<string>((res, rej) => {
      const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob);
    });
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const ratio = img.naturalWidth / img.naturalHeight || 4;
    const w = Math.min(maxW, img.naturalWidth), h = Math.max(1, Math.round(w / ratio));
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { dataUrl: src, ratio };
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL("image/png"), ratio };
  } catch { return null; }
}

function SectionPicker({ selected, onToggle }: { selected: string[]; onToggle: (path: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {SECTIONS.map((s) => {
        const on = selected.includes(s.path);
        return (
          <label key={s.path} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${on ? "border-primary/40 bg-primary/5" : "border-border hover:bg-muted/40"}`}>
            <Checkbox checked={on} onCheckedChange={() => onToggle(s.path)} />
            {s.label}
          </label>
        );
      })}
    </div>
  );
}

function LogoField({ value, onChange, onColor }: { value: string; onChange: (url: string) => void; onColor?: (hex: string) => void }) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    if (file.size > 3 * 1024 * 1024) { toast.error("El logo debe pesar menos de 3 MB"); return; }
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "png").toLowerCase();
      const rand = Math.random().toString(36).slice(2, 10);
      const path = `client-logos/${Date.now()}-${rand}.${ext}`;
      const { error } = await supabase.storage.from("godtube-media").upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from("godtube-media").getPublicUrl(path);
      onChange(data.publicUrl);
      // Auto-derive the brand color from the logo (dominant vivid color).
      if (onColor) { const c = await extractLogoColor(file); if (c) onColor(c); }
      toast.success("Logo subido");
    } catch (e: any) {
      toast.error(e.message || "Error al subir el logo");
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="space-y-1.5">
      <Label className="text-xs">Logo</Label>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => fileRef.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Subir archivo
        </Button>
        {value && <img src={value} alt="logo" className="h-8 max-w-[120px] rounded object-contain" />}
        {value && <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => onChange("")}>Quitar</button>}
      </div>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="o pega una URL: https://…/logo.png" className="text-xs" />
    </div>
  );
}

function ClientRow({ c, onEdit, onDelete, onTest, onCopys, onPause, canDelete }: { c: Client; onEdit: () => void; onDelete: () => void; onTest: () => void; onCopys: () => void; onPause: () => void; canDelete: boolean }) {
  const [sendingLink, setSendingLink] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1200);
  };
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {c.logo_url
          ? <img src={c.logo_url} alt="" className="h-9 w-9 rounded border object-contain" />
          : <span className="flex h-9 w-9 items-center justify-center rounded bg-primary/10 text-primary"><Building2 className="h-4 w-4" /></span>}
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-medium">{c.company_name || c.full_name || c.email}</p>
            {c.report_enabled ? (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                title="Seguimiento activo: recibe informes automáticos de sus campañas"
              >
                <Check className="h-3 w-3" /> Seguimiento activo
              </span>
            ) : (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                title="Seguimiento desactivado: no se le envían informes automáticos"
              >
                Seguimiento off
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <span className="font-mono text-foreground">{c.email}</span>
              <button onClick={() => copy(c.email, "e")} className="hover:text-primary" title="Copiar email">
                {copied === "e" ? <Check className="h-3 w-3 text-emerald-600 dark:text-[#6FF6CC]" /> : <Copy className="h-3 w-3" />}
              </button>
            </span>
            <button
              disabled={sendingLink}
              onClick={async () => {
                setSendingLink(true);
                const err = await sendPasswordLink(c.email);
                setSendingLink(false);
                if (err) toast.error(err);
                else toast.success(`Enlace para elegir contraseña enviado a ${c.email}`);
              }}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary disabled:opacity-60"
              title="La contraseña no se guarda: el cliente la elige con este enlace (1 hora, un solo uso)"
            >
              {sendingLink ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" />}
              enviar enlace de contraseña
            </button>
            <span className="text-muted-foreground">{(c.allowed_routes || []).length} secciones</span>
            {c.paused_by_admin_at && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning" title={`Pausada el ${new Date(c.paused_by_admin_at).toLocaleString("es-ES")}`}>
                <PauseCircle className="h-3 w-3" /> Pausada por el admin
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 self-end sm:self-center">
        {c.brand_color && <span className="h-4 w-4 rounded-full border" style={{ background: c.brand_color }} title={c.brand_color} />}
        <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={onTest} title="Generar un informe de prueba con tus campañas"><FlaskConical className="h-3.5 w-3.5 text-primary" /> Probar informe</Button>
        <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={onCopys} title="Descargar o enviar al cliente el PDF con los copys de sus campañas"><FileText className="h-3.5 w-3.5 text-primary" /> Copys</Button>
        <Button size="sm" variant="ghost" className={cn("h-8 gap-1 text-xs", c.paused_by_admin_at ? "text-success" : "text-warning")} onClick={onPause} title={c.paused_by_admin_at ? "Reanudar la cuenta: sus campañas vuelven al estado que tenían" : "Pausar la cuenta: todas sus campañas quedan pausadas y el cliente no puede entrar"}>
          {c.paused_by_admin_at ? <><PlayCircle className="h-3.5 w-3.5" /> Reanudar</> : <><PauseCircle className="h-3.5 w-3.5" /> Pausar cuenta</>}
        </Button>
        <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /> Editar</Button>
        {canDelete && <Button size="sm" variant="ghost" className="h-8 text-destructive hover:text-destructive" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>}
      </div>
    </div>
  );
}

const DEFAULT_COPYS_MSG = `Buenas,

Te pasamos los mensajes que hemos creado para tu campaña. Creemos que estos son los que van a tener mejor conversión.

De todas formas, durante la campaña iremos analizando los resultados e iremos ajustando y mejorando los mensajes sobre la marcha.

Aquí los tienes (haz clic para abrirlos):
{{LINK}}

Si todo te parece bien, hacemos la revisión final y empezamos.

Un saludo,
Equipo OnePulso`;

// Copys dialog — genera el PDF de copys y permite descargarlo o enviárselo al cliente
// por email (PDF adjunto + link), desde una cuenta elegida y con un mensaje editable.
function CopysDialog({ client, open, onClose }: { client: Client | null; open: boolean; onClose: () => void }) {
  const [accounts, setAccounts] = useState<{ id: string; email: string; status: string }[]>([]);
  const [fromAccount, setFromAccount] = useState("");
  const [message, setMessage] = useState("");
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);

  const safeName = () => String(client?.company_name || client?.full_name || client?.email || "cliente").replace(/[^\w.-]+/g, "_").slice(0, 40);

  const buildB64 = async (): Promise<string> => {
    if (!client) throw new Error("Sin cliente");
    const res = await callAdmin({ action: "client_campaign_copy", user_id: client.id });
    if (res.error) throw new Error(res.error);
    if (!res.campaigns?.length) throw new Error("Este cliente todavía no tiene campañas.");
    const [{ default: jsPDF }, { buildCopyDoc }, logo] = await Promise.all([
      import("jspdf"), import("@/lib/report/buildCopyPdf"), loadPngDataUrl("/onepulso-logo-white-transparent.png"),
    ]);
    const doc = buildCopyDoc(jsPDF, {
      clientName: client.company_name || client.full_name || client.email,
      generatedAtLabel: new Date().toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" }),
      campaigns: res.campaigns, sampleLead: res.sampleLead || null,
      agencyLogoDataUrl: logo?.dataUrl || null, agencyLogoRatio: logo?.ratio || null,
    });
    const uri: string = doc.output("datauristring");
    return uri.substring(uri.indexOf("base64,") + 7);
  };

  // On open: build the PDF, upload it, get the link, and drop the link INTO the message
  // (replacing the {{LINK}} placeholder) so the owner sees it before sending.
  useEffect(() => {
    if (!open || !client) return;
    setMessage(DEFAULT_COPYS_MSG.replace("{{LINK}}", "(generando enlace…)"));
    setPdfB64(null); setPreparing(true);
    supabase.from("email_accounts").select("id, email, status").not("smtp_host", "is", null).order("email")
      .then(({ data }) => {
        const a = ((data as any) || []) as { id: string; email: string; status: string }[];
        setAccounts(a);
        setFromAccount((prev) => prev || a.find((x) => /team@onepulso/i.test(x.email))?.id || a[0]?.id || "");
      });
    (async () => {
      try {
        const b64 = await buildB64();
        setPdfB64(b64);
        const { data: { session } } = await supabase.auth.getSession();
        const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-report`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ mode: "upload_copys", pdf_base64: b64 }),
        });
        const r = await resp.json();
        if (r.ok && r.link) setMessage((m) => m.replace("(generando enlace…)", r.link));
        else { setMessage((m) => m.replace("(generando enlace…)", "(no se pudo generar el enlace)")); toast.error(r.error || "No se pudo generar el enlace"); }
      } catch (e: any) {
        setMessage((m) => m.replace("(generando enlace…)", "(error generando el enlace)"));
        toast.error(e?.message || "No se pudo preparar el PDF");
      } finally { setPreparing(false); }
    })();
  }, [open, client]);

  const download = () => {
    if (!pdfB64) { toast.error("El PDF aún se está generando…"); return; }
    const blob = new Blob([Uint8Array.from(atob(pdfB64), (c) => c.charCodeAt(0))], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `copys_${safeName()}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast.success("PDF descargado");
  };

  const send = async () => {
    if (!fromAccount) { toast.error("Elige la cuenta de envío"); return; }
    if (!client?.email) { toast.error("El cliente no tiene email"); return; }
    if (preparing || message.includes("(generando enlace")) { toast.error("Espera a que se genere el enlace…"); return; }
    setSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-report`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ mode: "send_copys", to: client.email, from_account_id: fromAccount, subject: "Los mensajes de tu campaña", message }),
      });
      const r = await resp.json();
      if (r.ok) { toast.success(`Enviado a ${client.email}`); onClose(); }
      else toast.error(r.error || "No se pudo enviar");
    } catch (e: any) { toast.error(e?.message || "Error al enviar"); }
    finally { setSending(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display">Copys · {client?.company_name || client?.email}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Al abrir se genera el PDF con todos los mensajes y su enlace, y se mete en el mensaje de abajo. El cliente hace clic y ve los copys. Puedes descargarlo o enviárselo por email.</p>
          <div className="space-y-1.5">
            <Label className="text-xs">Enviar a</Label>
            <Input value={client?.email || ""} readOnly className="text-sm" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Desde la cuenta</Label>
            <select value={fromAccount} onChange={(e) => setFromAccount(e.target.value)} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
              <option value="">— elige cuenta —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}{a.status !== "connected" ? ` (${a.status})` : ""}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Mensaje del email {preparing && <span className="text-primary">· generando enlace…</span>}</Label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={9} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={download} disabled={!pdfB64 || sending} className="gap-1.5"><FileText className="h-4 w-4" /> Descargar PDF</Button>
          <Button onClick={send} disabled={preparing || sending} className="gap-1.5"><Send className="h-4 w-4" /> {sending ? "Enviando…" : "Enviar al cliente"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ClientPortal() {
  const confirm = useConfirm();
  const { user } = useAuth();
  const [access, setAccess] = useState<"loading" | "yes" | "no">("loading");
  const [isFullAdmin, setIsFullAdmin] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(false);

  // Create form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [company, setCompany] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [brandColor, setBrandColor] = useState("#6E58F1");
  const [routes, setRoutes] = useState<string[]>(DEFAULT_ROUTES);
  const [creating, setCreating] = useState(false);

  // Edit dialog
  const [editing, setEditing] = useState<Client | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  // Report test-preview dialog
  const [testing, setTesting] = useState<Client | null>(null);
  // "Copys" — the client whose copys dialog (download / email) is open
  const [copysClient, setCopysClient] = useState<Client | null>(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [{ data: r }, { data: p }] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", user.id).single(),
        (supabase as any).from("profiles").select("is_client_manager").eq("user_id", user.id).single(),
      ]);
      const admin = r?.role === "admin";
      setIsFullAdmin(admin);
      // A full admin OR a limited "client manager" may use the portal.
      setAccess(admin || (p as any)?.is_client_manager ? "yes" : "no");
    })();
  }, [user]);

  // Pausar / reanudar la cuenta de un cliente (03-11-2026): la base pausa todas sus campañas con la
  // marca "Pausada por el admin" y el cliente ve sólo la pantalla de cuenta pausada.
  const togglePause = async (c: Client) => {
    const pausar = !c.paused_by_admin_at;
    if (!window.confirm(pausar
      ? `¿Pausar la cuenta de ${c.company_name || c.email}? Todas sus campañas quedarán pausadas y no podrá entrar hasta que la reanudes.`
      : `¿Reanudar la cuenta de ${c.company_name || c.email}? Sus campañas volverán al estado que tenían.`)) return;
    const { data, error } = await (supabase as any).rpc("admin_pause_account", { p_user: c.id, p_pause: pausar, p_reason: null });
    if (error) { toast.error(`No se pudo ${pausar ? "pausar" : "reanudar"}: ${error.message}`); return; }
    toast.success(pausar ? `Cuenta pausada · ${data?.campaigns ?? 0} campaña(s) pausadas por el admin` : `Cuenta reanudada · ${data?.campaigns ?? 0} campaña(s) devueltas a su estado`);
    void loadClients();
  };

  const loadClients = useCallback(async () => {
    setLoading(true);
    const res = await callAdmin({ action: "list_clients" });
    if (res.error) toast.error(res.error);
    else setClients(res.clients || []);
    setLoading(false);
  }, []);

  useEffect(() => { if (access === "yes") loadClients(); }, [access, loadClients]);

  const toggle = (path: string) => setRoutes((r) => r.includes(path) ? r.filter((p) => p !== path) : [...r, path]);

  const createClient = async () => {
    if (!email.trim() || !password.trim()) { toast.error("Email y contraseña son obligatorios"); return; }
    if (password.length < 6) { toast.error("La contraseña debe tener al menos 6 caracteres"); return; }
    if (routes.length === 0) { toast.error("Selecciona al menos una sección"); return; }
    setCreating(true);
    const res = await callAdmin({
      action: "create_user",
      email: email.trim().toLowerCase(), password,
      full_name: fullName.trim() || null, company_name: company.trim() || null,
      allowed_routes: routes, logo_url: logoUrl.trim() || null, brand_color: brandColor || null,
    });
    if (res.error) toast.error(res.error);
    else {
      toast.success(`Cliente ${email} creado`);
      setEmail(""); setPassword(""); setFullName(""); setCompany(""); setLogoUrl(""); setBrandColor("#6E58F1"); setRoutes(DEFAULT_ROUTES);
      loadClients();
    }
    setCreating(false);
  };

  const removeClient = async (c: Client) => {
    const ok = await confirm({
      title: "Eliminar cliente",
      description: `¿Eliminar el cliente ${c.email}? Esto borra su cuenta.`,
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    const res = await callAdmin({ action: "delete", user_id: c.id });
    if (res.error) toast.error(res.error);
    else { toast.success("Cliente eliminado"); loadClients(); }
  };


  if (access === "loading") return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (access === "no") return <Navigate to="/dashboard" replace />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-[28px] font-bold leading-tight tracking-[-0.02em] text-[#18181B] dark:text-foreground">
            <Users className="h-6 w-6 text-primary" /> Portal de Clientes
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Crea cuentas de cliente con su propio acceso y branding.</p>
        </div>
        {isFullAdmin && <Button asChild variant="outline" size="sm" className="gap-2"><Link to="/admin"><ArrowLeft className="h-3.5 w-3.5" /> Admin</Link></Button>}
      </div>

      {/* Reports for the owner's OWN account */}
      <MyReportsCard />

      {/* Create client */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><UserPlus className="h-4 w-4 text-primary" /> Nuevo cliente</CardTitle>
          <CardDescription>Cuenta + contraseña, branding y a qué secciones tiene acceso.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@empresa.com" /></div>
            <div className="space-y-1.5"><Label>Contraseña *</Label><Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="mín. 6 caracteres" /></div>
            <div className="space-y-1.5"><Label>Nombre</Label><Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nombre del cliente" /></div>
            <div className="space-y-1.5"><Label>Empresa</Label><Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Nombre de la empresa" /></div>
          </div>

          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Branding</Label>
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <LogoField value={logoUrl} onChange={setLogoUrl} onColor={setBrandColor} />
              <div className="space-y-1.5"><Label className="text-xs">Color de marca</Label>
                <div className="flex items-center gap-2">
                  <input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-border bg-background" />
                  <Input value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="w-28" />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Secciones con acceso</Label>
            <SectionPicker selected={routes} onToggle={toggle} />
          </div>

          <Button onClick={createClient} disabled={creating} className="gap-2">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Crear cliente
          </Button>
        </CardContent>
      </Card>

      {/* Client list */}
      <Card>
        <CardHeader><CardTitle className="text-base">Clientes ({clients.length})</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : clients.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay clientes. Crea el primero arriba.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {clients.map((c) => (
                <ClientRow key={c.id} c={c} onEdit={() => setEditing(c)} onDelete={() => removeClient(c)} onTest={() => setTesting(c)} onCopys={() => setCopysClient(c)} onPause={() => togglePause(c)} canDelete={isFullAdmin} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {testing && (
        <ReportTestDialog client={testing} open={!!testing} onClose={() => setTesting(null)} />
      )}
      <CopysDialog client={copysClient} open={!!copysClient} onClose={() => setCopysClient(null)} />

      {editing && (
        <EditClientDialog
          client={editing}
          saving={savingEdit}
          onClose={() => setEditing(null)}
          onSave={async (updates) => {
            setSavingEdit(true);
            const res = await callAdmin({ action: "update_client", user_id: editing.id, ...updates });
            if (res.error) toast.error(res.error);
            else { toast.success("Cliente actualizado"); setEditing(null); loadClients(); }
            setSavingEdit(false);
          }}
        />
      )}
    </div>
  );
}

function EditClientDialog({ client, saving, onClose, onSave }: {
  client: Client; saving: boolean; onClose: () => void;
  onSave: (u: Record<string, unknown>) => void;
}) {
  const [company, setCompany] = useState(client.company_name || "");
  const [logoUrl, setLogoUrl] = useState(client.logo_url || "");
  const [brandColor, setBrandColor] = useState(client.brand_color || "#6E58F1");
  const [routes, setRoutes] = useState<string[]>(client.allowed_routes || []);
  const [newPassword, setNewPassword] = useState("");
  // Report config
  const [reportEnabled, setReportEnabled] = useState(!!client.report_enabled);
  const [fromAccount, setFromAccount] = useState<string>(client.report_from_account_id || "");
  const [threshold, setThreshold] = useState<number>(client.report_low_contacts_threshold ?? 200);
  const [toEmail, setToEmail] = useState<string>(client.report_to_email || "");
  // AI auto-reply assistant config (per client)
  const [aiEnabled, setAiEnabled] = useState(!!client.ai_reply_enabled);
  const [aiPrompt, setAiPrompt] = useState<string>(client.ai_reply_prompt || "");
  const [aiCalendar, setAiCalendar] = useState<string>(client.ai_reply_calendar_url || "");
  const [accounts, setAccounts] = useState<{ id: string; email: string; status: string }[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [reports, setReports] = useState<any[]>([]);
  const [sendingKind, setSendingKind] = useState<string | null>(null);
  const { user } = useAuth();
  const [testEmail, setTestEmail] = useState(user?.email || "");
  const [testing, setTesting] = useState(false);
  const [creds, setCreds] = useState<null | { subject: string; body: string }>(null);
  const confirm = useConfirm();
  const toggle = (path: string) => setRoutes((r) => r.includes(path) ? r.filter((p) => p !== path) : [...r, path]);

  // Open the compose box PRE-FILLED with the client's access credentials.
  const openCredentials = () => {
    const teamAcc = accounts.find((a) => a.email.toLowerCase() === CREDENTIALS_FROM);
    if (!teamAcc) { toast.error(`Conecta ${CREDENTIALS_FROM} en "Cuentas Email" para enviar credenciales.`); return; }
    const { subject, body } = credentialsEmailDraft({
      companyName: client.company_name, portalUrl: window.location.origin,
      email: client.email, passwordUrl: passwordPageUrl(),
    });
    setCreds({ subject, body });
  };

  // Send the credentials from team@onepulso.online (is_test → no quota, no log).
  const sendCredentials = async (subject: string, body: string) => {
    const teamAcc = accounts.find((a) => a.email.toLowerCase() === CREDENTIALS_FROM);
    if (!teamAcc) { toast.error(`No se encontró la cuenta ${CREDENTIALS_FROM}.`); return; }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ account_id: teamAcc.id, to_email: client.email, subject, body, is_test: true }),
      });
      const j = await resp.json();
      if (j.success) toast.success(`Credenciales enviadas a ${client.email}`);
      else toast.error(j.error || "No se pudieron enviar las credenciales");
    } catch (e: any) { toast.error(String(e?.message || e)); }
  };

  const loadReports = () => callAdmin({ action: "list_client_reports", user_id: client.id }).then((res) => { if (!res.error) setReports(res.reports || []); });

  // Load YOUR OWN (the agency's) connected accounts — reports are sent FROM one of them.
  // RLS scopes this to the logged-in agency user, so it's your accounts, not the client's.
  useEffect(() => {
    setLoadingAccounts(true);
    supabase.from("email_accounts").select("id, email, status").not("smtp_host", "is", null).order("email")
      .then(({ data }) => { setAccounts((data as any) || []); setLoadingAccounts(false); });
    loadReports();
  }, [client.id]);

  // Send a REAL report to the client right now. Uses the CURRENT form values (account +
  // "Enviar a"), so it works without needing to Save first.
  const sendNow = async (kind: "48h" | "weekly") => {
    if (!fromAccount) { toast.error("Elige primero la cuenta de envío"); return; }
    const recipient = toEmail.trim();
    if (!recipient) { toast.error("Escribe el email del cliente en 'Enviar a'"); return; }
    const ok = await confirm({
      title: "Enviar informe al cliente",
      description: `¿Enviar ahora el informe ${kind === "weekly" ? "semanal" : "de 48h"} a ${recipient}? Se enviará un email real al cliente.`,
      confirmText: "Enviar",
    });
    if (!ok) return;
    setSendingKind(kind);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-report`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ mode: "manual", client_user_id: client.id, kind, test_to: recipient, from_account_id: fromAccount }),
      });
      const j = await resp.json();
      if (j.ok) { toast.success(`Informe enviado a ${recipient}`); loadReports(); }
      else toast.error(j.error || "No se pudo enviar el informe");
    } catch (e: any) { toast.error(String(e?.message || e)); }
    setSendingKind(null);
  };

  // Test the send to an address YOU choose (default: your own email) — same report,
  // same sending account, but to you, so you can confirm it arrives before enabling.
  const testSend = async () => {
    if (!testEmail.trim()) { toast.error("Escribe un email para la prueba"); return; }
    if (!fromAccount) { toast.error("Elige primero la cuenta de envío"); return; }
    setTesting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-report`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ mode: "manual", client_user_id: client.id, kind: "48h", test_to: testEmail.trim(), from_account_id: fromAccount }),
      });
      const j = await resp.json();
      if (j.ok) { toast.success(`Prueba enviada a ${testEmail}. Revisa tu correo (y spam).`); loadReports(); }
      else toast.error(j.error || "No se pudo enviar la prueba");
    } catch (e: any) { toast.error(String(e?.message || e)); }
    setTesting(false);
  };

  return (
    <>
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display">Editar · {client.email}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label className="text-xs">Empresa</Label><Input value={company} onChange={(e) => setCompany(e.target.value)} /></div>
            <div className="space-y-1.5"><Label className="text-xs">Nueva contraseña</Label><Input type="text" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="(dejar vacío = sin cambio)" /></div>
            <div className="sm:col-span-2"><LogoField value={logoUrl} onChange={setLogoUrl} onColor={setBrandColor} /></div>
            <div className="space-y-1.5"><Label className="text-xs">Color de marca</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-border bg-background" />
                <Input value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="w-24" />
              </div>
            </div>
          </div>
          {/* Send access credentials from team@onepulso.online */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Button type="button" size="sm" variant="secondary" className="gap-1.5" onClick={openCredentials}>
              <KeyRound className="h-4 w-4" /> Enviar credenciales
            </Button>
            <span className="text-[11px] text-muted-foreground">Le manda un correo (desde {CREDENTIALS_FROM}) con su enlace, email y contraseña. Lo revisas antes de enviar.</span>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Secciones con acceso</Label>
            <SectionPicker selected={routes} onToggle={toggle} />
          </div>

          {/* Automated reports */}
          <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><FileBarChart className="h-4 w-4 text-primary" /> Informes automáticos</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">Informe cada 48h a las 10:00 (lun–jue) + repaso los viernes a las 10:00 + aviso de pocos contactos. Solo entre semana.</span>
              </span>
              <Checkbox checked={reportEnabled} onCheckedChange={(v) => setReportEnabled(!!v)} />
            </label>
            {reportEnabled && (
              <div className="space-y-3 border-t border-border/50 pt-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Enviar desde la cuenta (una tuya)</Label>
                  {loadingAccounts ? (
                    <p className="text-[11px] text-muted-foreground"><Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> Cargando cuentas…</p>
                  ) : accounts.length === 0 ? (
                    <p className="text-[11px] text-amber-600 dark:text-[#F6BB76]">No tienes ninguna cuenta de email conectada. Conéctala en "Cuentas Email".</p>
                  ) : (
                    <select
                      value={fromAccount}
                      onChange={(e) => setFromAccount(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                    >
                      <option value="">— Elige una cuenta —</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.email}{a.status !== "connected" ? ` (${a.status})` : ""}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Enviar a (el email del cliente)</Label>
                  <Input type="email" value={toEmail} onChange={(e) => setToEmail(e.target.value)} placeholder="cliente@empresa.com" className="h-9 text-sm" />
                  <p className="text-[10px] text-muted-foreground">Escribe aquí el correo del cliente — no hace falta que esté registrado en la plataforma. El informe se le enviará ahí.</p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Avisar cuando queden menos de … contactos</Label>
                  <Input type="number" min={0} value={threshold} onChange={(e) => setThreshold(Number(e.target.value) || 0)} className="w-32" />
                </div>
                <div className="space-y-1.5 border-t border-border/50 pt-3">
                  <Label className="text-xs">Probar envío (a tu email, no al cliente)</Label>
                  <div className="flex gap-2">
                    <Input type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="tu@email.com" className="h-9 text-sm" />
                    <Button size="sm" className="h-9 shrink-0 gap-1.5" disabled={!fromAccount || testing} onClick={testSend}>
                      {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} Probar envío
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Te envía el informe de este cliente a esa dirección para que compruebes que llega bien. No le llega al cliente.</p>
                </div>

                <div className="space-y-1.5 border-t border-border/50 pt-3">
                  <Label className="text-xs">Enviar el informe REAL al cliente ahora</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="gap-1.5" disabled={!fromAccount || !!sendingKind} onClick={() => sendNow("48h")}>
                      {sendingKind === "48h" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Enviar 48h ahora
                    </Button>
                    <Button size="sm" variant="outline" className="gap-1.5" disabled={!fromAccount || !!sendingKind} onClick={() => sendNow("weekly")}>
                      {sendingKind === "weekly" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Enviar semanal ahora
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Se enviará desde la cuenta elegida al email de "Enviar a" ({toEmail.trim() || "escríbelo arriba"}). No hace falta guardar para esto; guarda para dejarlo automático.</p>
                </div>
              </div>
            )}
          </div>

          {/* Report history */}
          {reports.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Historial de informes</Label>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {reports.map((r) => (
                  <div key={r.id} className="rounded border border-border/50 px-2 py-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-muted-foreground">
                        <span className="font-medium text-foreground">{r.kind === "weekly" ? "Semanal" : "48h"}</span>
                        {" · "}{new Date(r.created_at).toLocaleDateString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        {r.sent_to ? <> · <span className="text-foreground">{r.sent_to}</span></> : null}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {r.sent_ok ? <span className="text-emerald-600 dark:text-[#6FF6CC]">enviado</span> : <span className="text-muted-foreground" title={r.error || ""}>{r.error ? "error" : "—"}</span>}
                        {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Ver PDF</a>}
                      </span>
                    </div>
                    {r.message && (
                      <p className="mt-1 whitespace-pre-line border-t border-border/40 pt-1 text-[10px] leading-snug text-muted-foreground" title={r.message}>
                        {r.message.length > 220 ? r.message.slice(0, 220) + "…" : r.message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── AI auto-reply assistant (per client) ── */}
          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            <div className="flex items-center gap-2">
              <Checkbox id="ai-enabled" checked={aiEnabled} onCheckedChange={(v) => setAiEnabled(!!v)} />
              <Label htmlFor="ai-enabled" className="cursor-pointer text-sm font-medium">Asistente de IA (respuestas)</Label>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Cuando alguien responde a un correo de las cuentas de este cliente, la IA contesta con este prompt.
              Modo "con reglas": envía sola las dudas claras y las peticiones de reunión (comparte el link); lo negativo o ambiguo lo deja como <b>borrador</b> para revisar.
            </p>
            {aiEnabled && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Prompt (tono, qué vende, cómo responder, qué NO decir…)</Label>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    rows={6}
                    placeholder="Ej: Eres el asistente de {empresa}. Responde en español, cercano y profesional. Vendemos X. Si preguntan por precio, di que depende y ofrece una llamada. Nunca inventes datos. Si muestran interés o piden reunión, comparte el enlace del calendario."
                    className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                  <p className="text-[10px] text-muted-foreground">Se <b>guarda</b> con el cliente y la IA lo tiene en cuenta en cada respuesta. También sabe de qué campañas es este cliente.</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Enlace del calendario (para reuniones)</Label>
                  <Input value={aiCalendar} onChange={(e) => setAiCalendar(e.target.value)} placeholder="https://calendly.com/tu-cliente/30min" className="h-8 text-sm" />
                </div>
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={saving || routes.length === 0} onClick={() => onSave({
            company_name: company.trim() || null, logo_url: logoUrl.trim() || null,
            brand_color: brandColor || null, allowed_routes: routes,
            report_enabled: reportEnabled,
            report_from_account_id: reportEnabled ? (fromAccount || null) : null,
            report_to_email: reportEnabled ? (toEmail.trim() || null) : null,
            report_low_contacts_threshold: threshold,
            ai_reply_enabled: aiEnabled,
            ai_reply_prompt: aiPrompt.trim() || null,
            ai_reply_calendar_url: aiCalendar.trim() || null,
            ai_reply_mode: "rules",
            ...(newPassword ? { password: newPassword } : {}),
          })}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {creds && (
      <ComposeEmailDialog
        to={client.email}
        initialSubject={creds.subject}
        initialBody={creds.body}
        onClose={() => setCreds(null)}
        onSend={sendCredentials}
      />
    )}
    </>
  );
}
