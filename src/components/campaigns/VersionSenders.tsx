import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Search, Tag, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { leerRemitentes, normalNombre, repartoDe, type CuentaEnvio, type Remitentes } from "@/lib/version-senders";
import "./campaigns-design.css";

/* «¿Quién envía esta versión?» (28-12-2026): Carla sólo la A, Carol sólo la B. Se elige por persona
   (el nombre de la cuenta), por etiqueta o cuenta a cuenta. Al elegir a alguien que ya enviaba otra
   versión, se MUEVE: cada persona tiene una sola. Abajo se ve el reparto real, contado con la misma
   regla que usa el motor de envío. */

export type CuentaCampana = CuentaEnvio & { id: string; email: string };
/** Una versión que se envía, en el orden del motor. */
export interface VersionReparto { slot: number; label: string; senders: Remitentes | null; body: string }

const TONOS = ["#1D33FD", "#BE04FA", "#0E96FE", "#6A1BFD", "#00A6CC"];
export const tonoVersion = (slot: number) => TONOS[slot % TONOS.length];
const inicial = (s: string) => (s.trim()[0] || "?").toUpperCase();
const n1 = (n: number) => `${n.toLocaleString("es-ES")} ${n === 1 ? "cuenta" : "cuentas"}`;

type Clave = "names" | "tags" | "emails";
const tiene = (r: Remitentes | null, k: Clave, v: string) => (r?.[k] || []).some((x) => normalNombre(x) === normalNombre(v));
const poner = (r: Remitentes | null, k: Clave, v: string): Remitentes | null => (tiene(r, k, v) ? r : { ...(r || {}), [k]: [...(r?.[k] || []), v] });
const quitar = (r: Remitentes | null, k: Clave, v: string): Remitentes | null =>
  leerRemitentes({ ...(r || {}), [k]: (r?.[k] || []).filter((x) => normalNombre(x) !== normalNombre(v)) });

/** Mueve a alguien a una versión (y lo saca de las demás); si ya estaba en ella, lo quita. */
export function moverRemitente(vs: VersionReparto[], slot: number, k: Clave, valor: string): VersionReparto[] {
  const estaba = tiene(vs.find((v) => v.slot === slot)?.senders ?? null, k, valor);
  return vs.map((v) => ({ ...v, senders: v.slot === slot && !estaba ? poner(v.senders, k, valor) : quitar(v.senders, k, valor) }));
}

/** El paso tal como lo leería el motor con este reparto. */
const comoPaso = (vs: VersionReparto[]) => ({ senders: vs[0]?.senders ?? null, variants: vs.slice(1).map((v) => ({ body: v.body, senders: v.senders })) });

export function gruposDeCuentas(cuentas: CuentaCampana[]) {
  const nombres = new Map<string, { nombre: string; n: number }>(), tags = new Map<string, { nombre: string; n: number }>();
  const suma = (m: typeof nombres, v: string) => { const k = normalNombre(v); if (!k) return; const x = m.get(k); if (x) x.n++; else m.set(k, { nombre: v.trim(), n: 1 }); };
  for (const c of cuentas) { suma(nombres, c.first_name || ""); for (const t of c.tags || []) suma(tags, String(t)); }
  const orden = (m: typeof nombres) => [...m.values()].sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre));
  return { nombres: orden(nombres), tags: orden(tags) };
}

/** La línea de la tarjeta de versión: caras y quién la envía. */
export function QuienEnvia({ senders, repartida, total, onClick, slot }: { senders: Remitentes | null; repartida: boolean; /** null: aún no se saben las cuentas. */ total: number | null; onClick: () => void; slot: number }) {
  const quienes = [...(senders?.names || []), ...(senders?.tags || []), ...(senders?.emails || [])];
  return (
    <button type="button" className={cn("fc-quien", senders && "on")} onClick={(e) => { e.stopPropagation(); onClick(); }} title="Elegir qué cuentas envían esta versión">
      {quienes.length ? (
        <span className="fc-caras" aria-hidden="true">
          {quienes.slice(0, 3).map((q) => <i key={q} style={{ background: tonoVersion(slot) }}>{inicial(q)}</i>)}
        </span>
      ) : <Users className="h-4 w-4 shrink-0" aria-hidden="true" />}
      <span className="fc-quien-t">
        {quienes.length ? <>Solo <b>{quienes.length <= 2 ? quienes.join(" y ") : `${quienes[0]} y ${quienes.length - 1} más`}</b></> : repartida ? "Las demás cuentas" : "Cualquier cuenta"}
      </span>
      {repartida && total !== null && <span className={cn("fc-quien-n", total === 0 && "mal")}>{total.toLocaleString("es-ES")}</span>}
    </button>
  );
}

