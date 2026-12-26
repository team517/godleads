import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ListChecks, Loader2, Search, SpellCheck, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { colorEtiqueta, columnasDe, type TrabajoCola } from "@/lib/personalization-queue";
import {
  corregirLista, idsDeLista, leadsDeLista, resumenCorreccion,
  type FiltroLeads, type LeadLista, type ResumenCorreccion,
} from "@/lib/personalization-store";

/* «Corrección»: los leads que salieron con error se rehacen y los que ya están escritos los revisa la
   IA contra los datos del lead (nombre, empresa, idioma, instrucciones). Se eligen listas enteras o,
   dentro de una, los leads que se quieran. */

const POR_PAGINA = 50;
const num = (n: number) => n.toLocaleString("es-ES");
const FILTROS: { id: FiltroLeads; txt: string }[] = [
  { id: "todos", txt: "Todos" }, { id: "error", txt: "Con error" }, { id: "sin_revisar", txt: "Sin revisar" }, { id: "corregidos", txt: "Corregidos" },
];

/** Lo que se hará con una lista entera. */
export function planDe(h: TrabajoCola, r: ResumenCorreccion): { rehacer: number; revisar: number; revisados: number } {
  const x = r[h.id];
  const rehacer = x?.errores ?? h.failed ?? 0;
  const revisados = x?.revisados ?? 0;
  return { rehacer, revisar: Math.max(0, (h.done || 0) - rehacer - revisados), revisados };
}
/** Parada a medias: corregirla entera también escribiría los que faltan, así que no entra sola. */
export const paradaAMedias = (h: TrabajoCola) => h.status === "cancelled" && (h.done || 0) < (h.total || 0);

const sinEtiquetas = (s: string) => s.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  listas: TrabajoCola[];
  onStarted: () => void;
}

