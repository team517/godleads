// «Dominios»: los dominios de sus buzones con SPF / DKIM / DMARC comprobados de verdad y la renovación
// de los que compró aquí (calcado de la pestaña Dominios del diseño).
import { useEffect, useState } from "react";
import { shop } from "@/lib/cuentas-correo";
import { D, Ico, ProvIcon } from "./icons";

type Row = { name: string; mailboxes: number; provider: string; shop: boolean; renew: string | null; dns: { spf: boolean | null; dkim: boolean | null; dmarc: boolean | null } | null };

function Chip({ v, loading }: { v: boolean | null | undefined; loading: boolean }) {
  if (v === true) return <span className="mc-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", justifySelf: "start" }}><Ico d={D.check} s={11} w={3} />OK</span>;
  if (v === false) return <span className="mc-chip" style={{ background: "var(--dk-b-fdecec)", color: "var(--dk-f-b42318)", justifySelf: "start" }}>Falta</span>;
  if (loading) return <span className="mc-shim" style={{ width: 46, height: 22, borderRadius: 999, justifySelf: "start" }} />;
  return <span className="mc-chip" style={{ background: "var(--dk-b-f4f4f7)", color: "var(--dk-f-8a8a96)", justifySelf: "start" }} title="No hemos encontrado la clave DKIM con los selectores habituales">—</span>;
}

export default function Dominios() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let tries = 0;
    const load = async () => {
      try {
        const r = await shop<{ ok: boolean; domains?: Row[]; pending?: number; error?: string }>("domains_overview");
        if (!alive) return;
        if (!r.ok) { setError(r.error || "No se pudieron cargar los dominios"); return; }
        setRows(r.domains || []);
        setPending(r.pending || 0);
        // Los DNS se comprueban por tandas: mientras queden, se vuelve a pedir.
        if ((r.pending || 0) > 0 && ++tries < 12) setTimeout(load, 1200);
      } catch {
        if (alive) setError("No se pudieron cargar los dominios");
      }
    };
    void load();
    return () => { alive = false; };
  }, []);

  const fmt = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

  return (
    <div style={{ padding: "18px 28px 30px" }}>
      {error && <div className="mc-note err" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="mc-card" style={{ overflow: "hidden" }}>
        <div className="mc-dgrid" style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".05em", color: "var(--dk-f-8a8a96)" }}>
          <span>DOMINIO</span><span className="mc-hide-sm">BUZONES</span><span>SPF</span><span>DKIM</span><span>DMARC</span><span className="mc-hide-sm">RENOVACIÓN</span>
        </div>
        {!rows && !error && Array.from({ length: 5 }).map((_, i) => <div key={i} className="mc-dgrid"><span className="mc-shim" style={{ height: 18 }} /><span /><span /><span /><span /><span /></div>)}
        {rows && rows.length === 0 && <div style={{ padding: "26px 18px", textAlign: "center", color: "var(--dk-f-71717a)", fontSize: 14.5, borderTop: "1px solid var(--dk-l-f1f1f6)" }}>Aún no tienes dominios. Cuando compres cuentas aparecerán aquí.</div>}
        {rows?.map((d) => (
          <div key={d.name} className="mc-dgrid">
            <span style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <span className="mc-logo"><ProvIcon p={d.provider} s={18} /></span>
              <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.name}</b>
            </span>
            <span className="mc-hide-sm">{d.mailboxes} {d.mailboxes === 1 ? "buzón" : "buzones"}</span>
            <Chip v={d.dns?.spf} loading={!d.dns && pending > 0} />
            <Chip v={d.dns?.dkim} loading={!d.dns && pending > 0} />
            <Chip v={d.dns?.dmarc} loading={!d.dns && pending > 0} />
            <span className="mc-hide-sm" style={{ fontSize: 13.5, color: "var(--dk-f-52525b)" }}>{d.renew ? `Renueva el ${fmt(d.renew)}` : d.shop ? "Renovación automática" : "Gestionado fuera de Funnyleads"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