export function QuienEnviaDialog({ open, onOpenChange, slot, versiones, cuentas, otros, onSave }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  slot: number;
  versiones: VersionReparto[];
  cuentas: CuentaCampana[];
  /** Los demás correos de la secuencia que tienen estas mismas versiones, y los que no. */
  otros: { con: number[]; sin: number[] };
  onSave: (vs: VersionReparto[], enTodos: boolean) => Promise<boolean>;
}) {
  const [vs, setVs] = useState(versiones);
  const [ver, setVer] = useState<Clave>("names");
  const [q, setQ] = useState("");
  const [enTodos, setEnTodos] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setVs(versiones); setQ(""); setVer("names"); setEnTodos(true); setBusy(false); } /* sólo al abrir */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const { nombres, tags } = useMemo(() => gruposDeCuentas(cuentas), [cuentas]);
  const reparto = useMemo(() => repartoDe(comoPaso(vs), cuentas), [vs, cuentas]);
  const hay = vs.some((v) => v.senders);
  const mia = vs.find((v) => v.slot === slot);
  const filas = (ver === "names" ? nombres.map((x) => ({ valor: x.nombre, sub: n1(x.n) }))
    : ver === "tags" ? tags.map((x) => ({ valor: x.nombre, sub: n1(x.n) }))
      : cuentas.map((c) => ({ valor: c.email, sub: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Sin nombre" })))
    .filter((f) => normalNombre(`${f.valor} ${f.sub}`).includes(normalNombre(q)));
  const donde = (valor: string) => vs.find((v) => tiene(v.senders, ver, valor));
  const vacias = vs.filter((v, i) => v.senders && reparto.porVersion[i]?.length === 0);

  const guardar = async () => {
    setBusy(true);
    if (await onSave(vs, enTodos && otros.con.length > 0)) onOpenChange(false);
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fc-root fc-qe max-h-[92dvh] gap-0 overflow-hidden p-0 sm:max-w-[560px]" style={{ borderRadius: 22 }}>
        <div className="fc-qe-h">
          <span className="fc-qe-l" style={{ background: tonoVersion(slot) }}>{mia?.label}</span>
          <div style={{ minWidth: 0 }}>
            <DialogTitle className="fc-qe-t">¿Quién envía la versión {mia?.label}?</DialogTitle>
            <DialogDescription className="fc-qe-d">Las cuentas que elijas solo enviarán esta versión. Nunca otra.</DialogDescription>
          </div>
        </div>

        <div className="fc-qe-b">
          <div className="fc-qe-f">
            <div className="fc-qe-tabs" role="tablist">
              {([["names", "Personas"], ["tags", "Etiquetas"], ["emails", "Cuentas"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={ver === k} className={ver === k ? "on" : ""} onClick={() => { setVer(k); setQ(""); }}>{t}</button>
              ))}
            </div>
            <label className="fc-qe-q"><Search className="h-4 w-4" aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar" /></label>
          </div>

          <div className="fc-qe-lista">
            {cuentas.length === 0 ? <p className="fc-qe-nada">Esta campaña todavía no tiene cuentas. Añádelas en «Opciones» y vuelve aquí.</p>
              : filas.length === 0 ? <p className="fc-qe-nada">{q ? "Nadie con ese nombre." : ver === "tags" ? "Tus cuentas no tienen etiquetas." : "Tus cuentas no tienen nombre."}</p>
                : filas.slice(0, 200).map((f) => {
                  const en = donde(f.valor), aqui = en?.slot === slot;
                  return (
                    <button key={f.valor} type="button" aria-pressed={aqui} className={cn("fc-qe-i", aqui && "on")} onClick={() => setVs((p) => moverRemitente(p, slot, ver, f.valor))}>
                      <span className="fc-qe-c" style={en ? { background: tonoVersion(en.slot), color: "#fff" } : undefined}>{ver === "tags" ? <Tag className="h-4 w-4" /> : inicial(f.valor)}</span>
                      <span style={{ minWidth: 0, flex: 1 }}><b>{f.valor}</b><small>{f.sub}</small></span>
                      {en && !aqui && <span className="fc-qe-otra" style={{ color: tonoVersion(en.slot) }}>Envía la {en.label}</span>}
                      <span className={cn("fc-qe-ok", aqui && "on")} aria-hidden="true">{aqui && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
                    </button>
                  );
                })}
            {filas.length > 200 && <p className="fc-qe-nada">Hay {filas.length - 200} más: usa el buscador.</p>}
          </div>

          {cuentas.length > 0 && (
            <div className="fc-qe-r" aria-live="polite">
              <div className="fc-qe-barra" aria-hidden="true">
                {hay ? vs.map((v, i) => <i key={v.slot} style={{ flexGrow: reparto.porVersion[i]?.length || 0, background: tonoVersion(v.slot) }} />) : <i style={{ flexGrow: 1, background: "linear-gradient(90deg,#00CFFF,#1D33FD,#BE04FA)" }} />}
                {reparto.sinVersion.length > 0 && <i style={{ flexGrow: reparto.sinVersion.length, background: "#D4D4DC" }} />}
              </div>
              <div className="fc-qe-ley">
                {vs.map((v, i) => <span key={v.slot}><i style={{ background: tonoVersion(v.slot) }} />Versión {v.label} · {hay ? n1(reparto.porVersion[i]?.length || 0) : "todas"}</span>)}
                {reparto.sinVersion.length > 0 && <span><i style={{ background: "#D4D4DC" }} />Sin versión · {n1(reparto.sinVersion.length)}</span>}
              </div>
              {reparto.sinVersion.length > 0 && (
                <p className="fc-qe-av"><AlertTriangle className="h-4 w-4 shrink-0" /><span>{n1(reparto.sinVersion.length)} se {reparto.sinVersion.length === 1 ? "queda" : "quedan"} sin versión y no {reparto.sinVersion.length === 1 ? "enviará" : "enviarán"} en esta campaña: {[...new Set(reparto.sinVersion.map((c) => c.first_name?.trim() || c.email))].slice(0, 4).join(", ")}.</span></p>
              )}
              {vacias.map((v) => <p key={v.slot} className="fc-qe-av"><AlertTriangle className="h-4 w-4 shrink-0" /><span>La versión {v.label} no la envía ninguna cuenta de esta campaña.</span></p>)}
            </div>
          )}

          {otros.con.length > 0 && (
            <label className="fc-qe-todos">
              <button type="button" role="switch" aria-checked={enTodos} aria-label="Igual en los demás correos" className={`fc-sw fc-sw-sm ${enTodos ? "on" : ""}`} onClick={() => setEnTodos((v) => !v)}><i /></button>
              <span>Igual en {otros.con.length === 1 ? `el correo ${otros.con[0]}` : `los correos ${otros.con.slice(0, -1).join(", ")} y ${otros.con[otros.con.length - 1]}`}</span>
            </label>
          )}
          {hay && otros.sin.length > 0 && (
            <p className="fc-qe-nota">{otros.sin.length === 1 ? `El correo ${otros.sin[0]} no tiene estas versiones` : `Los correos ${otros.sin.join(", ")} no tienen estas versiones`}: lo que haya en {otros.sin.length === 1 ? "él" : "ellos"} lo envía la misma cuenta que escribió primero.</p>
          )}
        </div>

        <div className="fc-qe-p">
          {mia?.senders && <button type="button" className="fc-qe-x" onClick={() => setVs((p) => p.map((v) => (v.slot === slot ? { ...v, senders: null } : v)))}>Quitar a todos</button>}
          <button type="button" className="fc-ghost" style={{ marginLeft: "auto" }} onClick={() => onOpenChange(false)}>Cancelar</button>
          <button type="button" className="fc-btn-solid" disabled={busy} onClick={() => void guardar()}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
