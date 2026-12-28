import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { nEs, type AiCard } from "@/lib/funny-ai";
import { bajarCsv, leerLeads } from "@/lib/leads-csv";
import { ico } from "./iconos";

/* Funny y los leads (28-12-2026): cómo va una descarga, en directo, y el botón de bajarlos en CSV. */

export type Descarga = { status: string; requested: number; enriched: number; campaign_id: string | null; campaign_added: number; cerrado_at: string | null; credits_refunded: number; result_list_id: string | null; error: string | null; created_at: string };
const COLS = "status, requested, enriched, campaign_id, campaign_added, cerrado_at, credits_refunded, result_list_id, error, created_at";
const CADA_MS = 30_000;

/** En qué va el pedido: 0 pedido · 1 buscando · 2 llegando · 3 dentro. Puro. */
export function faseDescarga(j: Descarga | null): { paso: number; mal: boolean; texto: string } {
  if (!j) return { paso: 1, mal: false, texto: "Mirando cómo va…" };
  if (j.status === "failed") return { paso: 1, mal: true, texto: j.error || "No ha dado leads. Los coins se han devuelto." };
  if (j.status !== "completed") return { paso: 1, mal: false, texto: j.enriched > 0 ? `${nEs(j.enriched)} encontrados de ${nEs(j.requested)}` : "Tarda de unas horas a un par de días. Puedes cerrar esto: te aviso aquí cuando lleguen." };
  const vuelta = j.credits_refunded > 0 ? ` Te hemos devuelto ${nEs(j.credits_refunded)} coins.` : "";
  if (!j.campaign_id) return { paso: 3, mal: false, texto: `${nEs(j.enriched)} leads en tus Listas.${vuelta}` };
  if (!j.cerrado_at) return { paso: 2, mal: false, texto: `${nEs(j.enriched)} encontrados: entrando en la campaña…` };
  return { paso: 3, mal: false, texto: `${nEs(j.campaign_added)} leads dentro de la campaña.${vuelta}` };
}

export function DescargaVivo({ jobId, muestra }: { jobId: string; muestra?: Descarga }) {
  const [j, setJ] = useState<Descarga | null>(muestra ?? null);
  useEffect(() => {
    if (muestra) return;
    let vivo = true, t = 0;
    const mira = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from("lead_processing_jobs").select(COLS).eq("id", jobId).maybeSingle();
      if (!vivo) return;
      if (data) setJ(data as Descarga);
      if (!data || faseDescarga(data as Descarga).paso < 3 && data.status !== "failed") t = window.setTimeout(() => void mira(), CADA_MS);
    };
    void mira();
    return () => { vivo = false; clearTimeout(t); };
  }, [jobId, muestra]);
  const f = faseDescarga(j);
  return (
    <div className="fd" data-testid="fia-descarga" data-paso={f.paso} role="status">
      <ol className="fd-via">
        {["Pedido", "Buscando", j && !j.campaign_id ? "En Listas" : "En la campaña"].map((t, i) => {
          const hecho = f.paso > i || f.paso === 3, ahora = !f.mal && !hecho && f.paso === i || (i === 2 && f.paso === 2);
          return <li key={t} className={f.mal && i === 1 ? "mal" : hecho && !(i === 2 && f.paso < 3) ? "ok" : ahora ? "va" : ""}><i />{t}</li>;
        })}
      </ol>
      <p className={f.mal ? "mal" : undefined}>{f.texto}</p>
      {j?.status === "completed" && !j.campaign_id && j.result_list_id && <Link to="/leads" className="fa-b">Ver en Listas</Link>}
    </div>
  );
}

export function CsvCardView({ card }: { card: Extract<AiCard, { type: "csv" }> }) {
  const [baja, setBaja] = useState(false);
  const bajar = async () => {
    setBaja(true);
    try {
      const all = await leerLeads(card);
      if (!all.length) { toast.error("Ya no tiene leads."); return; }
      bajarCsv(all, card.nombre);
      toast.success(`${nEs(all.length)} leads descargados`);
    } catch { toast.error("No se pudo descargar. Vuelve a intentarlo."); } finally { setBaja(false); }
  };
  return (
    <div className="gp-ok fd-csv" data-testid="fia-csv">
      <span className="i" style={{ background: "linear-gradient(135deg,#03C8F0,#1D33FD)" }}>{ico("M12 4v11M7 11l5 5 5-5M5 20h14", 16, 2.2)}</span>
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5, overflowWrap: "anywhere" }}>{card.nombre}</b><span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{nEs(card.total)} leads · archivo CSV</span></span>
      <button type="button" className="fa-b p" disabled={baja} onClick={() => void bajar()}>{baja && <Loader2 className="h-4 w-4 animate-spin" />}Descargar CSV</button>
    </div>
  );
}