export default function CorreccionDialog({ open, onOpenChange, listas, onStarted }: Props) {
  const [resumen, setResumen] = useState<ResumenCorreccion>({});
  const [cargando, setCargando] = useState(false);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  /** Leads elegidos a mano, por lista. Sin entrada = la lista entera. */
  const [sueltos, setSueltos] = useState<Record<string, number[]>>({});
  const [viendo, setViendo] = useState<TrabajoCola | null>(null);
  const [enviando, setEnviando] = useState(false);

  const posibles = useMemo(() => listas.filter((h) => h.status !== "uploading" && (h.done || 0) > 0), [listas]);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setSueltos({}); setViendo(null); setCargando(true);
    setElegidas(new Set(posibles.filter((h) => !paradaAMedias(h)).map((h) => h.id)));
    resumenCorreccion(supabase, posibles.map((h) => h.id))
      .then((r) => { if (vivo) setResumen(r); })
      .catch((e) => toast.error(`No se pudo mirar qué hay que corregir: ${e?.message || e}`))
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
    // Sólo al abrir: la cola se refresca cada pocos segundos y no debe borrar lo elegido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const marcar = (id: string, si: boolean) => setElegidas((p) => { const n = new Set(p); if (si) n.add(id); else n.delete(id); return n; });
  const todas = posibles.length > 0 && posibles.every((h) => elegidas.has(h.id));

  const total = useMemo(() => {
    let rehacer = 0, revisar = 0, aMano = 0, listasN = 0;
    for (const h of posibles) {
      if (!elegidas.has(h.id)) continue;
      const s = sueltos[h.id];
      if (s) { aMano += s.length; if (s.length) listasN++; continue; }
      const p = planDe(h, resumen);
      rehacer += p.rehacer; revisar += p.revisar;
      if (p.rehacer + p.revisar > 0) listasN++;
    }
    return { rehacer, revisar, aMano, listasN, leads: rehacer + revisar + aMano };
  }, [posibles, elegidas, sueltos, resumen]);

  const empezar = async () => {
    if (enviando || !total.leads) return;
    setEnviando(true);
    let rehacer = 0, revisar = 0; const fallos: string[] = [];
    for (const h of posibles) {
      if (!elegidas.has(h.id)) continue;
      const s = sueltos[h.id];
      if (s ? !s.length : planDe(h, resumen).rehacer + planDe(h, resumen).revisar === 0) continue;
      try {
        const r = await corregirLista(supabase, h.id, s || null);
        rehacer += r.rehacer; revisar += r.revisar;
      } catch (e: any) { fallos.push(`${h.filename || "lista"}: ${e?.message || e}`); }
    }
    setEnviando(false);
    if (fallos.length) toast.error(`No se pudo empezar en ${fallos.length} ${fallos.length === 1 ? "lista" : "listas"}. ${fallos[0]}`, { duration: 10000 });
    if (rehacer + revisar > 0) {
      toast.success(`Revisión en marcha. ${rehacer ? `${num(rehacer)} con error se escriben de nuevo; del resto, sólo` : "Sólo"} se arreglan los que estén mal. Puedes cerrar el PC.`);
      onStarted(); onOpenChange(false);
    } else if (!fallos.length) toast.info("Ya estaba todo revisado.");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100vw-24px)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        {viendo ? (
          <ElegirLeads
            lista={viendo}
            inicial={sueltos[viendo.id] || []}
            onVolver={() => setViendo(null)}
            onAceptar={(idx) => {
              setSueltos((p) => { const n = { ...p }; if (idx.length) n[viendo.id] = idx; else delete n[viendo.id]; return n; });
              if (idx.length) marcar(viendo.id, true);
              setViendo(null);
            }}
          />
        ) : (
          <>
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 text-left">
              <DialogTitle className="flex items-center gap-2.5 font-display text-[19px]"><SpellCheck className="h-5 w-5 text-primary" /> Corrección</DialogTitle>
              <DialogDescription className="text-[13px] leading-[1.5]">
                Es una revisión: se lee cada mensaje y sólo se arreglan los que estén mal. Los que están bien se quedan igual.
              </DialogDescription>
            </DialogHeader>

            <label className="flex cursor-pointer items-center gap-3 border-b border-border px-6 py-3 text-[13px] font-medium text-foreground">
              <Checkbox checked={todas} onCheckedChange={(v) => setElegidas(v === true ? new Set(posibles.map((h) => h.id)) : new Set())} aria-label="Seleccionar todas las listas" />
              Seleccionar todas <span className="font-normal text-muted-foreground">({num(posibles.length)})</span>
              {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </label>

            <ul className="min-h-0 flex-1 divide-y divide-border/70 overflow-y-auto">
              {posibles.length === 0 && <li className="px-6 py-10 text-center text-[14px] text-muted-foreground">Aún no hay listas con mensajes.</li>}
              {posibles.map((h) => {
                const p = planDe(h, resumen), s = sueltos[h.id], nada = !s && p.rehacer + p.revisar === 0;
                return (
                  <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-6 py-3">
                    <Checkbox id={`corr-${h.id}`} checked={elegidas.has(h.id)} onCheckedChange={(v) => marcar(h.id, v === true)} />
                    <label htmlFor={`corr-${h.id}`} className="min-w-0 flex-1 basis-[220px] cursor-pointer">
                      <span className="block truncate text-[13.5px] font-medium text-foreground">{h.filename || "sin nombre"}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
                        {h.label && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: colorEtiqueta(h.label) }}><Tag className="h-3 w-3" />{h.label}</span>}
                        {s ? <span className="font-medium text-primary">Sólo {num(s.length)} {s.length === 1 ? "lead elegido" : "leads elegidos"}</span> : (
                          <>
                            {p.rehacer > 0 && <span className="text-destructive">{num(p.rehacer)} con error</span>}
                            {p.revisar > 0 && <span>{num(p.revisar)} por revisar</span>}
                            {p.revisados > 0 && <span className="text-success">{num(p.revisados)} ya revisados</span>}
                            {nada && p.revisados === 0 && <span>Nada que corregir</span>}
                          </>
                        )}
                        {paradaAMedias(h) && !s && <span className="basis-full text-warning">Está parada: corregirla entera también escribe los {num((h.total || 0) - (h.done || 0))} que faltan.</span>}
                      </span>
                    </label>
                    {s && (
                      <button type="button" className="soft-action" title="Volver a la lista entera" aria-label="Volver a la lista entera" onClick={() => setSueltos((x) => { const n = { ...x }; delete n[h.id]; return n; })}><X className="h-4 w-4" /></button>
                    )}
                    <button type="button" onClick={() => setViendo(h)} className="soft-control inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3 text-[12.5px]">
                      <ListChecks className="h-3.5 w-3.5" /> Elegir leads
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
              <p className="text-[13px] text-muted-foreground" aria-live="polite">
                {total.leads === 0 ? "Elige al menos una lista con algo que corregir." : (
                  <>{[
                    total.rehacer ? `${num(total.rehacer)} con error se rehacen` : "", total.revisar ? `${num(total.revisar)} se revisan y sólo se arreglan los malos` : "",
                    total.aMano ? `${num(total.aMano)} elegidos a mano` : "",
                  ].filter(Boolean).join(" · ")} · en {num(total.listasN)} {total.listasN === 1 ? "lista" : "listas"}</>
                )}
              </p>
              <button type="button" onClick={() => void empezar()} disabled={!total.leads || enviando || cargando} className="soft-primary soft-primary-sm inline-flex items-center gap-2 disabled:pointer-events-none disabled:opacity-50">
                {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <SpellCheck className="h-4 w-4" />} Revisar {total.leads ? num(total.leads) : ""}
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ElegirLeads({ lista, inicial, onVolver, onAceptar }: { lista: TrabajoCola; inicial: number[]; onVolver: () => void; onAceptar: (idx: number[]) => void }) {
  const [filtro, setFiltro] = useState<FiltroLeads>((lista.failed || 0) > 0 ? "error" : "todos");
  const [escrito, setEscrito] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [datos, setDatos] = useState<{ leads: LeadLista[]; total: number }>({ leads: [], total: 0 });
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [sel, setSel] = useState<Set<number>>(new Set(inicial));
  const [abierto, setAbierto] = useState<number | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const columna = lista.email_column || columnasDe(lista.columns, []).find((c) => /e-?mail|correo/i.test(c)) || "";

  useEffect(() => { const t = setTimeout(() => { setBusca(escrito); setPagina(0); }, 350); return () => clearTimeout(t); }, [escrito]);
  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    leadsDeLista(supabase, lista.id, { filtro, busca, columna, pagina, porPagina: POR_PAGINA })
      .then((d) => { if (vivo) { setDatos(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [lista.id, filtro, busca, columna, pagina]);

  const marcar = (idx: number[], si: boolean) => setSel((p) => { const n = new Set(p); idx.forEach((i) => (si ? n.add(i) : n.delete(i))); return n; });
  const enPagina = datos.leads.map((l) => l.idx);
  const todosPagina = enPagina.length > 0 && enPagina.every((i) => sel.has(i));
  const paginas = Math.max(1, Math.ceil(datos.total / POR_PAGINA));
  const elegirTodos = async () => {
    setEligiendo(true);
    try { marcar(await idsDeLista(supabase, lista.id, { filtro, busca, columna, total: datos.total }), true); }
    catch (e: any) { toast.error(`No se pudieron elegir todos: ${e?.message || e}`); }
    setEligiendo(false);
  };

  return (
    <>
      <DialogHeader className="border-b border-border px-6 pb-4 pt-6 text-left">
        <DialogTitle className="flex items-center gap-2 pr-6 font-display text-[17px]">
          <button type="button" onClick={onVolver} className="soft-action shrink-0" aria-label="Volver a las listas"><ArrowLeft className="h-4 w-4" /></button>
          <span className="truncate">{lista.filename || "Lista"}</span>
        </DialogTitle>
        <DialogDescription className="sr-only">Elige los leads que quieres revisar.</DialogDescription>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {FILTROS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => { setFiltro(f.id); setPagina(0); }}
              className={`rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors ${filtro === f.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>
              {f.txt}
            </button>
          ))}
          {columna && (
            <span className="relative min-w-[170px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={escrito} onChange={(e) => setEscrito(e.target.value)} placeholder="Buscar por email" aria-label="Buscar por email" className="h-9 pl-8 text-[13px]" />
            </span>
          )}
        </div>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-3 border-b border-border px-6 py-2.5 text-[12.5px]">
        <label className="flex cursor-pointer items-center gap-3 font-medium text-foreground">
          <Checkbox checked={todosPagina} disabled={!enPagina.length} onCheckedChange={(v) => marcar(enPagina, v === true)} aria-label="Elegir los de esta página" /> Esta página
        </label>
        {datos.total > enPagina.length && (
          <button type="button" onClick={() => void elegirTodos()} disabled={eligiendo} className="font-semibold text-primary hover:underline disabled:opacity-50">
            {eligiendo ? "Eligiendo…" : `Elegir los ${num(datos.total)}`}
          </button>
        )}
        {sel.size > 0 && <button type="button" onClick={() => setSel(new Set())} className="text-muted-foreground hover:text-foreground">Quitar selección</button>}
        <span className="ml-auto flex items-center gap-1 text-muted-foreground">
          <button type="button" className="soft-action disabled:opacity-40" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></button>
          <span className="tabular-nums">{pagina + 1}/{num(paginas)}</span>
          <button type="button" className="soft-action disabled:opacity-40" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)} aria-label="Página siguiente"><ChevronRight className="h-4 w-4" /></button>
        </span>
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-border/70 overflow-y-auto">
        {estado === "error" && <li className="px-6 py-10 text-center text-[13.5px] text-destructive">No se pudieron cargar los leads. Cambia de filtro o vuelve a abrirlo.</li>}
        {estado === "cargando" && !datos.leads.length && <li className="flex justify-center px-6 py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></li>}
        {estado === "listo" && !datos.leads.length && <li className="px-6 py-10 text-center text-[13.5px] text-muted-foreground">No hay ninguno.</li>}
        {estado !== "error" && datos.leads.map((l) => {
          const email = String(l.data?.[columna] ?? "") || `Fila ${l.idx + 1}`;
          const texto = l.error ? "" : sinEtiquetas(l.message || "");
          const ver = abierto === l.idx;
          return (
            <li key={l.idx} className={`flex items-start gap-3 px-6 py-3 ${estado === "cargando" ? "opacity-60" : ""}`}>
              <Checkbox className="mt-1" checked={sel.has(l.idx)} onCheckedChange={(v) => marcar([l.idx], v === true)} aria-label={`Elegir ${email}`} />
              <button type="button" onClick={() => setAbierto(ver ? null : l.idx)} aria-expanded={ver} className="min-w-0 flex-1 text-left">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate text-[13px] font-medium text-foreground">{email}</span>
                  {l.error ? <span className="soft-state soft-state-bad">Error</span>
                    : l.revision === "corregido" ? <span className="soft-state soft-state-good">Arreglado</span>
                    : l.revision === "rehecho" ? <span className="soft-state soft-state-good">Rehecho</span>
                    : l.revision === "ok" ? <span className="soft-state soft-state-good">Revisado</span>
                    : l.revision === "fallo" ? <span className="soft-state soft-state-wait">Sin poder revisar</span> : null}
                </span>
                {l.revision_nota && <span className="mt-0.5 block text-[12px] text-primary">{l.revision_nota}</span>}
                <span className={`mt-0.5 block whitespace-pre-wrap break-words text-[12.5px] leading-[1.5] text-muted-foreground ${ver ? "" : "line-clamp-2"}`}>
                  {l.error ? "No se pudo escribir. Al corregirlo se hace de nuevo." : ver ? texto : texto.replace(/\s+/g, " ")}
                </span>
                {ver && l.antes && (
                  <span className="mt-2 block whitespace-pre-wrap break-words rounded-[9px] border border-border bg-muted/40 p-3 text-[12px] leading-[1.5] text-muted-foreground">
                    <b className="mb-1 block text-foreground">Antes</b>{sinEtiquetas(l.antes)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
        <p className="text-[13px] text-muted-foreground" aria-live="polite">{sel.size ? `${num(sel.size)} ${sel.size === 1 ? "elegido" : "elegidos"}` : "Sin elegir ninguno se revisa la lista entera."}</p>
        <button type="button" onClick={() => onAceptar([...sel].sort((a, b) => a - b))} className="soft-primary soft-primary-sm inline-flex items-center gap-2">
          {sel.size ? "Usar estos" : "Volver"}
        </button>
      </div>
    </>
  );
}
