// Funny Verified (29-12-2026): subes tu lista, se comprueba sola y te la descargas. La pantalla no nombra al proveedor.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/hooks/useConfirm";
import { useFileDrop } from "@/hooks/useFileDrop";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { notifyCoinsChanged, openCoinStore, COINS_CHANGED, fmtNum } from "@/lib/coins";
import { columnaCorreo, enMarcha, leerArchivo, nCorreos, prepara, sinExtension, type Tabla, type Verificacion } from "@/lib/funny-verified";
import { apiReal, FaltanCoins, type ApiVerified, type MiCampana, type MiLista, type Saldo } from "@/lib/funny-verified-api";
import { Listado } from "@/components/verified/Listado";
import { Revisar } from "@/components/verified/Revisar";
import { Marcha } from "@/components/verified/Marcha";
import { Listo, type Elegidas } from "@/components/verified/Listo";
import { D, Ico } from "@/components/verified/piezas";
import "@/components/verified/verified.css";

type Borrador = { nombre: string; tabla: Tabla; col: number; listaId: string | null };
type Ventana = null | { que: "listas"; listas: MiLista[] | null } | { que: "campana"; x: Elegidas; campanas: MiCampana[] | null } | { que: "guardar"; x: Elegidas };
const ESTADO: Record<string, string> = { active: "En marcha", paused: "En pausa", draft: "Borrador", completed: "Terminada" };
const dice = (e: unknown) => (e as Error)?.message || "Algo ha fallado. Prueba otra vez.";

export function VerificarView({ api }: { api: ApiVerified }) {
  const confirma = useConfirm(), nav = useNavigate(), [q, setQ] = useSearchParams(), abierta = q.get("lista");
  const [todas, setTodas] = useState<Verificacion[] | null>(null), [error, setError] = useState(false), [saldo, setSaldo] = useState<Saldo | null>(null);
  const [b, setB] = useState<Borrador | null>(null), [leyendo, setLeyendo] = useState(false), [enviando, setEnviando] = useState(false), [avisa, setAvisa] = useState(true), [parando, setParando] = useState("");
  const [w, setW] = useState<Ventana>(null), [texto, setTexto] = useState(""), [paso, setPaso] = useState<{ n: number; t: number } | null>(null);
  // El mismo número para reintentar la misma lista: así un corte de conexión nunca la cobra dos veces.
  const intento = useRef<{ de: string; id: string } | null>(null);
  const abre = useCallback((id: string | null) => { setB(null); setQ(id ? { lista: id } : {}); window.scrollTo({ top: 0 }); }, [setQ]);
  const cambia = useCallback((v: Verificacion) => setTodas((l) => (l?.some((x) => x.id === v.id) ? l.map((x) => (x.id === v.id ? v : x)) : [v, ...(l || [])])), []);

  const carga = useCallback(() => { setError(false); api.todas().then(setTodas, () => setError(true)); }, [api]);
  const cuentaSaldo = useCallback(() => { api.saldo().then(setSaldo, () => { /* se vuelve a pedir al revisar */ }); }, [api]);
  useEffect(() => { carga(); cuentaSaldo(); }, [carga, cuentaSaldo]);
  useEffect(() => { window.addEventListener(COINS_CHANGED, cuentaSaldo); return () => window.removeEventListener(COINS_CHANGED, cuentaSaldo); }, [cuentaSaldo]);

  // Mientras haya algo en marcha y la página esté a la vista, se pregunta cómo va.
  const vivas = (todas || []).filter(enMarcha).map((v) => v.id).join(","), actual = todas?.find((v) => v.id === abierta) ?? null;
  useEffect(() => {
    if (!vivas) return;
    let ocupado = false;
    const mira = async () => {
      if (ocupado || document.hidden) return;
      ocupado = true;
      for (const id of vivas.split(",").slice(0, 5)) {
        try { const v = await api.mira(id); cambia(v); if (!enMarcha(v)) { setParando((p) => (p === id ? "" : p)); notifyCoinsChanged(); if (v.status === "done") toast.success(`«${v.name}» ya está verificada`); } } catch { /* la siguiente vuelta */ }
      }
      ocupado = false;
    };
    const t = setInterval(() => void mira(), abierta ? 4000 : 10_000);
    void mira();
    return () => clearInterval(t);
  }, [vivas, abierta, api, cambia]);

  const pon = (nombre: string, tabla: Tabla, listaId: string | null) => {
    if (!tabla.filas.length) throw new Error("Esa lista está vacía.");
    const c = columnaCorreo(tabla);
    setB({ nombre, tabla, col: Math.max(0, c), listaId }); cuentaSaldo(); window.scrollTo({ top: 0 });
  };
  const lee = async (nombre: string, f: () => Promise<Tabla>, listaId: string | null = null) => {
    if (leyendo || enviando) return;
    setLeyendo(true);
    await new Promise((r) => setTimeout(r, 30));                 // que se vea «Leyendo…» antes de una lista grande
    try { pon(nombre, await f(), listaId); } catch (e) { toast.error(dice(e)); }
    setLeyendo(false);
  };
  const encima = useFileDrop((fs) => {
    if (w || enviando) return;
    if (fs.length > 1) toast.info("De una en una: abrimos la primera.");
    setQ({}); void lee(fs[0].name, () => leerArchivo(fs[0]));
  });
  const lista = useMemo(() => (b ? prepara(b.tabla, b.col) : null), [b]);

  const empieza = async () => {
    if (!b || !lista || enviando) return;
    const de = `${b.nombre}|${b.col}|${lista.total}|${lista.correos.length}|${lista.correos[0]}|${lista.correos[lista.correos.length - 1]}`;
    if (intento.current?.de !== de) intento.current = { de, id: crypto.randomUUID() };
    setEnviando(true);
    try {
      const v = await api.empieza({ id: intento.current.id, nombre: b.nombre, tabla: b.tabla, columna: b.tabla.cab[b.col], lista, avisa, listaId: b.listaId });
      intento.current = null; cambia(v); notifyCoinsChanged();
      if (v.status === "error") { toast.error(v.error || "No hemos podido verificar esta lista."); abre(null); } else abre(v.id);
    } catch (e) {
      if (e instanceof FaltanCoins) { setSaldo((s) => ({ free: false, ready: s?.ready ?? true, coins: e.available })); openCoinStore(); } else toast.error(dice(e));
    }
    setEnviando(false);
  };
  const para = async (v: Verificacion) => {
    if (!(await confirma({ title: "¿Detener la verificación?", description: `No se puede reanudar. Te quedas con lo comprobado hasta ahora${v.coins_charged ? " y te devolvemos los coins del resto" : ""}.`, confirmText: "Detener", cancelText: "Seguir" }))) return;
    setParando(v.id);
    try { cambia(await api.para(v.id)); } catch (e) { setParando(""); toast.error(dice(e)); }
  };
  const borra = async (v: Verificacion) => {
    if (!(await confirma({ title: `¿Borrar «${v.name}»?`, description: "Se borra la lista y su resultado de Funny Verified. No se puede deshacer.", confirmText: "Borrar", destructive: true }))) return;
    try { await api.borra(v.id); setTodas((l) => l?.filter((x) => x.id !== v.id) ?? l); } catch (e) { toast.error(dice(e)); }
  };

  const abreListas = () => { setW({ que: "listas", listas: null }); api.misListas().then((listas) => setW((x) => (x?.que === "listas" ? { que: "listas", listas } : x)), (e) => { setW(null); toast.error(dice(e)); }); };
  const abreCampana = (x: Elegidas) => { setTexto(""); setW({ que: "campana", x, campanas: null }); api.misCampanas().then((campanas) => setW((y) => (y?.que === "campana" ? { ...y, campanas } : y)), (e) => { setW(null); toast.error(dice(e)); }); };
  const guarda = async (x: Elegidas, f: (p: (n: number) => void) => Promise<{ id: string; entraron: number; fallaron: number }>, donde: string, ver: (id: string) => string) => {
    setPaso({ n: 0, t: x.salidas.length });
    try {
      const r = await f((n) => setPaso({ n, t: x.salidas.length }));
      setW(null);
      const fuera = x.salidas.length - r.entraron;
      (r.fallaron ? toast.warning : toast.success)(`${nCorreos(r.entraron)} en «${donde}»`, { description: r.fallaron ? `${fmtNum(r.fallaron)} no se pudieron guardar.` : fuera > 0 ? `${fmtNum(fuera)} no se han añadido porque ya estaban ahí o están en Bloqueados.` : undefined, action: { label: "Abrir", onClick: () => nav(ver(r.id)) }, duration: 10_000 });
    } catch (e) { toast.error(dice(e)); }
    setPaso(null);
  };
  const aCampana = async (x: Elegidas, c: MiCampana | null) => {
    if (c?.status === "active" && !(await confirma({ title: `«${c.name}» está en marcha`, description: `Al añadir ${nCorreos(x.salidas.length)}, la campaña empezará a escribirles en su horario.`, confirmText: "Añadir" }))) return;
    const nombre = c?.name ?? texto.trim();
    await guarda(x, (p) => api.aCampana(c ? { id: c.id } : { nueva: nombre }, x.tabla, actual!.email_column, x.salidas, p), nombre, () => `/campaigns?q=${encodeURIComponent(nombre)}`);
  };
  const busca = texto.trim().toLowerCase();

  return (
    <div className="fv">
      {encima && !w && (b || abierta) && <div className="fv-suelta">Suelta para verificar esta lista</div>}
      {b && lista ? <Revisar nombre={b.nombre} tabla={b.tabla} col={b.col} lista={lista} saldo={saldo} avisa={avisa} enviando={enviando} onCol={(col) => setB({ ...b, col })} onAvisa={() => setAvisa((x) => !x)} onEmpieza={() => void empieza()} onCoins={openCoinStore} onVolver={() => abre(null)} />
        : actual && enMarcha(actual) ? <Marcha v={actual} parando={parando === actual.id} onPara={() => void para(actual)} onVolver={() => abre(null)} />
          : actual && actual.status !== "error" ? <Listo key={actual.id} v={actual} trae={api.resultado} onCampana={abreCampana} onLista={(x) => { setTexto(`${sinExtension(actual.name)} verificada`); setW({ que: "guardar", x }); }} onVolver={() => abre(null)} />
            : <Listado todas={todas} error={error} leyendo={leyendo} activo={saldo?.ready !== false} encima={encima} onArchivo={(f) => void lee(f.name, () => leerArchivo(f))} onMisListas={abreListas} onAbre={(v) => abre(v.id)} onBorra={(v) => void borra(v)} onReintenta={carga} />}

      <Dialog open={!!w} onOpenChange={(o) => { if (!o && !paso) setW(null); }}>
        <DialogContent className="sm:max-w-[480px]">
          {w?.que === "listas" && <><DialogHeader><DialogTitle>¿Qué lista verificamos?</DialogTitle><DialogDescription>El resultado quedará apuntado en sus contactos.</DialogDescription></DialogHeader>
            <div className="fv-dlg">{!w.listas ? <span className="fv-s">Cargando…</span> : !w.listas.length ? <span className="fv-s">Aún no tienes listas guardadas.</span> : w.listas.map((l) => (
              <button key={l.id} type="button" className="fv-op" disabled={!l.n} onClick={() => { setW(null); void lee(l.name, () => api.leeLista(l.id), l.id); }}><Ico d={D.lista} t={17} /><span>{l.name}</span><small>{fmtNum(l.n)}</small></button>))}</div></>}
          {w?.que === "campana" && <><DialogHeader><DialogTitle>Llevar a una campaña</DialogTitle><DialogDescription>{paso ? `Guardando ${fmtNum(paso.n)} de ${fmtNum(paso.t)}…` : `${nCorreos(w.x.salidas.length)}, con todas sus columnas.`}</DialogDescription></DialogHeader>
            <input className="fv-inp" value={texto} disabled={!!paso} onChange={(e) => setTexto(e.target.value)} placeholder="Busca una campaña o escribe un nombre nuevo" aria-label="Campaña" />
            <div className="fv-dlg">{busca && !w.campanas?.some((c) => c.name.toLowerCase() === busca) && <button type="button" className="fv-op" disabled={!!paso} onClick={() => void aCampana(w.x, null)}><Ico d={D.mas} t={17} /><span>Crear «{texto.trim()}»</span></button>}
              {!w.campanas ? <span className="fv-s">Cargando…</span> : w.campanas.filter((c) => c.name.toLowerCase().includes(busca)).map((c) => <button key={c.id} type="button" className="fv-op" disabled={!!paso} onClick={() => void aCampana(w.x, c)}><Ico d={D.camp} t={17} /><span>{c.name}</span><small>{ESTADO[c.status] ?? ""}</small></button>)}</div></>}
          {w?.que === "guardar" && <form style={{ display: "contents" }} onSubmit={(e) => { e.preventDefault(); if (texto.trim() && !paso) void guarda(w.x, (p) => api.aLista(texto, w.x.tabla, actual!.email_column, w.x.salidas, p), texto.trim(), (id) => `/leads/contactos?lista=${id}`); }}>
            <DialogHeader><DialogTitle>Guardar en Listas</DialogTitle><DialogDescription>{paso ? `Guardando ${fmtNum(paso.n)} de ${fmtNum(paso.t)}…` : `${nCorreos(w.x.salidas.length)}, con todas sus columnas.`}</DialogDescription></DialogHeader>
            <input className="fv-inp" value={texto} disabled={!!paso} maxLength={120} onChange={(e) => setTexto(e.target.value)} aria-label="Nombre de la lista" /><button type="submit" className="fv-b" disabled={!texto.trim() || !!paso}>{paso ? "Guardando…" : "Guardar"}</button></form>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function Verificar() {
  const demo = import.meta.env.DEV && window.location.pathname.startsWith("/_diseno/"), { user } = useAuth();
  const [api, setApi] = useState<ApiVerified | null>(demo ? null : apiReal);
  useEffect(() => { if (import.meta.env.DEV && demo) void import("./dev/verified-demo").then((m) => setApi(m.apiDemo)); }, [demo]);
  return api && (demo || user) ? <VerificarView api={api} /> : null;
}
